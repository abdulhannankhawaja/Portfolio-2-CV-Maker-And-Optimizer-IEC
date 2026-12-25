/**
 * Agent 3: CVWriter
 * Writes a crisp, ATS-friendly, single-column CV strictly from verified CandidateProfile facts.
 * - Never invents employers, titles, dates, degrees, certifications, skills, or numeric metrics.
 * - In Path B (optimize), preserves employers, job titles, dates, degrees, and certifications verbatim.
 * - Reorders skills & bullets by JD relevance, condenses long CVs toward 1–2 pages,
 *   normalizes dates, scrubs protected attributes, and produces an itemized ChangeLog.
 */
import { APP_CONFIG, type TemplateId } from '../config';
import { sanitizeOutputText } from '../guardrails';
import { normalizeDateToken } from '../parsing';
import type {
  AgentTraceStep,
  CVDraft,
  CandidateProfile,
  ChangeLogEntry,
  ExperienceEntry,
  JobProfile,
} from '../schemas';

function scoreRelevance(text: string, jobProfile: JobProfile): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const m of jobProfile.mustHaveSkills) {
    if (lower.includes(m.toLowerCase())) score += 4;
  }
  for (const n of jobProfile.niceToHaveSkills) {
    if (lower.includes(n.toLowerCase())) score += 2;
  }
  for (const kw of jobProfile.atsKeywords) {
    if (lower.includes(kw.toLowerCase())) score += 1;
  }
  return score;
}

