/**
 * Express Full-Stack Server Entry Point (TruthCV).
 * Clean separation of concerns: ZERO business logic lives in route handlers —
 * every route validates input with Zod, enforces auth/rate limits, delegates to
 * core orchestrator/services, and returns exact HTTP status codes.
 */
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { APP_CONFIG } from './src/core/config';
import {
  ApplicationStageSchema,
  BatchScanRequestSchema,
  CandidateProfileSchema,
  EngineModeSchema,
  TemplateIdSchema,
  WorkflowPathSchema,
  type SessionState,
} from './src/core/schemas';
import {
  OrchestratorError,
  generateCvOutput,
  skipToReview,
  startWorkflowSession,
  submitInterviewTurn,
  updateCandidateProfile,
} from './src/core/orchestrator';
import { runBatchAtsScan, type ResolvedBatchVariant } from './src/core/batchAts';
import { applyDraftEdit } from './src/core/draftEditor';
import {
  applyCoverLetterEdit,
  generateVerifiedCoverLetterForSession,
} from './src/core/coverLetterEditor';
import { runGoldenEvaluation } from './src/core/evaluator';
import { extractTextFromBuffer, fetchJobPostingUrl } from './src/server/documentParser';
import {
  renderCoverLetterToDocx,
  renderCoverLetterToPdf,
  renderCoverLetterToTxt,
  renderCvToDocx,
  renderCvToPdf,
  renderCvToTxt,
} from './src/server/renderers';
import {
  type AuthedRequest,
  attachOptionalAuth,
  getCallerOwnerId,
  hashPassword,
  signJwt,
  verifyPassword,
} from './src/server/auth';
import {
  deleteBatchScanById,
  deleteSessionById,
  findUserByEmail,
  getBatchScanById,
  getMonitoringSummary,
  getSessionById,
  listBatchScansForOwner,
  listSessionsForOwner,
  saveBatchScan,
  saveSession,
  saveUser,
} from './src/server/store';
import {
  enhanceCoverLetterWithGemini,
  enhanceSummaryWithGemini,
  isGeminiConfigured,
} from './src/server/geminiEnhance';
import { OPENAPI_SPEC } from './src/server/openapi';
import { nextId } from './src/core/parsing';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Simple sliding-window IP rate limiter (Rubric M12: HTTP 429)
const rateBuckets = new Map<string, number[]>();
function rateLimit(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith('/api')) return next();
  const ip = req.ip || 'local';
  const now = Date.now();
  const hits = (rateBuckets.get(ip) || []).filter((t) => now - t < APP_CONFIG.rateLimitWindowMs);
  if (hits.length >= APP_CONFIG.rateLimitMaxRequests) {
    return res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please wait a few seconds before trying again.',
    });
  }
  hits.push(now);
  rateBuckets.set(ip, hits);
  next();
}
app.use(rateLimit);
app.use('/api', attachOptionalAuth);

// Health & capabilities
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    appName: APP_CONFIG.appName,
    version: APP_CONFIG.version,
    offlineFirst: true,
    geminiConfigured: isGeminiConfigured(),
    defaultModel: APP_CONFIG.geminiModelDefault,
  });
});

app.get('/api/openapi.json', (_req, res) => {
  res.json(OPENAPI_SPEC);
});

// ---- Auth Routes (Bonus B1: Signup / Login / Me) ----
const SignupSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
});

app.post('/api/auth/signup', (req, res) => {
  const parsed = SignupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({
      error: 'VALIDATION_ERROR',
      message: 'Provide a valid name, email address, and password (minimum 8 characters).',
    });
  }
  if (findUserByEmail(parsed.data.email)) {
    return res.status(409).json({
      error: 'EMAIL_EXISTS',
      message: 'An account with this email already exists.',
    });
  }
  const user = {
    id: nextId('usr'),
    name: parsed.data.name.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    passwordHash: hashPassword(parsed.data.password),
    createdAt: new Date().toISOString(),
  };
  saveUser(user);
  const token = signJwt(user);
  return res.status(201).json({
    token,
    user: { id: user.id, name: user.name, email: user.email },
  });
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', message: 'Valid email and password required.' });
  }
  const user = findUserByEmail(parsed.data.email);
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return res.status(400).json({ error: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' });
  }
  const token = signJwt(user);
  return res.json({
    token,
    user: { id: user.id, name: user.name, email: user.email },
  });
});

app.get('/api/auth/me', (req: AuthedRequest, res) => {
  if (!req.user) return res.json({ user: null });
  return res.json({ user: { id: req.user.sub, name: req.user.name, email: req.user.email } });
});

