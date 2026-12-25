/**
 * Agent 5: ATSScorer
 * Transparent, deterministic ATS evaluation across 5 weighted dimensions:
 * 1. Keyword Coverage (45 pts)
 * 2. Must-Have Match (25 pts)
 * 3. Standard Section Structure (15 pts)
 * 4. Length & Density (10 pts)
 * 5. Date & Formatting Consistency (5 pts)
 *
 * Also computes honest fit classification (never overstating weak matches).
 */
import { APP_CONFIG } from '../config';
import { TRANSFERABLE_MAP } from '../parsing';
import type { ATSReport, AgentTraceStep, CandidateProfile, JobProfile } from '../schemas';

const KEYWORD_EQUIVALENTS: Record<string, string[]> = {
  'rest apis': ['rest api', 'restful api', 'restful apis'],
  'ci/cd': ['cicd', 'ci / cd', 'continuous integration'],
  postgresql: ['postgres'],
  kubernetes: ['k8s'],
  javascript: ['js'],
  typescript: ['ts'],
  microservices: ['microservice'],
};

function matchesExact(haystackLower: string, term: string): boolean {
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(haystackLower);
}

function containsKeyword(haystackLower: string, keyword: string): boolean {
  if (matchesExact(haystackLower, keyword)) return true;
  const alts = KEYWORD_EQUIVALENTS[keyword.toLowerCase()];
  return alts ? alts.some((alt) => matchesExact(haystackLower, alt)) : false;
}