export function buildPlainTextFromDraft(draft: Omit<CVDraft, 'plainText' | 'estimatedPages'>): string {
  const lines: string[] = [];
  lines.push(draft.fullName.toUpperCase());
  if (draft.headline) lines.push(draft.headline);
  if (draft.contactLine) lines.push(draft.contactLine);
  lines.push('');

  for (const section of draft.sectionOrder) {
    if (section === 'SUMMARY' && draft.summary) {
      lines.push('SUMMARY');
      lines.push(draft.summary);
      lines.push('');
    } else if (section === 'SKILLS' && draft.skills.length > 0) {
      lines.push('SKILLS');
      lines.push(draft.skills.join(' | '));
      lines.push('');
    } else if (section === 'EXPERIENCE' && draft.experiences.length > 0) {
      lines.push('EXPERIENCE');
      for (const exp of draft.experiences) {
        lines.push(`${exp.title} | ${exp.employer} | ${exp.startDate} - ${exp.endDate}`);
        for (const b of exp.bullets) {
          lines.push(`- ${b.text}`);
        }
        lines.push('');
      }
    } else if (section === 'PROJECTS' && draft.projects.length > 0) {
      lines.push('PROJECTS');
      for (const p of draft.projects) {
        const techSuffix = p.technologies.length > 0 ? ` (${p.technologies.join(', ')})` : '';
        lines.push(`- ${p.name}${techSuffix}: ${p.description}`);
      }
      lines.push('');
    } else if (section === 'EDUCATION' && draft.education.length > 0) {
      lines.push('EDUCATION');
      for (const ed of draft.education) {
        lines.push(`${ed.degree} | ${ed.institution} | ${ed.year}`);
      }
      lines.push('');
    } else if (section === 'CERTIFICATIONS' && draft.certifications.length > 0) {
      lines.push('CERTIFICATIONS');
      for (const c of draft.certifications) {
        lines.push(`- ${c}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n').trim();
}

export function runCvWriter(params: {
  profile: CandidateProfile;
  jobProfile: JobProfile;
  path: 'scratch' | 'optimize';
  templateId: TemplateId;
  rejectedFeedback?: string[];
  retryAttempt?: number;
  enhancedSummaryOverride?: string; // Optional server-side Gemini polish (still audited by FactChecker!)
}): { draft: CVDraft; trace: AgentTraceStep } {
  const start = performance.now();
  const {
    profile,
    jobProfile,
    path,
    templateId,
    rejectedFeedback = [],
    retryAttempt = 1,
    enhancedSummaryOverride,
  } = params;

  const changeLog: ChangeLogEntry[] = [];

  // 1. Determine optimal ATS-safe section ordering
  const isFreshGrad = profile.experiences.length === 0 || jobProfile.seniority === 'intern' || jobProfile.seniority === 'junior';
  const sectionOrder =
    templateId === 'technical-compact'
      ? ['SUMMARY', 'SKILLS', 'EXPERIENCE', 'PROJECTS', 'EDUCATION', 'CERTIFICATIONS']
      : isFreshGrad
      ? ['SUMMARY', 'EDUCATION', 'SKILLS', 'PROJECTS', 'EXPERIENCE', 'CERTIFICATIONS']
      : ['SUMMARY', 'EXPERIENCE', 'SKILLS', 'PROJECTS', 'EDUCATION', 'CERTIFICATIONS'];

  if (path === 'optimize') {
    changeLog.push({
      id: `chg-order-${Date.now().toString(36)}`,
      section: 'Layout',
      action: 'reordered',
      before: 'Original upload order',
      after: sectionOrder.filter((s) => s !== 'CERTIFICATIONS' || profile.certifications.length > 0).join(' → '),
      reason: `Ordered sections for ${templateId} template and ${jobProfile.title} ATS readability (single column).`,
    });
  }

  // 2. Reorder verified skills — matching JD skills move strictly to the front
  const sortedSkills = [...profile.skills].sort((a, b) => {
    const scoreA = scoreRelevance(a, jobProfile);
    const scoreB = scoreRelevance(b, jobProfile);
    return scoreB - scoreA;
  });

  if (path === 'optimize' && sortedSkills.length > 1 && sortedSkills[0] !== profile.skills[0]) {
    changeLog.push({
      id: `chg-sk-${Date.now().toString(36)}`,
      section: 'SKILLS',
      action: 'reordered',
      before: profile.skills.slice(0, 5).join(', '),
      after: sortedSkills.slice(0, 5).join(', '),
      reason: `Prioritized verified skills directly matching ${jobProfile.title} keywords first.`,
    });
  }

  // 3. Process experiences (IMMUTABLE employer, title, dates in Path B; normalize dates only when safe)
  const shouldCondense = profile.originalPageEstimate > APP_CONFIG.maxCvPagesTarget;
  const maxBullets = shouldCondense ? 4 : APP_CONFIG.maxBulletsPerRole;

  const experiences: ExperienceEntry[] = profile.experiences.map((exp) => {
    const normalizedStart = path === 'optimize' ? exp.startDate : normalizeDateToken(exp.startDate);
    const normalizedEnd = path === 'optimize' ? exp.endDate : normalizeDateToken(exp.endDate);

    // Filter out any bullet text that was explicitly rejected on a previous Fact-Checker retry
    const safeBullets = exp.bullets.filter((b) =>
      !rejectedFeedback.some((rf) => rf.trim().toLowerCase() === b.text.trim().toLowerCase())
    );

    // Sort bullets by JD keyword relevance and condense if > maxBullets
    const rankedBullets = [...safeBullets].sort(
      (a, b) => scoreRelevance(b.text, jobProfile) - scoreRelevance(a.text, jobProfile)
    );
    const keptBullets = rankedBullets.slice(0, maxBullets).map((b) => {
      const scrubbed = sanitizeOutputText(b.text);
      if (scrubbed.removedItems.length > 0) {
        changeLog.push({
          id: `chg-scrb-${b.id}`,
          section: `EXPERIENCE (${exp.employer})`,
          action: 'scrubbed-protected',
          before: b.text.slice(0, 90),
          after: scrubbed.clean.slice(0, 90),
          reason: `Scrubbed protected/sensitive items: ${scrubbed.removedItems.join(', ')}.`,
        });
      }
      return {
        ...b,
        text: scrubbed.clean,
      };
    });

    if (rankedBullets.length > keptBullets.length) {
      changeLog.push({
        id: `chg-cond-${exp.id}`,
        section: `EXPERIENCE (${exp.employer})`,
        action: 'condensed',
        before: `${rankedBullets.length} bullets`,
        after: `${keptBullets.length} highest-relevance bullets`,
        reason: 'Condensed less relevant bullets to keep CV concise within 1–2 ATS-friendly pages.',
      });
    }

    if (path === 'optimize' && safeBullets.length > 1 && keptBullets[0]?.id !== exp.bullets[0]?.id) {
      changeLog.push({
        id: `chg-reord-${exp.id}`,
        section: `EXPERIENCE (${exp.employer})`,
        action: 'emphasized',
        before: exp.bullets[0]?.text.slice(0, 75),
        after: keptBullets[0]?.text.slice(0, 75),
        reason: `Promoted most JD-relevant verified achievement to the top of ${exp.employer}.`,
      });
    }

    return {
      ...exp,
      startDate: normalizedStart,
      endDate: normalizedEnd,
      bullets: keptBullets,
    };
  });

  // Track facts added from Path B interview answers
  const interviewFacts = profile.facts.filter((f) => f.source === 'interview-answer');
  if (path === 'optimize' && interviewFacts.length > 0) {
    changeLog.push({
      id: `chg-int-${Date.now().toString(36)}`,
      section: 'EXPERIENCE / SKILLS',
      action: 'added-from-interview',
      after: `${interviewFacts.length} verified fact(s) captured during gap interview`,
      reason: 'Integrated only facts explicitly confirmed by the candidate during Q&A.',
    });
  }

  // 4. Craft grounded summary strictly from verified skills + roles + raw summary
  const matchedMustSkills = sortedSkills.filter((s) =>
    jobProfile.mustHaveSkills.some((m) => m.toLowerCase() === s.toLowerCase())
  );
  const topVerifiedSkills = (matchedMustSkills.length > 0 ? matchedMustSkills : sortedSkills).slice(0, 5);
  const recentRole = experiences[0];

  let summary: string;
  if (enhancedSummaryOverride && enhancedSummaryOverride.trim().length > 25) {
    summary = sanitizeOutputText(enhancedSummaryOverride.trim()).clean;
  } else if (recentRole && topVerifiedSkills.length > 0) {
    summary = `${recentRole.title} with verified experience at ${recentRole.employer} using ${topVerifiedSkills.join(', ')}.`;
  } else if (profile.rawSummary) {
    summary = sanitizeOutputText(profile.rawSummary).clean;
  } else if (topVerifiedSkills.length > 0) {
    summary = `Candidate targeting ${jobProfile.title} roles with verified hands-on background in ${topVerifiedSkills.join(', ')}.`;
  } else {
    summary = `Candidate building verified experience toward ${jobProfile.title} roles.`;
  }

  // Keep original summary comparison in ChangeLog
  if (path === 'optimize' && profile.rawSummary && summary !== profile.rawSummary) {
    changeLog.push({
      id: `chg-sum-${Date.now().toString(36)}`,
      section: 'SUMMARY',
      action: 'reworded',
      before: profile.rawSummary.slice(0, 110),
      after: summary.slice(0, 110),
      reason: 'Aligned summary wording to highlight verified JD-matching skills without adding new claims.',
    });
  }

  const scrubbedSummary = sanitizeOutputText(summary);
  summary = scrubbedSummary.clean;

  // 5. Projects ordered by JD relevance
  const projects = [...profile.projects]
    .sort((a, b) => scoreRelevance(`${b.name} ${b.description}`, jobProfile) - scoreRelevance(`${a.name} ${a.description}`, jobProfile))
    .slice(0, shouldCondense ? 2 : 4)
    .map((p) => ({
      ...p,
      description: sanitizeOutputText(p.description).clean,
    }));

  // 6. Education & certifications kept verbatim (immutable!)
  const education = profile.education.map((ed) => ({ ...ed }));
  const certifications = [...profile.certifications];

  const contactParts = [
    profile.location,
    profile.email,
    profile.phone,
    profile.linkedin,
    profile.github,
  ].filter(Boolean);
  const contactLine = contactParts.join(' | ');
  const headline = recentRole ? recentRole.title : profile.headline || jobProfile.title;

  const baseDraft = {
    templateId,
    fullName: sanitizeOutputText(profile.fullName || 'Candidate').clean,
    contactLine,
    headline,
    summary,
    sectionOrder,
    skills: sortedSkills,
    experiences,
    projects,
    education,
    certifications,
    changeLog,
  };

  const plainText = buildPlainTextFromDraft(baseDraft);
  const wordCount = plainText.split(/\s+/).filter(Boolean).length;
  const estimatedPages = Math.max(1, Math.ceil(wordCount / 460));

  const draft: CVDraft = {
    ...baseDraft,
    plainText,
    estimatedPages,
  };

  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 100) / 100);
  const trace: AgentTraceStep = {
    id: `tr-wr-${Date.now().toString(36)}`,
    agent: 'CVWriter',
    action: retryAttempt > 1 ? `Rewrite CV draft (retry ${retryAttempt}/${APP_CONFIG.maxFactCheckRetries})` : `Draft tailored CV (${templateId})`,
    decision: `Drafted ${estimatedPages}-page ATS-safe single-column CV · ${sortedSkills.length} verified skills · ${experiences.length} roles · ${changeLog.length} change log entries.`,
    status: 'ok',
    latencyMs,
    inputTokens: Math.ceil((JSON.stringify(profile.facts).length + jobProfile.sanitizedText.length) / 4),
    outputTokens: Math.ceil(plainText.length / 4),
    costUsd: 0,
    engine: enhancedSummaryOverride ? 'gemini-helium' : 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { draft, trace };
}