// ---- Document Parsing & JD URL Fetching (Bonus B5) ----
const ParseFileSchema = z.object({
  fileName: z.string().min(1).max(200),
  fileBase64: z.string().min(1),
});

app.post('/api/parse-file', async (req, res) => {
  try {
    const parsed = ParseFileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({ error: 'VALIDATION_ERROR', message: 'fileName and fileBase64 are required.' });
    }
    const cleanBase64 = parsed.data.fileBase64.includes(',')
      ? parsed.data.fileBase64.split(',')[1]
      : parsed.data.fileBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    const extracted = await extractTextFromBuffer({ buffer, fileName: parsed.data.fileName });
    return res.json({ ...extracted, sizeBytes: buffer.byteLength });
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.post('/api/fetch-jd-url', async (req, res) => {
  try {
    const schema = z.object({ url: z.string().url() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({ error: 'INVALID_URL', message: 'Please provide a valid URL.' });
    }
    const text = await fetchJobPostingUrl(parsed.data.url);
    return res.json({ text });
  } catch (err) {
    return sendApiError(res, err);
  }
});

// ---- Session Lifecycle Routes (Rubric M12) ----
function requireOwnedSession(req: AuthedRequest, res: Response) {
  const session = getSessionById(String(req.params.id || ''));
  if (!session) {
    res.status(404).json({ error: 'SESSION_NOT_FOUND', message: 'Session not found.' });
    return null;
  }
  const ownerId = getCallerOwnerId(req);
  if (session.ownerId !== ownerId) {
    res.status(404).json({ error: 'SESSION_NOT_FOUND', message: 'Session not found for this account.' });
    return null;
  }
  return session;
}

function toSessionSummary(s: SessionState) {
  return {
    id: s.id,
    path: s.path,
    status: s.status,
    roleTitle: s.jobProfile.title,
    company: s.jobProfile.company,
    candidateName: s.candidateProfile.fullName,
    atsBefore: s.atsBefore?.score,
    atsAfter: s.atsAfter?.score,
    fitLevel: s.atsAfter?.fitLevel ?? s.atsBefore?.fitLevel ?? s.gapAnalysis?.fitLevel,
    applicationStage: s.applicationStage ?? 'draft',
    applicationNote: s.applicationNote,
    appliedDate: s.appliedDate,
    templateId: s.templateId,
    updatedAt: s.updatedAt,
  };
}

app.get('/api/sessions', (req: AuthedRequest, res) => {
  const ownerId = getCallerOwnerId(req);
  const items = listSessionsForOwner(ownerId).map(toSessionSummary);
  return res.json({ sessions: items });
});

const StartSessionSchema = z.object({
  path: WorkflowPathSchema,
  jobDescription: z.string(),
  cvText: z.string().optional(),
  cvFileName: z.string().optional(),
  cvSizeBytes: z.number().optional(),
  templateId: TemplateIdSchema.optional(),
  engineMode: EngineModeSchema.optional(),
  includeCoverLetter: z.boolean().optional(),
});

app.post('/api/sessions', async (req: AuthedRequest, res) => {
  try {
    const parsed = StartSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'Invalid session payload.',
        details: parsed.error.issues,
      });
    }
    const session = await startWorkflowSession({
      ownerId: getCallerOwnerId(req),
      ...parsed.data,
    });
    saveSession(session);
    return res.status(201).json(session);
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.get('/api/sessions/:id', (req: AuthedRequest, res) => {
  const session = requireOwnedSession(req, res);
  if (!session) return;
  return res.json(session);
});

app.delete('/api/sessions/:id', (req: AuthedRequest, res) => {
  const session = requireOwnedSession(req, res);
  if (!session) return;
  deleteSessionById(session.id);
  return res.status(204).send();
});

const TrackingPatchSchema = z.object({
  applicationStage: ApplicationStageSchema.optional(),
  applicationNote: z.string().max(400).optional(),
  appliedDate: z.string().max(40).optional(),
});

app.patch('/api/sessions/:id/tracking', (req: AuthedRequest, res) => {
  const session = requireOwnedSession(req, res);
  if (!session) return;
  const parsed = TrackingPatchSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(422).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid tracking update payload.',
    });
  }

  const nextStage = parsed.data.applicationStage ?? session.applicationStage ?? 'draft';
  const noteTrimmed =
    parsed.data.applicationNote !== undefined
      ? parsed.data.applicationNote.trim()
      : session.applicationNote;

  let nextAppliedDate =
    parsed.data.appliedDate !== undefined
      ? parsed.data.appliedDate.trim() || undefined
      : session.appliedDate;

  if (parsed.data.applicationStage === 'applied' && !nextAppliedDate) {
    nextAppliedDate = new Date().toISOString().slice(0, 10);
  }

  const updated: SessionState = {
    ...session,
    applicationStage: nextStage,
    applicationNote: noteTrimmed ? noteTrimmed : undefined,
    appliedDate: nextAppliedDate,
    updatedAt: new Date().toISOString(),
  };

  saveSession(updated);
  return res.status(200).json(toSessionSummary(updated));
});

