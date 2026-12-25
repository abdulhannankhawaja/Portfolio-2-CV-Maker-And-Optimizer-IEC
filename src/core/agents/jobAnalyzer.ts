/**
 * Agent 1: JobAnalyzer
 * Extracts role title, seniority, domain, must-have vs nice-to-have skills,
 * responsibilities, ATS keywords, education requirement, and flags vague JDs.
 */
import { extractSkillsFromText } from '../parsing';
import { filterAtsKeywords } from '../keywordFilter';
import type { AgentTraceStep, JobProfile } from '../schemas';
import { APP_CONFIG } from '../config';

function inferSeniority(text: string): JobProfile['seniority'] {
  const lower = text.toLowerCase();
  if (/\b(vp|vice president|cto|ceo|chief|director|head of)\b/.test(lower)) return 'executive';
  if (/\b(staff|principal|architect|tech lead|team lead|lead\s+\w+|engineering manager)\b/.test(lower)) return 'lead';
  if (/\b(senior|sr\.?|sr\s+)\b/.test(lower)) return 'senior';
  if (/\b(intern|internship|trainee|apprentice)\b/.test(lower)) return 'intern';
  if (/\b(junior|jr\.?|entry[\s\-]level|graduate|associate|fresh grad)\b/.test(lower)) return 'junior';
  if (/\b(mid[\s\-]level|intermediate|\b2\s*[-–]\s*5\s*years|\b3\+?\s*years)\b/.test(lower)) return 'mid';
  return 'unspecified';
}

function inferDomain(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(fintech|banking|payments|stripe|ledger|trading)\b/.test(lower)) return 'Fintech & Payments';
  if (/\b(health|clinical|hipaa|medical|biotech|patient)\b/.test(lower)) return 'Healthcare & Biotech';
  if (/\b(llm|genai|machine learning|ai agent|nlp|rag|mlops)\b/.test(lower)) return 'AI & Machine Learning';
  if (/\b(e-commerce|ecommerce|retail|shopify|marketplace)\b/.test(lower)) return 'E-Commerce & Retail';
  if (/\b(saas|b2b|enterprise software|cloud platform)\b/.test(lower)) return 'B2B SaaS & Cloud';
  if (/\b(analytics|data warehouse|etl|bi|dashboard|snowflake)\b/.test(lower)) return 'Data & Analytics';
  if (/\b(security|cyber|infosec|soc 2|owasp)\b/.test(lower)) return 'Cybersecurity';
  if (/\b(edtech|learning|education|university|student)\b/.test(lower)) return 'Education Technology';
  if (/\b(marketing|seo|growth|content|demand gen)\b/.test(lower)) return 'Growth & Marketing';
  return 'Software & Technology';
}

