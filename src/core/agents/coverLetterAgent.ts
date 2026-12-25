/**
 * Bonus Agent 6: CoverLetterAgent (Rubric B2)
 * Writes a crisp 3-paragraph cover letter referencing ONLY verified CandidateProfile facts
 * and target JobProfile requirements. Output is always passed through the independent FactChecker.
 */
import { sanitizeOutputText } from '../guardrails';
import type { AgentTraceStep, CandidateProfile, CoverLetterDraft, GapAnalysis, JobProfile } from '../schemas';

export function runCoverLetterAgent(params: {
  profile: CandidateProfile;
  jobProfile: JobProfile;
  gapAnalysis?: GapAnalysis;
  enhancedBodyOverride?: string;
}): { letter: CoverLetterDraft; trace: AgentTraceStep } {
  const start = performance.now();
  const { profile, jobProfile, gapAnalysis, enhancedBodyOverride } = params;

  const companyLabel = jobProfile.company || 'your team';
  const subject = `Application for ${jobProfile.title} — ${profile.fullName}`;
  const greeting = `Dear Hiring Team${jobProfile.company ? ` at ${jobProfile.company}` : ''},`;

  const matchedSkills = gapAnalysis
    ? gapAnalysis.matched.map((m) => m.skill).slice(0, 4)
    : profile.skills.filter((s) => jobProfile.mustHaveSkills.some((m) => m.toLowerCase() === s.toLowerCase())).slice(0, 4);

  const highlightSkills = matchedSkills.length > 0 ? matchedSkills : profile.skills.slice(0, 3);
  const recentExp = profile.experiences[0];
  const topBullet = recentExp?.bullets[0]?.text;

  let paragraphs: string[];
  if (enhancedBodyOverride && enhancedBodyOverride.trim().length > 80) {
    paragraphs = enhancedBodyOverride
      .split(/\n{2,}/)
      .map((p) => sanitizeOutputText(p.trim()).clean)
      .filter(Boolean)
      .slice(0, 4);
  } else {
    const p1 = highlightSkills.length > 0
      ? `I am writing to express my interest in the ${jobProfile.title} position at ${companyLabel}. My verified experience includes ${highlightSkills.join(', ')}.`
      : `I am writing to express my interest in the ${jobProfile.title} position at ${companyLabel}.`;

    const p2 = recentExp
      ? `Most recently, as ${recentExp.title} at ${recentExp.employer} (${recentExp.startDate} to ${recentExp.endDate}), I contributed directly to hands-on delivery.${topBullet ? ` In particular: ${topBullet.replace(/\.$/, '')}.` : ''}`
      : profile.projects.length > 0
      ? `Through my recent project ${profile.projects[0].name}, I applied ${profile.projects[0].technologies.slice(0, 3).join(', ') || 'practical engineering skills'} to solve real technical problems.`
      : `I am applying toward ${jobProfile.title} roles and value transparent communication about both my verified strengths and areas where I continue to grow.`;

    const p3 =
      gapAnalysis && gapAnalysis.fitLevel === 'weak'
        ? `While my profile does not yet cover every listed requirement for this role, I welcome the opportunity to discuss how my verified foundation could add value. Thank you for considering my application.`
        : `I would welcome the opportunity to discuss how my verified experience can support ${companyLabel}. Thank you for your time and consideration.`;

    paragraphs = [p1, p2, p3].map((p) => sanitizeOutputText(p).clean);
  }

  const signOff = `Sincerely,\n${profile.fullName}${profile.email ? `\n${profile.email}` : ''}`;
  const plainText = [subject, '', greeting, '', ...paragraphs.flatMap((p) => [p, '']), signOff].join('\n');

  const letter: CoverLetterDraft = {
    subject,
    greeting,
    paragraphs,
    signOff,
    plainText,
    factCheckPassed: false, // Will be audited by independent FactChecker immediately after
    verdicts: [],
  };

  const trace: AgentTraceStep = {
    id: `tr-cl-${Date.now().toString(36)}`,
    agent: 'CoverLetterAgent',
    action: 'Draft tailored 3-paragraph cover letter',
    decision: `Drafted ${paragraphs.length}-paragraph letter using only verified facts (pending Fact-Checker audit).`,
    status: 'ok',
    latencyMs: Math.max(1, Math.round((performance.now() - start) * 100) / 100),
    inputTokens: Math.ceil(JSON.stringify(profile.skills).length / 4) + 120,
    outputTokens: Math.ceil(plainText.length / 4),
    costUsd: 0,
    engine: enhancedBodyOverride ? 'gemini-helium' : 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { letter, trace };
}