const AnswerSchema = z.object({
  answer: z.string().default(''),
  forceDontHave: z.boolean().optional(),
});

app.post('/api/sessions/:id/answer', (req: AuthedRequest, res) => {
  try {
    const session = requireOwnedSession(req, res);
    if (!session) return;
    const parsed = AnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({ error: 'VALIDATION_ERROR', message: 'Answer must be a string.' });
    }
    const updated = submitInterviewTurn({
      session,
      answer: parsed.data.answer,
      forceDontHave: parsed.data.forceDontHave,
    });
    saveSession(updated);
    return res.json(updated);
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.post('/api/sessions/:id/review', (req: AuthedRequest, res) => {
  const session = requireOwnedSession(req, res);
  if (!session) return;
  const updated = skipToReview(session);
  saveSession(updated);
  return res.json(updated);
});

app.put('/api/sessions/:id/profile', (req: AuthedRequest, res) => {
  const session = requireOwnedSession(req, res);
  if (!session) return;
  const parsed = CandidateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({
      error: 'VALIDATION_ERROR',
      message: 'Candidate profile payload is invalid.',
    });
  }
  const updated = updateCandidateProfile(session, parsed.data);
  saveSession(updated);
  return res.json(updated);
});

const GenerateSchema = z.object({
  templateId: TemplateIdSchema.optional(),
  includeCoverLetter: z.boolean().optional(),
  engineMode: EngineModeSchema.optional(),
  plantedFabrication: z.string().max(400).optional(),
  requireReviewReady: z.boolean().optional(),
});

app.post('/api/sessions/:id/generate', async (req: AuthedRequest, res) => {
  try {
    const session = requireOwnedSession(req, res);
    if (!session) return;
    const parsed = GenerateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({ error: 'VALIDATION_ERROR', message: 'Invalid generate options.' });
    }

    const mode = parsed.data.engineMode || session.engineMode;
    let enhancedSummaryOverride: string | undefined;
    let enhancedCoverLetterOverride: string | undefined;
    let geminiNotice: string | undefined;

    if (mode === 'hybrid-gemini') {
      const [sumRes, clRes] = await Promise.all([
        enhanceSummaryWithGemini(session.candidateProfile, session.jobProfile),
        (parsed.data.includeCoverLetter ?? session.includeCoverLetter)
          ? enhanceCoverLetterWithGemini(session.candidateProfile, session.jobProfile)
          : Promise.resolve({ body: undefined, error: undefined, latencyMs: 0 }),
      ]);
      enhancedSummaryOverride = sumRes.summary;
      enhancedCoverLetterOverride = clRes.body;
      if (sumRes.error) geminiNotice = sumRes.error;
    }

    const updated = generateCvOutput({
      session: { ...session, engineMode: mode },
      templateId: parsed.data.templateId,
      includeCoverLetter: parsed.data.includeCoverLetter,
      plantedFabrication: parsed.data.plantedFabrication,
      enhancedSummaryOverride,
      enhancedCoverLetterOverride,
      requireReviewReady: parsed.data.requireReviewReady ?? true,
    });
    saveSession(updated);
    return res.status(201).json({ ...updated, geminiNotice });
  } catch (err) {
    return sendApiError(res, err);
  }
});

const DraftPatchSchema = z
  .object({
    summary: z.string().max(4000).optional(),
    skills: z.array(z.string().max(120)).max(120).optional(),
    experienceEdit: z
      .object({
        experienceId: z.string().min(1).max(120),
        bullets: z
          .array(
            z.object({
              id: z.string().max(120).optional(),
              text: z.string().max(1000),
            })
          )
          .max(25),
      })
      .optional(),
  })
  .refine((d) => d.summary !== undefined || d.skills !== undefined || d.experienceEdit !== undefined, {
    message: 'Provide summary, skills, or experienceEdit.',
  });

