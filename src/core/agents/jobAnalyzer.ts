/**
 * Agent 1: JobAnalyzer
 * Extracts role title, seniority, domain, must-have vs nice-to-have skills,
 * responsibilities, ATS keywords, education requirement, and flags vague JDs.
 */
import { extractSkillsFromText } from '../parsing';
import type { AgentTraceStep, JobProfile } from '../schemas';
import { APP_CONFIG } from '../config';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'your',
  'about', 'into', 'over', 'more', 'than', 'also', 'work', 'works', 'worked',
  'working', 'team', 'teams', 'role', 'roles', 'position', 'job', 'opening',
  'must', 'nice', 'should', 'would', 'could', 'shall', 'able', 'good', 'strong',
  'experience', 'experienced', 'years', 'year', 'months', 'month', 'skills',
  'skill', 'required', 'requirement', 'requirements', 'preferred', 'plus',
  'using', 'used', 'build', 'building', 'built', 'our', 'you', 'are', 'we',
  'who', 'what', 'when', 'where', 'which', 'while', 'can', 'all', 'has', 'had',
  'been', 'being', 'were', 'they', 'their', 'them', 'join', 'looking', 'seeking',
  'company', 'organization', 'employer', 'remote', 'hybrid', 'onsite', 'full',
  'time', 'part', 'apply', 'benefits', 'salary', 'including', 'include', 'across',
  'within', 'both', 'through', 'based', 'summary', 'qualifications', 'bonus',
  'responsibilities', 'duties', 'location', 'description', 'familiarity',
  'understanding', 'ability', 'proven', 'track', 'record', 'degree', 'bachelor',
  'master', 'environment', 'customers', 'customer', 'users', 'user', 'solutions',
  'solution', 'products', 'product', 'applications', 'application', 'code',
  'reviews', 'review', 'mentor', 'mentoring', 'ensure', 'maintain', 'deliver',
  'delivery', 'support', 'drive', 'help', 'make', 'well', 'such', 'like',
  'high', 'scale', 'scalable', 'reliable', 'reliability', 'fast', 'paced',
  'best', 'practices', 'practice', 'production', 'distributed', 'services',
  'service', 'systems', 'system', 'cloud', 'platform', 'platforms', 'data',
  'pipelines', 'pipeline', 'workflows', 'workflow', 'infrastructure',
  'deployment', 'deploy', 'containerization', 'orchestration', 'automated',
  'automation', 'testing', 'test', 'caching', 'observability', 'coverage',
  'modern', 'complex', 'end', 'new', 'day', 'weekly', 'daily', 'other', 'most',
  'some', 'many', 'very', 'just', 'here', 'there', 'need', 'needs', 'needed',
  'want', 'develop', 'developing', 'design', 'designing', 'manage', 'managing',
  'create', 'creating', 'improve', 'improving', 'collaborate', 'collaborating',
  'optional', 'native', 'oriented', 'focused', 'hands', 'core', 'key', 'world',
  'opportunity', 'candidate', 'candidates', 'applicant', 'ideal', 'great',
]);

const GENERIC_TITLE_WORDS = new Set([
  'senior', 'junior', 'lead', 'staff', 'principal', 'intern', 'internship',
  'associate', 'entry', 'level', 'mid', 'graduate', 'trainee', 'apprentice',
  'manager', 'director', 'head', 'chief', 'vp', 'vice', 'president', 'executive',
  'engineer', 'engineers', 'engineering', 'developer', 'developers', 'development',
  'backend', 'frontend', 'fullstack', 'full-stack', 'software', 'web', 'mobile',
  'architect', 'architecture', 'analyst', 'analytics', 'scientist', 'science',
  'designer', 'specialist', 'consultant', 'administrator', 'coordinator',
  'technician', 'programmer', 'devops', 'sre', 'qa', 'owner', 'member',
  'marketing', 'sales', 'operations', 'finance', 'hr', 'recruiter', 'tech',
  'technical', 'systems', 'platform', 'data', 'cloud', 'product', 'project',
]);

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9+#./-]+$/g, '');
}

