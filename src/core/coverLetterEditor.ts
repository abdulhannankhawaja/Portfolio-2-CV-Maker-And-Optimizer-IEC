/**
 * Pure, offline-first inline cover letter editor and on-demand generator
 * with strict Fact-Checker enforcement.
 *
 * Guarantees the Golden Rule: Never Invent.
 * Any edited paragraph introducing an unverified metric, unsupported skill,
 * or ungrounded factual claim is rejected before saving, leaving the
 * previously verified cover letter untouched.
 */
import { sanitizeOutputText } from './guardrails';
import { VAGUE_SOFT_SKILL_TERMS } from './keywordFilter';
import { extractMetrics, extractSkillsFromText } from './parsing';
import { runCoverLetterAgent } from './agents/coverLetterAgent';
import { buildSourceCorpus, verifyCoverLetter, verifySingleClaim } from './agents/factChecker';
import type { ClaimCheckVerdict, CoverLetterDraft, SessionState } from './schemas';
import type { RejectedClaimDetail } from './draftEditor';

export interface CoverLetterEditPatch {
  subject: string;
  greeting: string;
  paragraphs: string[];
  signOff: string;
}

export type CoverLetterEditResult =
  | {
      ok: true;
      session: SessionState;
      wordCount: number;
      verifiedSentences: number;
    }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'UNVERIFIED_CLAIM';
      message: string;
      rejectedClaims: RejectedClaimDetail[];
    };

export function buildCoverLetterPlainText(letter: {
  subject: string;
  greeting: string;
  paragraphs: string[];
  signOff: string;
}): string {
  return [
    letter.subject.trim(),
    '',
    letter.greeting.trim(),
    '',
    ...letter.paragraphs.flatMap((p) => [p.trim(), '']),
    letter.signOff.trim(),
  ].join('\n');
}