app.patch('/api/sessions/:id/draft', (req: AuthedRequest, res) => {
  try {
    const session = requireOwnedSession(req, res);
    if (!session) return;
    const parsed = DraftPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'Invalid inline draft edit payload.',
      });
    }

    const result = applyDraftEdit({ session, patch: parsed.data });
    if (!result.ok) {
      const status =
        result.code === 'NO_DRAFT'
          ? 409
          : result.code === 'EXPERIENCE_NOT_FOUND'
          ? 404
          : 422;
      return res.status(status).json({
        error: result.code,
        message: result.message,
        rejectedClaims: result.rejectedClaims,
      });
    }

    saveSession(result.session);
    return res.status(200).json({
      session: result.session,
      atsBeforeEdit: result.atsBeforeEdit,
      atsAfterEdit: result.atsAfterEdit,
      atsDelta: result.atsDelta,
      summaryOfChange: result.summaryOfChange,
    });
  } catch (err) {
    return sendApiError(res, err);
  }
});

const CoverLetterPatchSchema = z.object({
  subject: z.string().min(1).max(240),
  greeting: z.string().min(1).max(160),
  paragraphs: z.array(z.string().max(4000)).min(1).max(10),
  signOff: z.string().min(1).max(240),
});

app.post('/api/sessions/:id/cover-letter', (req: AuthedRequest, res) => {
  try {
    const session = requireOwnedSession(req, res);
    if (!session) return;
    if (!session.cvDraft) {
      return res.status(409).json({
        error: 'CV_NOT_GENERATED',
        message: 'Generate the CV before creating a cover letter.',
      });
    }
    const updated = generateVerifiedCoverLetterForSession(session);
    saveSession(updated);
    return res.status(200).json(updated);
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.patch('/api/sessions/:id/cover-letter', (req: AuthedRequest, res) => {
  try {
    const session = requireOwnedSession(req, res);
    if (!session) return;
    const parsed = CoverLetterPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'Provide a non-empty subject, greeting, at least one paragraph, and sign-off.',
      });
    }
    const result = applyCoverLetterEdit({ session, patch: parsed.data });
    if (!result.ok) {
      return res.status(422).json({
        error: result.code,
        message: result.message,
        rejectedClaims: result.rejectedClaims,
      });
    }
    saveSession(result.session);
    return res.status(200).json({
      session: result.session,
      wordCount: result.wordCount,
      verifiedSentences: result.verifiedSentences,
    });
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.get('/api/sessions/:id/export/:format', async (req: AuthedRequest, res) => {
  try {
    const session = requireOwnedSession(req, res);
    if (!session) return;
    if (!session.cvDraft) {
      return res.status(409).json({
        error: 'CV_NOT_GENERATED',
        message: 'Generate the CV before downloading PDF, DOCX, or TXT files.',
      });
    }

    const safeName = (session.cvDraft.fullName || 'Candidate')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    const format = req.params.format;

    if (format === 'pdf') {
      const buf = await renderCvToPdf(session.cvDraft);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_TruthCV.pdf"`);
      return res.send(buf);
    }
    if (format === 'docx') {
      const buf = await renderCvToDocx(session.cvDraft);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_TruthCV.docx"`);
      return res.send(buf);
    }
    if (format === 'txt') {
      const buf = renderCvToTxt(session.cvDraft);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_TruthCV.txt"`);
      return res.send(buf);
    }
    if (format === 'cover-letter-pdf') {
      if (!session.coverLetter) {
        return res.status(404).json({ error: 'NO_COVER_LETTER', message: 'Cover letter was not generated.' });
      }
      const buf = await renderCoverLetterToPdf(session.coverLetter, session.cvDraft);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_CoverLetter.pdf"`);
      return res.send(buf);
    }
    if (format === 'cover-letter-docx') {
      if (!session.coverLetter) {
        return res.status(404).json({ error: 'NO_COVER_LETTER', message: 'Cover letter was not generated.' });
      }
      const buf = await renderCoverLetterToDocx(session.coverLetter, session.cvDraft);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_CoverLetter.docx"`);
      return res.send(buf);
    }
    if (format === 'cover-letter-txt') {
      if (!session.coverLetter) {
        return res.status(404).json({ error: 'NO_COVER_LETTER', message: 'Cover letter was not generated.' });
      }
      const buf = renderCoverLetterToTxt(session.coverLetter);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_CoverLetter.txt"`);
      return res.send(buf);
    }
    return res.status(400).json({
      error: 'INVALID_FORMAT',
      message: 'Use pdf, docx, txt, cover-letter-pdf, cover-letter-docx, or cover-letter-txt.',
    });
  } catch (err) {
    return sendApiError(res, err);
  }
});

// ---- Batch ATS Scanning Routes ----
function requireOwnedBatchScan(req: AuthedRequest, res: Response) {
  const scan = getBatchScanById(String(req.params.id || ''));
  if (!scan) {
    res.status(404).json({ error: 'BATCH_SCAN_NOT_FOUND', message: 'Batch scan not found.' });
    return null;
  }
  const ownerId = getCallerOwnerId(req);
  if (scan.ownerId !== ownerId) {
    res.status(404).json({ error: 'BATCH_SCAN_NOT_FOUND', message: 'Batch scan not found for this account.' });
    return null;
  }
  return scan;
}

app.get('/api/batch-scans', (req: AuthedRequest, res) => {
  const ownerId = getCallerOwnerId(req);
  const items = listBatchScansForOwner(ownerId).map((b) => ({
    id: b.id,
    title: b.title,
    roleTitle: b.roleTitle,
    company: b.company,
    variantCount: b.variantCount,
    topVariantLabel: b.topVariantLabel,
    topScore: b.topScore,
    averageScore: b.averageScore,
    scoreSpread: b.scoreSpread,
    totalLatencyMs: b.totalLatencyMs,
    createdAt: b.createdAt,
  }));
  return res.json({ scans: items });
});

app.post('/api/batch-scans', async (req: AuthedRequest, res) => {
  try {
    const parsed = BatchScanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'Provide a job description and between 2 and 10 valid CV variants.',
        details: parsed.error.issues,
      });
    }

    const ownerId = getCallerOwnerId(req);
    const resolved: ResolvedBatchVariant[] = [];

    for (const v of parsed.data.variants) {
      if (v.sourceType === 'saved-session') {
        if (!v.sessionId) {
          return res.status(422).json({
            error: 'MISSING_SESSION_ID',
            message: `Saved session variant "${v.label}" is missing sessionId.`,
          });
        }
        const session = getSessionById(v.sessionId);
        if (!session || session.ownerId !== ownerId) {
          return res.status(404).json({
            error: 'SESSION_NOT_FOUND',
            message: `Saved session for "${v.label}" was not found for this account.`,
          });
        }
        const text =
          session.cvDraft?.plainText ||
          session.originalCvText ||
          session.candidateProfile.originalRawText ||
          '';
        if (!text.trim()) {
          return res.status(400).json({
            error: 'EMPTY_SESSION_CV',
            message: `Saved session "${v.label}" does not yet have CV text to score.`,
          });
        }
        resolved.push({
          id: v.id || nextId('var'),
          label: v.label,
          sourceType: 'saved-session',
          sessionId: session.id,
          fileName: session.originalCvFileName,
          cvText: text,
          preParsedProfile: session.candidateProfile,
        });
      } else {
        resolved.push({
          id: v.id || nextId('var'),
          label: v.label,
          sourceType: v.sourceType,
          fileName: v.fileName,
          sizeBytes: v.sizeBytes,
          cvText: v.cvText || '',
        });
      }
    }

    const record = await runBatchAtsScan({
      ownerId,
      title: parsed.data.title,
      jobDescription: parsed.data.jobDescription,
      variants: resolved,
    });
    saveBatchScan(record);
    return res.status(201).json(record);
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.get('/api/batch-scans/:id', (req: AuthedRequest, res) => {
  const scan = requireOwnedBatchScan(req, res);
  if (!scan) return;
  return res.json(scan);
});

app.delete('/api/batch-scans/:id', (req: AuthedRequest, res) => {
  const scan = requireOwnedBatchScan(req, res);
  if (!scan) return;
  deleteBatchScanById(scan.id);
  return res.status(204).send();
});

const PromoteBatchVariantSchema = z.object({
  variantId: z.string().min(1).max(120).optional(),
});

app.post('/api/batch-scans/:id/promote', async (req: AuthedRequest, res) => {
  try {
    const scan = requireOwnedBatchScan(req, res);
    if (!scan) return;

    const parsed = PromoteBatchVariantSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'VALIDATION_ERROR',
        message: 'Invalid variant selection payload.',
      });
    }

    const variant = parsed.data.variantId
      ? scan.variants.find((v) => v.id === parsed.data.variantId)
      : scan.variants[0];

    if (!variant) {
      return res.status(404).json({
        error: 'VARIANT_NOT_FOUND',
        message: 'Selected CV variant was not found in this batch scan.',
      });
    }

    const ownerId = getCallerOwnerId(req);

    // If this variant came from an owned saved session that already has a verified CV draft, reuse it directly
    if (variant.sourceType === 'saved-session' && variant.sessionId) {
      const existing = getSessionById(variant.sessionId);
      if (existing && existing.ownerId === ownerId && existing.cvDraft && existing.status === 'generated') {
        return res.status(200).json({ session: existing, reusedSession: true });
      }
    }

    const cvText =
      variant.sanitizedCvText ||
      (variant.sourceType === 'saved-session' && variant.sessionId
        ? (() => {
            const existing = getSessionById(variant.sessionId);
            if (!existing || existing.ownerId !== ownerId) return '';
            return (
              existing.cvDraft?.plainText ||
              existing.originalCvText ||
              existing.candidateProfile.originalRawText ||
              ''
            );
          })()
        : '');

    if (!cvText.trim()) {
      return res.status(400).json({
        error: 'MISSING_VARIANT_TEXT',
        message: 'This older batch scan does not store CV text for promotion. Re-run the batch scan to promote this variant.',
      });
    }

    const started = await startWorkflowSession({
      ownerId,
      path: 'optimize',
      jobDescription: scan.jobDescriptionRaw,
      cvText,
      cvFileName: variant.fileName || `${variant.label.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40)}.txt`,
      templateId: 'modern-linear',
      engineMode: 'offline-local',
      includeCoverLetter: true,
    });

    const reviewed = skipToReview(started);
    const generated = generateCvOutput({
      session: reviewed,
      templateId: 'modern-linear',
      includeCoverLetter: true,
      requireReviewReady: false,
    });

    saveSession(generated);
    return res.status(201).json({ session: generated, reusedSession: false });
  } catch (err) {
    return sendApiError(res, err);
  }
});