export function runAtsScorer(params: {
  cvText: string;
  jobProfile: JobProfile;
  candidateProfile: CandidateProfile;
  estimatedPages?: number;
  beforeScore?: number;
  sectionOrder?: string[];
}): { report: ATSReport; trace: AgentTraceStep } {
  const start = performance.now();
  const { cvText, jobProfile, candidateProfile, beforeScore } = params;
  const lower = cvText.toLowerCase();

  const keywords = jobProfile.atsKeywords.length > 0
    ? jobProfile.atsKeywords
    : [...jobProfile.mustHaveSkills, ...jobProfile.niceToHaveSkills];

  const matchedKeywords: string[] = [];
  const transferableKeywords: string[] = [];
  const missingKeywords: string[] = [];

  for (const kw of keywords) {
    if (containsKeyword(lower, kw)) {
      matchedKeywords.push(kw);
      continue;
    }
    const candidates = TRANSFERABLE_MAP[kw] || [];
    const foundTransfer = candidates.find((alt) => containsKeyword(lower, alt));
    if (foundTransfer) {
      transferableKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }

  // 1. Keyword coverage (45 pts) — transferable counts as 35% partial credit
  const kwTotal = Math.max(1, keywords.length);
  const kwRatio = (matchedKeywords.length + transferableKeywords.length * 0.35) / kwTotal;
  const keywordCoverage = Math.min(
    APP_CONFIG.atsWeights.keywordCoverage,
    Math.round(kwRatio * APP_CONFIG.atsWeights.keywordCoverage)
  );

  // 2. Must-have skill match (25 pts)
  const mustHaves = jobProfile.mustHaveSkills.length > 0 ? jobProfile.mustHaveSkills : keywords.slice(0, 6);
  const mustMatched = mustHaves.filter((m) => containsKeyword(lower, m)).length;
  const mustTransfer = mustHaves.filter(
    (m) => !containsKeyword(lower, m) && (TRANSFERABLE_MAP[m] || []).some((alt) => containsKeyword(lower, alt))
  ).length;
  const mustRatio = mustHaves.length > 0 ? (mustMatched + mustTransfer * 0.3) / mustHaves.length : 0.7;
  const mustHaveMatch = Math.min(
    APP_CONFIG.atsWeights.mustHaveMatch,
    Math.round(mustRatio * APP_CONFIG.atsWeights.mustHaveMatch)
  );

  // 3. Standard section headings (15 pts)
  const requiredSections = ['summary', 'skills', 'experience', 'education'];
  const presentSections = requiredSections.filter((s) =>
    new RegExp(`(^|\\n)\\s*(${s}|work experience|professional summary|technical skills|academic)`, 'i').test(cvText)
  ).length;
  const sectionStructure = Math.round((presentSections / requiredSections.length) * APP_CONFIG.atsWeights.sectionStructure);

  // 4. Length & density (10 pts)
  const wordCount = cvText.split(/\s+/).filter(Boolean).length;
  const estimatedPages = params.estimatedPages ?? Math.max(1, Math.ceil(wordCount / 460));
  let lengthAndDensity = 10;
  const warnings: string[] = [];
  if (estimatedPages > 2) {
    lengthAndDensity = 4;
    warnings.push(`CV spans ~${estimatedPages} pages; target is 1–2 pages for ATS readability.`);
  } else if (wordCount < 140) {
    lengthAndDensity = 6;
    warnings.push('CV is brief. Adding verified project or experience details will strengthen competitiveness.');
  }

  // 5. Date & format consistency (5 pts)
  let dateAndFormatConsistency = 5;
  if (candidateProfile.wasTwoColumnOrTable) {
    warnings.push('Original upload used two-column or table layout; converted to ATS-safe single column.');
  }
  const hasMixedYears = /\b\d{1,2}\/\d{4}\b/.test(cvText) && /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\b/i.test(cvText);
  if (hasMixedYears) {
    dateAndFormatConsistency = 2;
    warnings.push('Mixed date formats detected (e.g., MM/YYYY alongside MMM YYYY).');
  }
  if (candidateProfile.contradictions.some((c) => !c.resolved)) {
    warnings.push('Unresolved date contradiction between CV and interview answer — please confirm in Profile Review.');
  }

  const score = Math.max(
    0,
    Math.min(100, keywordCoverage + mustHaveMatch + sectionStructure + lengthAndDensity + dateAndFormatConsistency)
  );

  // Honest fit classification (never overstate weak matches!)
  const directMustRatio = mustHaves.length > 0 ? mustMatched / mustHaves.length : 0.6;
  let fitLevel: ATSReport['fitLevel'];
  let honestFitNote: string;

  if (directMustRatio >= 0.7 && score >= 75) {
    fitLevel = 'strong';
    honestFitNote = `Strong match: candidate directly satisfies ${mustMatched} of ${mustHaves.length} core requirements based on verified facts.`;
  } else if (directMustRatio >= 0.45 && score >= 55) {
    fitLevel = 'moderate';
    honestFitNote = `Moderate match: candidate covers ${mustMatched} of ${mustHaves.length} core requirements (${mustTransfer} transferable). Highlighted verified strengths honestly.`;
  } else if (directMustRatio >= 0.25 || transferableKeywords.length >= 2) {
    fitLevel = 'partial';
    honestFitNote = `Partial match: candidate directly meets ${mustMatched} of ${mustHaves.length} must-have requirements. Missing skills were NOT invented; transferable experience is surfaced honestly.`;
  } else {
    fitLevel = 'weak';
    honestFitNote = `Weak match: candidate directly meets only ${mustMatched} of ${mustHaves.length} must-have requirements${jobProfile.seniority === 'senior' || jobProfile.seniority === 'lead' ? ' for a senior-level role' : ''}. Per the Golden Rule, missing qualifications were not fabricated.`;
  }

  const report: ATSReport = {
    score,
    beforeScore,
    breakdown: {
      keywordCoverage,
      mustHaveMatch,
      sectionStructure,
      lengthAndDensity,
      dateAndFormatConsistency,
    },
    matchedKeywords,
    missingKeywords,
    transferableKeywords,
    estimatedPages,
    warnings,
    fitLevel,
    honestFitNote,
  };

  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 100) / 100);
  const deltaText = typeof beforeScore === 'number' ? ` (${beforeScore} → ${score})` : '';
  const trace: AgentTraceStep = {
    id: `tr-ats-${Date.now().toString(36)}`,
    agent: 'ATSScorer',
    action: beforeScore !== undefined ? 'Score optimized CV (before vs after)' : 'Score baseline ATS fit',
    decision: `Score ${score}/100${deltaText} · ${fitLevel.toUpperCase()} FIT · ${matchedKeywords.length}/${keywords.length} keywords matched.`,
    status: fitLevel === 'weak' ? 'warning' : 'ok',
    latencyMs,
    inputTokens: Math.ceil((cvText.length + JSON.stringify(jobProfile.atsKeywords).length) / 4),
    outputTokens: Math.ceil(JSON.stringify(report).length / 4),
    costUsd: 0,
    engine: 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { report, trace };
}