function isTechnicalOrAcronymToken(raw: string, normalized: string): boolean {
  if (/^[A-Z][A-Z0-9]{1,7}$/.test(raw)) return true; // Acronyms like RBAC, GDPR, SOC, SLA, ORM, SDK, SSO
  if (/[0-9+#/]/.test(raw) && /[A-Za-z]/.test(raw) && normalized.length >= 2) return true; // e.g., OAuth2, ES6, C++, CI/CD
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(raw)) return true; // camelCase / brand tech like GraphQL, iOS, gRPC, FastAPI
  if (/^[A-Z][a-z]+[A-Z][A-Za-z0-9]*$/.test(raw)) return true; // PascalCase tech like BigQuery, GitLab, OpenTelemetry
  if (/^[A-Za-z]+\.[A-Za-z0-9]+$/.test(raw)) return true; // Dotted framework names like Node.js, Vue.js, Next.js
  return false;
}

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

  const allSkills = extractSkillsFromText(sanitizedJd);
  const niceSkillsSet = new Set(extractSkillsFromText(niceLines.join('\n')));
  const mustSectionSkills = extractSkillsFromText(mustLines.join('\n'));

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

  // Build exclusion set from inferred role title and company name so generic
  // title/employer words never leak into ATS keywords or keyword matrices.
  const excludedContextWords = new Set<string>();
  for (const source of [title, company || '']) {
    const parts = source.match(/[A-Za-z0-9/+\-.]+/g) || [];
    for (const p of parts) {
      const low = normalizeToken(p);
      if (low && !allSkills.some((s) => s.toLowerCase() === low)) {
        excludedContextWords.add(low);
      }
    }
  }

  // Extract genuine non-taxonomy technical terms / acronyms (skipping generic prose & title noise)
  const rawDisplay = new Map<string, string>();
  const wordFreq = new Map<string, number>();
  const techSignal = new Set<string>();
  const knownLower = new Set(allSkills.map((s) => s.toLowerCase()));
  const knownTokenParts = new Set<string>();
  for (const s of allSkills) {
    for (const part of s.match(/[A-Za-z0-9/+\-.]+/g) || []) {
      const partLow = normalizeToken(part);
      if (partLow) knownTokenParts.add(partLow);
    }
  }

  const tokens = sanitizedJd.match(/\b[A-Za-z][A-Za-z0-9/+\-.]{1,20}\b/g) || [];
  for (const raw of tokens) {
    const cleanRaw = raw.replace(/[.,;:!?)]+$/, '');
    const low = normalizeToken(cleanRaw);
    if (!low || low.length < 2 || /^\d+$/.test(low)) continue;
    if (STOP_WORDS.has(low) || GENERIC_TITLE_WORDS.has(low) || excludedContextWords.has(low)) continue;
    if (knownLower.has(low) || knownTokenParts.has(low)) continue;
    if (['about', 'must', 'nice', 'have', 'true', 'false', 'none', 'null', 'usa', 'utc', 'pst', 'est', 'pdf', 'url', 'inc', 'llc', 'ltd', 'eoe', 'dei', 'pto', 'wfh', 'api', 'apis', 'saas', 'b2b', 'b2c'].includes(low)) continue;

    if (isTechnicalOrAcronymToken(cleanRaw, low)) {
      techSignal.add(low);
      if (!rawDisplay.has(low)) rawDisplay.set(low, cleanRaw);
    }
    wordFreq.set(low, (wordFreq.get(low) || 0) + 1);
  }

  const extraKeywords = Array.from(wordFreq.entries())
    .filter(([w, count]) => {
      if (techSignal.has(w)) {
        // Require at least 1 occurrence for strong acronyms/mixed-case tech tokens (len >= 3)
        return w.length >= 3 || (count >= 2 && w.length >= 2);
      }
      return false;
    })
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([w]) => rawDisplay.get(w) || w);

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
    decision: `Extracted "${title}" (${seniority}) · ${jobProfile.mustHaveSkills.length} must-have · ${jobProfile.niceToHaveSkills.length} nice-to-have${vagueRequirements ? ' · Flagged vague requirements' : ''}.`,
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