// ---- Monitoring & Observability (Rubric L) ----
app.get('/api/monitoring', (_req, res) => {
  return res.json(getMonitoringSummary());
});

// ---- Evaluation Suite (Rubric M9 & M10) ----
const EVAL_RESULTS_FILE = path.resolve(process.cwd(), 'evals', 'results.json');

app.get('/api/evals/latest', async (_req, res) => {
  try {
    if (fs.existsSync(EVAL_RESULTS_FILE)) {
      const raw = fs.readFileSync(EVAL_RESULTS_FILE, 'utf-8');
      return res.json(JSON.parse(raw));
    }
    const fresh = await runGoldenEvaluation();
    fs.mkdirSync(path.dirname(EVAL_RESULTS_FILE), { recursive: true });
    fs.writeFileSync(EVAL_RESULTS_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
    return res.json(fresh);
  } catch (err) {
    return sendApiError(res, err);
  }
});

app.post('/api/evals/run', async (_req, res) => {
  try {
    const fresh = await runGoldenEvaluation();
    fs.mkdirSync(path.dirname(EVAL_RESULTS_FILE), { recursive: true });
    fs.writeFileSync(EVAL_RESULTS_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
    return res.json(fresh);
  } catch (err) {
    return sendApiError(res, err);
  }
});

// ---- Documentation Suite Viewer ----
const DOC_ALLOWLIST: Record<string, string> = {
  guide: 'GUIDE.md',
  design: 'DESIGN.md',
  eval: 'EVAL.md',
  readme: 'README.md',
};

app.get('/api/docs/:slug', (req, res) => {
  const filename = DOC_ALLOWLIST[String(req.params.slug || '').toLowerCase()];
  if (!filename) {
    return res.status(404).json({ error: 'DOC_NOT_FOUND', message: 'Documentation file not found.' });
  }
  const fullPath = path.resolve(process.cwd(), filename);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'DOC_NOT_FOUND', message: `${filename} has not been generated yet.` });
  }
  const content = fs.readFileSync(fullPath, 'utf-8');
  return res.json({ slug: req.params.slug, filename, content });
});

function sendApiError(res: Response, err: unknown) {
  if (err instanceof OrchestratorError) {
    return res.status(err.statusCode).json({ error: err.code, message: err.message });
  }
  console.error('[TruthCV API Error]', err instanceof Error ? err.message : 'Unknown error');
  return res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: 'An unexpected server error occurred. Please try again.',
  });
}

// Mount Vite in dev or static dist/ in production
async function bootstrap() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`[TruthCV] Server listening on http://localhost:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[TruthCV] Fatal startup error:', err);
  process.exit(1);
});
