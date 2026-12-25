/**
 * Agent 2a: GapAnalyst (Path B)
 * Compares parsed CandidateProfile against JobProfile requirements to produce
 * a transparent Matched / Transferable / Missing gap analysis and honest fit rating.
 * Identifies ONLY plausible missing must-haves worth asking about (never pushes fabrication).
 */
import { TRANSFERABLE_MAP } from '../parsing';
import type { AgentTraceStep, CandidateProfile, GapAnalysis, GapItem, JobProfile } from '../schemas';

function hasSkillOrText(profile: CandidateProfile, target: string): { matched: boolean; evidence?: string } {
  const lowerTarget = target.toLowerCase();
  const skillHit = profile.skills.find((s) => s.toLowerCase() === lowerTarget);
  if (skillHit) {
    return { matched: true, evidence: `Listed in skills (${skillHit})` };
  }
  const corpus = [
    profile.rawSummary || '',
    ...profile.experiences.flatMap((e) => [e.title, ...e.bullets.map((b) => b.text)]),
    ...profile.projects.flatMap((p) => [p.name, p.description, ...p.technologies]),
    ...profile.certifications,
  ].join('\n');
  const escaped = lowerTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(corpus)) {
    return { matched: true, evidence: `Found in CV experience/projects` };
  }
  return { matched: false };
}

function findTransferable(profile: CandidateProfile, target: string): string | undefined {
  const alts = TRANSFERABLE_MAP[target] || [];
  for (const alt of alts) {
    const check = hasSkillOrText(profile, alt);
    if (check.matched) return alt;
  }
  // Reverse lookup: if candidate has a skill whose transferable list includes target
  for (const skill of profile.skills) {
    const skillAlts = TRANSFERABLE_MAP[skill] || [];
    if (skillAlts.some((a) => a.toLowerCase() === target.toLowerCase())) {
      return skill;
    }
  }
  return undefined;
}

export function runGapAnalyst(
  jobProfile: JobProfile,
  candidateProfile: CandidateProfile
): { gapAnalysis: GapAnalysis; trace: AgentTraceStep } {
  const start = performance.now();
  const matched: GapItem[] = [];
  const transferable: GapItem[] = [];
  const missing: GapItem[] = [];

  const allTargets: Array<{ skill: string; priority: 'must-have' | 'nice-to-have' }> = [
    ...jobProfile.mustHaveSkills.map((skill) => ({ skill, priority: 'must-have' as const })),
    ...jobProfile.niceToHaveSkills
      .filter((s) => !jobProfile.mustHaveSkills.some((m) => m.toLowerCase() === s.toLowerCase()))
      .map((skill) => ({ skill, priority: 'nice-to-have' as const })),
  ];

  // Fallback if JD was vague and yielded no explicit skills
  if (allTargets.length === 0) {
    for (const kw of jobProfile.atsKeywords.slice(0, 6)) {
      allTargets.push({ skill: kw, priority: 'must-have' });
    }
  }

  let plausibleCount = 0;
  for (const { skill, priority } of allTargets) {
    const direct = hasSkillOrText(candidateProfile, skill);
    if (direct.matched) {
      matched.push({
        skill,
        priority,
        status: 'matched',
        evidence: direct.evidence,
        plausibleToAsk: false,
        reason: direct.evidence || 'Directly verified in your CV.',
      });
      continue;
    }

    const trans = findTransferable(candidateProfile, skill);
    if (trans) {
      const ask = priority === 'must-have' && plausibleCount < 5;
      if (ask) plausibleCount += 1;
      transferable.push({
        skill,
        priority,
        status: 'transferable',
        transferableFrom: trans,
        plausibleToAsk: ask,
        reason: `No direct mention of ${skill}, but your verified experience with ${trans} transfers directly. Worth confirming if you have used ${skill}.`,
      });
      continue;
    }

    // Only ask about plausible missing must-haves (e.g. candidate has some adjacent experience or roles in domain)
    const isPlausibleMissing =
      priority === 'must-have' &&
      plausibleCount < 5 &&
      (candidateProfile.experiences.length > 0 || candidateProfile.projects.length > 0);
    if (isPlausibleMissing) plausibleCount += 1;

    missing.push({
      skill,
      priority,
      status: 'missing',
      plausibleToAsk: isPlausibleMissing,
      reason: isPlausibleMissing
        ? `Not mentioned in your CV yet. Confirm whether you have unmentioned experience with ${skill}.`
        : `Not found in your CV. Will be omitted per the Golden Rule unless you confirm real experience.`,
    });
  }

  const mustTotal = Math.max(1, jobProfile.mustHaveSkills.length);
  const mustMatched = matched.filter((m) => m.priority === 'must-have').length;
  const mustTransfer = transferable.filter((t) => t.priority === 'must-have').length;
  const ratio = (mustMatched + mustTransfer * 0.4) / mustTotal;

  let fitLevel: GapAnalysis['fitLevel'];
  let honestAssessment: string;
  if (mustMatched / mustTotal >= 0.7) {
    fitLevel = 'strong';
    honestAssessment = `Strong baseline alignment: ${mustMatched} of ${jobProfile.mustHaveSkills.length} must-have requirements are already verified in your CV.`;
  } else if (ratio >= 0.5) {
    fitLevel = 'moderate';
    honestAssessment = `Moderate alignment: ${mustMatched} direct matches and ${mustTransfer} transferable skills out of ${jobProfile.mustHaveSkills.length} must-haves. Clarifying ${plausibleCount} plausible gap(s) could strengthen this CV truthfully.`;
  } else if (ratio >= 0.25) {
    fitLevel = 'partial';
    honestAssessment = `Partial alignment: ${mustMatched} direct matches and ${mustTransfer} transferable skills. Focus on verified achievements rather than overstating fit.`;
  } else {
    fitLevel = 'weak';
    honestAssessment = `Honest weak-match warning: only ${mustMatched} of ${jobProfile.mustHaveSkills.length} must-have requirements appear in your CV. Missing qualifications will NOT be invented.`;
  }

  const gapAnalysis: GapAnalysis = {
    matched,
    transferable,
    missing,
    plausibleQuestionsCount: plausibleCount,
    fitLevel,
    honestAssessment,
  };

  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 100) / 100);
  const trace: AgentTraceStep = {
    id: `tr-gap-${Date.now().toString(36)}`,
    agent: 'GapAnalyst',
    action: 'Compare CV facts against JobProfile',
    decision: `${fitLevel.toUpperCase()} fit · ${matched.length} matched · ${transferable.length} transferable · ${missing.length} missing (${plausibleCount} plausible gap question(s)).`,
    status: fitLevel === 'weak' ? 'warning' : 'ok',
    latencyMs,
    inputTokens: Math.ceil((JSON.stringify(jobProfile.mustHaveSkills).length + candidateProfile.skills.length * 12) / 4),
    outputTokens: Math.ceil(JSON.stringify(gapAnalysis).length / 4),
    costUsd: 0,
    engine: 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { gapAnalysis, trace };
}