function inferRoleTitle(text: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(0, 6)) {
    const cleaned = line
      .replace(/^(job\s*title|role|position|we\s+are\s+hiring|hiring\s*:?)\s*[:\-–—]?\s*/i, '')
      .replace(/^#+\s*/, '')
      .trim();
    if (
      cleaned.length >= 4 &&
      cleaned.length <= 75 &&
      !cleaned.endsWith('.') &&
      /(engineer|developer|architect|scientist|analyst|manager|designer|lead|specialist|consultant|administrator|intern|associate|coordinator|director)/i.test(cleaned)
    ) {
      return cleaned.split(/[|•]/)[0].trim();
    }
  }
  const firstLine = (lines[0] || 'Target Role').replace(/^#+\s*/, '').trim();
  return firstLine.length <= 65 ? firstLine : firstLine.slice(0, 62) + '...';
}

function inferCompany(text: string): string | undefined {
  const match = text.match(/(?:company|organization|employer)\s*:\s*([A-Z][A-Za-z0-9\s&.,\-]{1,40})/i);
  if (match) return match[1].split('\n')[0].trim();
  const atMatch = text.match(/\bat\s+([A-Z][A-Za-z0-9&\-.]{2,28})(?:\s+we|\s+is|\.|,)/);
  if (atMatch && !['Least', 'Scale', 'Home', 'Work', 'Time', 'Most'].includes(atMatch[1])) {
    return atMatch[1].trim();
  }
  return undefined;
}

export function runJobAnalyzer(
  sanitizedJd: string,
  injectionWarnings: string[] = []
): { jobProfile: JobProfile; trace: AgentTraceStep } {
  const start = performance.now();

  const title = inferRoleTitle(sanitizedJd);
  const company = inferCompany(sanitizedJd);
  const seniority = inferSeniority(sanitizedJd);
  const domain = inferDomain(sanitizedJd);

  const yearsMatch = sanitizedJd.match(/\b(\d{1,2})\+?\s*(?:[-–to]+\s*\d{1,2}\s*)?years?\s+(?:of\s+)?(?:experience|in|building|working)/i);
  const minYearsExperience = yearsMatch ? Math.min(20, Number(yearsMatch[1])) : undefined;

  const eduMatch = sanitizedJd.match(/\b(Bachelor'?s|Master'?s|Ph\.?D\.?|B\.?Sc\.?|B\.?E\.?|M\.?Sc\.?|Computer Science degree|degree in [A-Za-z\s]{3,30})\b/i);
  const educationRequirement = eduMatch ? eduMatch[0].trim() : undefined;

  // Segment lines into must-have vs nice-to-have vs responsibilities
  const lines = sanitizedJd.split('\n').map((l) => l.trim()).filter(Boolean);
  let bucket: 'general' | 'must' | 'nice' | 'resp' = 'general';
  const mustLines: string[] = [];
  const niceLines: string[] = [];
  const respLines: string[] = [];

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (/nice[\s\-]to[\s\-]have|preferred|bonus|plus\s*:|good\s+to\s+have/i.test(lower) && line.length < 60) {
      bucket = 'nice';
      continue;
    }
    if (/must[\s\-]have|requirements?|qualifications?|what\s+you\s+bring|required\s+skills|who\s+you\s+are/i.test(lower) && line.length < 60) {
      bucket = 'must';
      continue;
    }
    if (/responsibilities|what\s+you('ll|\s+will)\s+do|day[\s\-]to[\s\-]day|key\s+duties/i.test(lower) && line.length < 60) {
      bucket = 'resp';
      continue;
    }

    if (bucket === 'nice') niceLines.push(line);
    else if (bucket === 'must') mustLines.push(line);
    else if (bucket === 'resp') {
      if (line.length > 15 && respLines.length < 6) respLines.push(line.replace(/^[-•*]\s+/, '').trim());
    }
  }

  const extractedSkills = extractSkillsFromText(sanitizedJd);
  const { keptSkills: allSkills, extraKeywords, filteredNoise } = filterAtsKeywords({
    rawText: sanitizedJd,
    extractedSkills,
    roleTitle: title,
    company,
    maxExtraKeywords: 6,
  });

  const keptSkillSet = new Set(allSkills);
  const niceSkillsSet = new Set(extractSkillsFromText(niceLines.join('\n')).filter((s) => keptSkillSet.has(s)));
  const mustSectionSkills = extractSkillsFromText(mustLines.join('\n')).filter((s) => keptSkillSet.has(s));

  const mustHaveSkills: string[] = [];
  const niceToHaveSkills: string[] = [];

  for (const s of allSkills) {
    if (niceSkillsSet.has(s) && !mustSectionSkills.includes(s)) {
      niceToHaveSkills.push(s);
    } else if (mustSectionSkills.includes(s) || mustHaveSkills.length < 8) {
      mustHaveSkills.push(s);
    } else {
      niceToHaveSkills.push(s);
    }
  }

  const seenAtsLower = new Set<string>();
  const atsKeywords: string[] = [];
  for (const kw of [...mustHaveSkills, ...niceToHaveSkills, ...extraKeywords]) {
    const low = kw.toLowerCase();
    if (!seenAtsLower.has(low)) {
      seenAtsLower.add(low);
      atsKeywords.push(kw);
    }
    if (atsKeywords.length >= 18) break;
  }

  const vagueRequirements = mustHaveSkills.length <= 1 && sanitizedJd.split(/\s+/).length < 65;

  const jobProfile: JobProfile = {
    title,
    company,
    seniority,
    domain,
    minYearsExperience,
    mustHaveSkills: mustHaveSkills.slice(0, 12),
    niceToHaveSkills: niceToHaveSkills.slice(0, 8),
    responsibilities: respLines.length > 0 ? respLines : lines.filter((l) => /^[-•*]\s+/.test(l)).slice(0, 5).map((l) => l.replace(/^[-•*]\s+/, '')),
    atsKeywords,
    filteredNoiseKeywords: filteredNoise,
    educationRequirement,
    vagueRequirements,
    truncatedFromChars: sanitizedJd.length > 16000 ? sanitizedJd.length : undefined,
    sanitizedText: sanitizedJd.slice(0, 16000),
    injectionWarnings,
  };

  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 100) / 100);
  const inputTokens = Math.ceil(sanitizedJd.length / 4);
  const outputTokens = Math.ceil(JSON.stringify(jobProfile).length / 4);

  const trace: AgentTraceStep = {
    id: `tr-job-${Date.now().toString(36)}`,
    agent: 'JobAnalyzer',
    action: 'Analyze target job description',
    decision: `Extracted "${title}" (${seniority}) · ${jobProfile.mustHaveSkills.length} must-have · ${jobProfile.niceToHaveSkills.length} nice-to-have · ${filteredNoise.length} noise terms filtered${vagueRequirements ? ' · Flagged vague requirements' : ''}.`,
    status: vagueRequirements ? 'warning' : 'ok',
    latencyMs,
    inputTokens,
    outputTokens,
    costUsd: (inputTokens * APP_CONFIG.costPerMillionTokens.deterministicLocal.input) / 1_000_000,
    engine: 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { jobProfile, trace };
}