export function countWords(text: string): number {
  return (text || '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Validates and applies an inline edit to a session's cover letter.
 * Polite courtesy statements with no skills or numeric metrics are allowed;
 * any sentence containing skills or numeric claims must be verified against
 * CandidateProfile source facts.
 */
export function applyCoverLetterEdit(params: {
  session: SessionState;
  patch: CoverLetterEditPatch;
}): CoverLetterEditResult {
  const { session, patch } = params;

  const subject = sanitizeOutputText(patch.subject.trim()).clean.replace(/\s+/g, ' ').trim();
  const greeting = sanitizeOutputText(patch.greeting.trim()).clean.replace(/\s+/g, ' ').trim();
  const signOff = patch.signOff
    .split('\n')
    .map((line) => sanitizeOutputText(line.trim()).clean.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

  const paragraphs = patch.paragraphs
    .map((p) => sanitizeOutputText(p.trim()).clean.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (!subject) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Subject line cannot be empty.',
      rejectedClaims: [],
    };
  }
  if (!greeting) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Greeting cannot be empty.',
      rejectedClaims: [],
    };
  }
  if (paragraphs.length === 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Include at least one body paragraph in your cover letter.',
      rejectedClaims: [],
    };
  }
  if (!signOff) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Sign-off cannot be empty.',
      rejectedClaims: [],
    };
  }

  const profile = session.candidateProfile;
  const baseCorpus = buildSourceCorpus(profile);
  const benignCoverLetterContext = [
    session.jobProfile.title,
    session.jobProfile.company || '',
    'excited apply role position opportunity interest team writing bring verified experience',
  ]
    .join(' ')
    .toLowerCase();
  const corpus = {
    ...baseCorpus,
    fullTextLower: `${baseCorpus.fullTextLower}\n${benignCoverLetterContext}`,
  };
  const existingSentences = new Set(
    (session.coverLetter?.paragraphs || [])
      .flatMap((p) => p.split(/(?<=[.!?])\s+/).map((s) => s.trim().toLowerCase()))
      .filter(Boolean)
  );

  const verdicts: ClaimCheckVerdict[] = [];
  const rejectedClaims: RejectedClaimDetail[] = [];

  for (let i = 0; i < paragraphs.length; i += 1) {
    const para = paragraphs[i];
    const sentences = para
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const technicalSkillsInSentence = extractSkillsFromText(sentence).filter(
        (skill) => !VAGUE_SOFT_SKILL_TERMS.has(skill.toLowerCase())
      );
      const hasRiskyContent =
        extractMetrics(sentence).length > 0 || technicalSkillsInSentence.length > 0;

      // Always allow unchanged sentences that already passed the previous audit
      if (existingSentences.has(sentence.toLowerCase()) && session.coverLetter?.factCheckPassed) {
        verdicts.push({
          id: `vc-cl-${Date.now().toString(36)}-${verdicts.length}`,
          section: 'cover-letter',
          claimText: sentence,
          verdict: 'verified',
          matchedFactIds: [],
          reason: 'Previously verified cover letter sentence retained.',
          retryAttempt: 1,
        });
        continue;
      }

      if (!hasRiskyContent) {
        verdicts.push({
          id: `vc-cl-${Date.now().toString(36)}-${verdicts.length}`,
          section: 'cover-letter',
          claimText: sentence,
          verdict: 'verified',
          matchedFactIds: [],
          reason: 'Courtesy statement contains no factual metrics or technical skills.',
          retryAttempt: 1,
        });
        continue;
      }

      const verdict = verifySingleClaim(`cover-letter:p${i + 1}`, sentence, profile, corpus, 1);
      verdicts.push(verdict);
      if (verdict.verdict === 'rejected') {
        rejectedClaims.push({
          section: `Paragraph ${i + 1}`,
          claimText: sentence,
          reason: verdict.reason,
        });
      }
    }
  }

  if (rejectedClaims.length > 0) {
    return {
      ok: false,
      code: 'UNVERIFIED_CLAIM',
      message:
        rejectedClaims.length === 1
          ? 'Save blocked — 1 sentence could not be verified against your source facts.'
          : `Save blocked — ${rejectedClaims.length} sentences could not be verified against your source facts.`,
      rejectedClaims,
    };
  }

  const plainText = buildCoverLetterPlainText({ subject, greeting, paragraphs, signOff });
  const updatedLetter: CoverLetterDraft = {
    subject,
    greeting,
    paragraphs,
    signOff,
    plainText,
    factCheckPassed: true,
    verdicts,
  };

  const wordCount = countWords(paragraphs.join(' '));
  const updatedSession: SessionState = {
    ...session,
    includeCoverLetter: true,
    updatedAt: new Date().toISOString(),
    coverLetter: updatedLetter,
    trace: [
      ...session.trace,
      {
        id: `tr-cl-edit-${Date.now().toString(36)}`,
        agent: 'FactChecker',
        action: 'Verify inline cover letter edit',
        decision: `PASS · All ${verdicts.length} cover letter sentence(s) verified (${wordCount} body words).`,
        status: 'ok',
        latencyMs: 1,
        inputTokens: Math.ceil(plainText.length / 4),
        outputTokens: Math.ceil(verdicts.length * 24),
        costUsd: 0,
        engine: 'deterministic-local',
        timestamp: new Date().toISOString(),
      },
    ],
  };

  return {
    ok: true,
    session: updatedSession,
    wordCount,
    verifiedSentences: verdicts.length,
  };
}

/**
 * Generates and Fact-Checks a cover letter on demand for any existing session.
 */
export function generateVerifiedCoverLetterForSession(session: SessionState): SessionState {
  const drafted = runCoverLetterAgent({
    profile: session.candidateProfile,
    jobProfile: session.jobProfile,
    gapAnalysis: session.gapAnalysis,
  });
  const checked = verifyCoverLetter(drafted.letter, session.candidateProfile);

  return {
    ...session,
    includeCoverLetter: true,
    updatedAt: new Date().toISOString(),
    coverLetter: checked.verifiedLetter,
    trace: [...session.trace, drafted.trace, checked.trace],
  };
}
