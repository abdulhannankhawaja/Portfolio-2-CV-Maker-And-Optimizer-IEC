/**
 * Deterministic ATS Keyword Noise Filtering Engine.
 * Automatically classifies and removes generic title words, filler adjectives,
 * vague soft skills, stop-words/boilerplate, company context tokens, and
 * duplicate sub-tokens from ATS target keywords while retaining genuine
 * technical skills, domain tools, frameworks, and acronyms.
 *
 * Scoped strictly to ATS target keyword extraction so candidate CV parsing
 * and Fact-Checker provenance checks remain untouched.
 */

export type FilteredNoiseCategory =
  | 'title-word'
  | 'filler-adjective'
  | 'vague-soft-skill'
  | 'stop-word'
  | 'company-context'
  | 'duplicate-subtoken';

export interface FilteredNoiseKeyword {
  term: string;
  category: FilteredNoiseCategory;
  reason?: string;
}

export const NOISE_CATEGORY_ORDER: readonly FilteredNoiseCategory[] = [
  'title-word',
  'filler-adjective',
  'vague-soft-skill',
  'stop-word',
  'company-context',
  'duplicate-subtoken',
] as const;

export const NOISE_CATEGORY_LABELS: Record<FilteredNoiseCategory, string> = {
  'title-word': 'Title words',
  'filler-adjective': 'Filler adjectives',
  'vague-soft-skill': 'Vague soft skills',
  'stop-word': 'Stop-words & boilerplate',
  'company-context': 'Company & context',
  'duplicate-subtoken': 'Duplicate sub-tokens',
};

const DEFAULT_CATEGORY_REASONS: Record<FilteredNoiseCategory, string> = {
  'title-word': 'Generic role title or seniority term excluded to prevent inflating ATS scores.',
  'filler-adjective': 'Subjective filler adjective rather than a verifiable hard skill or credential.',
  'vague-soft-skill': 'Vague soft-skill phrase excluded from ATS targets to eliminate keyword noise.',
  'stop-word': 'Common job-posting boilerplate or non-skill term that adds no hiring signal.',
  'company-context': 'Employer or posting context token excluded from candidate skill matching.',
  'duplicate-subtoken': 'Partial word already represented by a kept multi-word skill.',
};

/**
 * Returns a human-readable explanation of why a noise term was filtered.
 * Prefers the contextual per-term reason when present and falls back cleanly
 * to the category explanation for legacy saved records.
 */
export function getNoiseFilterReason(entry: FilteredNoiseKeyword): string {
  if (entry.reason && entry.reason.trim().length > 0) {
    return entry.reason;
  }
  return DEFAULT_CATEGORY_REASONS[entry.category];
}

/**
 * Grammar glue words skipped silently so visible noise disclosures stay crisp
 * and scannable instead of repeating "the", "and", "of", "for".
 */
const GLUE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'your',
  'about', 'into', 'over', 'more', 'than', 'also', 'our', 'you', 'are', 'we',
  'who', 'what', 'when', 'where', 'which', 'while', 'can', 'all', 'has', 'had',
  'been', 'being', 'were', 'they', 'their', 'them', 'both', 'through', 'based',
  'such', 'like', 'other', 'most', 'some', 'many', 'very', 'just', 'here',
  'there', 'not', 'but', 'its', 'was', 'did', 'does', 'per', 'via', 'etc',
  'may', 'out', 'off', 'now', 'how', 'why', 'yes', 'too', 'few', 'yet',
  'any', 'one', 'two', 'three', 'four', 'five', 'per', 'own', 'who', 'within',
  'across', 'using', 'used', 'including', 'include', 'must', 'nice', 'should',
  'would', 'could', 'shall', 'need', 'needs', 'needed', 'want', 'make', 'help',
  'true', 'false', 'none', 'null', 'end', 'new', 'day', 'weekly', 'daily',
]);

/**
 * Job-description boilerplate and non-skill acronyms that leak into naive
 * keyword extractors. These are filtered AND disclosed under "Stop-words & boilerplate".
 */
export const BOILERPLATE_STOP_WORDS = new Set([
  'work', 'works', 'worked', 'working', 'team', 'teams', 'role', 'roles',
  'position', 'job', 'opening', 'experience', 'experienced', 'years', 'year',
  'months', 'month', 'skills', 'skill', 'required', 'requirement', 'requirements',
  'preferred', 'plus', 'build', 'building', 'built', 'join', 'looking', 'seeking',
  'company', 'organization', 'employer', 'remote', 'hybrid', 'onsite', 'full',
  'time', 'part', 'apply', 'benefits', 'salary', 'summary', 'qualifications',
  'bonus', 'responsibilities', 'duties', 'location', 'description', 'familiarity',
  'understanding', 'ability', 'track', 'record', 'degree', 'bachelor', 'master',
  'environment', 'customers', 'customer', 'users', 'user', 'solutions', 'solution',
  'products', 'product', 'applications', 'application', 'code', 'reviews', 'review',
  'mentor', 'mentoring', 'ensure', 'maintain', 'deliver', 'delivery', 'support',
  'drive', 'practices', 'practice', 'production', 'distributed', 'services',
  'service', 'systems', 'system', 'cloud', 'platform', 'platforms', 'data',
  'pipelines', 'pipeline', 'workflows', 'workflow', 'infrastructure',
  'deployment', 'deploy', 'containerization', 'orchestration', 'automated',
  'automation', 'testing', 'test', 'caching', 'observability', 'coverage',
  'develop', 'developing', 'design', 'designing', 'manage', 'managing',
  'create', 'creating', 'improve', 'improving', 'collaborate', 'collaborating',
  'optional', 'native', 'oriented', 'focused', 'hands', 'core', 'key', 'world',
  'opportunity', 'candidate', 'candidates', 'applicant', 'ideal', 'scale',
  'usa', 'utc', 'pst', 'est', 'pdf', 'url', 'inc', 'llc', 'ltd', 'eoe', 'dei',
  'pto', 'wfh', 'api', 'apis', 'saas', 'b2b', 'b2c', 'equal', 'diverse',
  'compensation', 'equity', 'startup', 'enterprise', 'industry', 'mission',
  'impact', 'ownership', 'report', 'reporting', 'stakeholders', 'stakeholder',
  'roadmap', 'lifecycle', 'features', 'feature', 'shipping', 'ship', 'operate',
  'operating', 'tools', 'tool', 'processes', 'process', 'standards', 'standard',
  'documentation', 'knowledge', 'proficiency', 'proficient', 'background',
  'degree', 'preferred', 'minimum', 'maximum', 'range', 'level', 'levels',
]);

export const GENERIC_TITLE_WORDS = new Set([
  'senior', 'junior', 'lead', 'staff', 'principal', 'intern', 'internship',
  'associate', 'entry', 'mid', 'graduate', 'trainee', 'apprentice',
  'manager', 'director', 'head', 'chief', 'vp', 'vice', 'president', 'executive',
  'engineer', 'engineers', 'engineering', 'developer', 'developers', 'development',
  'backend', 'frontend', 'fullstack', 'full-stack', 'software', 'web', 'mobile',
  'architect', 'architecture', 'analyst', 'analytics', 'scientist', 'science',
  'designer', 'specialist', 'consultant', 'administrator', 'coordinator',
  'technician', 'programmer', 'devops', 'sre', 'qa', 'owner', 'member',
  'marketing', 'sales', 'operations', 'finance', 'hr', 'recruiter', 'tech',
  'technical', 'project', 'sr', 'jr',
]);

export const FILLER_ADJECTIVES = new Set([
  'proven', 'dynamic', 'passionate', 'motivated', 'self-motivated', 'results-driven',
  'detail-oriented', 'fast-paced', 'energetic', 'hardworking', 'enthusiastic',
  'proactive', 'innovative', 'creative', 'dedicated', 'versatile', 'exceptional',
  'outstanding', 'excellent', 'strong', 'solid', 'deep', 'extensive', 'hands-on',
  'world-class', 'cutting-edge', 'best-in-class', 'high-performing', 'seasoned',
  'talented', 'ambitious', 'reliable', 'reliability', 'scalable', 'modern',
  'complex', 'robust', 'seamless', 'flexible', 'autonomous', 'independent',
  'adaptable', 'strategic', 'collaborative', 'multitasking', 'deadline-driven',
  'goal-oriented', 'customer-focused', 'data-driven', 'growth-minded',
  'solution-oriented', 'impactful', 'agile-minded', 'resourceful', 'hungry',
  'driven', 'thrive', 'thriving', 'great', 'good', 'able', 'best', 'high',
  'fast', 'paced', 'well', 'rockstar', 'ninja', 'guru', 'wizard', 'synergy',
  'disruptive', 'top-notch', 'self-driven', 'mission-driven', 'detail',
  'results', 'cutting', 'edge', 'world', 'class', 'best-in', 'high-growth',
  'high-impact', 'end-to-end', 'cross-cutting', 'next-gen', 'state-of-the-art',
  'nimble', 'scrappy', 'tenacious', 'fearless', 'relentless', 'obsessed',
]);

/**
 * Multi-word vague soft-skill phrases detected via boundary-safe regex.
 * Filtered out from ATS target keywords only.
 */
export const VAGUE_SOFT_SKILL_PHRASES: readonly string[] = [
  'excellent communication',
  'strong communication',
  'verbal communication',
  'written communication',
  'interpersonal skills',
  'team player',
  'self-starter',
  'self starter',
  'cross-functional leadership',
  'cross-functional collaboration',
  'problem solving',
  'problem-solving',
  'time management',
  'attention to detail',
  'work ethic',
  'fast learner',
  'quick learner',
  'critical thinking',
  'analytical thinking',
  'active listening',
  'emotional intelligence',
  'conflict resolution',
  'decision making',
  'decision-making',
  'organizational skills',
  'people skills',
  'soft skills',
  'relationship building',
  'positive attitude',
  'can-do attitude',
  'growth mindset',
  'leadership skills',
  'presentation skills',
  'negotiation skills',
  'stakeholder communication',
  'team spirit',
  'self-directed',
  'go-getter',
  'natural leader',
  'cultural fit',
];

/**
 * Single-word vague soft-skill terms (including taxonomy entries that should
 * be excluded from ATS keyword targets).
 */
export const VAGUE_SOFT_SKILL_TERMS = new Set([
  'communication',
  'communications',
  'communicator',
  'problem-solving',
  'teamwork',
  'self-starter',
  'cross-functional',
  'interpersonal',
  'adaptability',
  'accountability',
  'empathy',
  'multitasking',
  'collaboration',
  'curiosity',
  'initiative',
  'flexibility',
  'integrity',
  'professionalism',
  'articulate',
  'charismatic',
  'empathetic',
  'dependable',
  'trustworthy',
  'diplomatic',
  'persuasive',
  'resilient',
  'coachable',
]);

const VAGUE_SOFT_SKILL_SET = new Set(
  VAGUE_SOFT_SKILL_PHRASES.map((p) => p.toLowerCase())
);

export function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9+#./-]+$/g, '');
}

export function isTechnicalOrAcronymToken(raw: string, normalized: string): boolean {
  if (/^[A-Z][A-Z0-9]{1,7}$/.test(raw)) return true; // Acronyms like RBAC, GDPR, SOC, SLA, ORM, SDK, SSO
  if (/[0-9+#/]/.test(raw) && /[A-Za-z]/.test(raw) && normalized.length >= 2) return true; // OAuth2, ES6, C++, CI/CD
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(raw)) return true; // GraphQL, iOS, gRPC, FastAPI
  if (/^[A-Z][a-z]+[A-Z][A-Za-z0-9]*$/.test(raw)) return true; // BigQuery, GitLab, OpenTelemetry
  if (/^[A-Za-z]+\.[A-Za-z0-9]+$/.test(raw)) return true; // Node.js, Vue.js, Next.js
  return false;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsPhrase(haystackLower: string, phrase: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRegex(phrase.toLowerCase())}([^a-z0-9]|$)`, 'i').test(haystackLower);
}

export function isVagueSoftSkill(term: string): boolean {
  const low = term.trim().toLowerCase();
  return VAGUE_SOFT_SKILL_TERMS.has(low) || VAGUE_SOFT_SKILL_SET.has(low);
}

export interface FilterAtsKeywordsInput {
  rawText: string;
  extractedSkills: string[];
  roleTitle: string;
  company?: string;
  maxExtraKeywords?: number;
}

export interface FilterAtsKeywordsResult {
  keptSkills: string[];
  extraKeywords: string[];
  filteredNoise: FilteredNoiseKeyword[];
}

/**
 * Classifies and filters noise terms out of job-description skill/keyword extraction.
 * Returns cleaned taxonomy skills, high-signal non-taxonomy technical terms, and a
 * categorized list of automatically removed noise words/phrases.
 */
export function filterAtsKeywords(input: FilterAtsKeywordsInput): FilterAtsKeywordsResult {
  const { rawText, extractedSkills, roleTitle, company, maxExtraKeywords = 6 } = input;
  const lowerText = rawText.toLowerCase();

  // Track filtered noise deduplicated by lowercase term with frequency, category, and contextual reason
  const noiseMap = new Map<string, { term: string; category: FilteredNoiseCategory; count: number; reason?: string }>();
  const phraseCoveredWords = new Set<string>();

  function recordNoise(displayTerm: string, category: FilteredNoiseCategory, weight = 1, reason?: string) {
    const clean = displayTerm.trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+#./-]+$/g, '');
    const key = clean.toLowerCase();
    if (!key || key.length < 2) return;
    const existing = noiseMap.get(key);
    if (existing) {
      existing.count += weight;
      if (!existing.reason && reason) existing.reason = reason;
      return;
    }
    noiseMap.set(key, { term: clean, category, count: weight, reason });
  }

  // 1. Exclude vague soft skills from extracted taxonomy skills (ATS targets only)
  const keptSkills: string[] = [];
  for (const skill of extractedSkills) {
    if (isVagueSoftSkill(skill)) {
      recordNoise(
        skill.toLowerCase(),
        'vague-soft-skill',
        5,
        `"${skill}" is a vague soft skill excluded from ATS keyword targets to reduce noise.`
      );
      for (const p of skill.toLowerCase().split(/[\s\-]+/)) {
        if (p) phraseCoveredWords.add(p);
      }
      continue;
    }
    keptSkills.push(skill);
  }

  // 2. Detect multi-word vague soft-skill phrases in raw JD prose
  for (const phrase of VAGUE_SOFT_SKILL_PHRASES) {
    if (containsPhrase(lowerText, phrase)) {
      recordNoise(
        phrase,
        'vague-soft-skill',
        4,
        `Vague soft-skill phrase "${phrase}" is subjective and excluded from ATS scoring.`
      );
      for (const p of phrase.split(/[\s\-]+/)) {
        if (p) phraseCoveredWords.add(p);
      }
    }
  }

  // 3. Build company/title context exclusion set (never excluding exact kept tech skills)
  const keptLower = new Set(keptSkills.map((s) => s.toLowerCase()));
  const titleWords = new Set<string>();
  for (const p of roleTitle.match(/[A-Za-z0-9/+\-.]+/g) || []) {
    const low = normalizeToken(p);
    if (low && !keptLower.has(low)) titleWords.add(low);
  }
  const companyWords = new Set<string>();
  if (company) {
    for (const p of company.match(/[A-Za-z0-9/+\-.]+/g) || []) {
      const low = normalizeToken(p);
      if (low && !keptLower.has(low)) companyWords.add(low);
    }
  }

  // 4. Build sub-token map from kept multi-word skills so "REST" (from "REST APIs")
  // or "GitHub" (from "GitHub Actions") explain the exact parent skill they duplicate.
  const knownTokenParents = new Map<string, string>();
  for (const s of keptSkills) {
    const parts = s.match(/[A-Za-z0-9/+\-.]+/g) || [];
    if (parts.length > 1) {
      for (const part of parts) {
        const partLow = normalizeToken(part);
        if (partLow && !keptLower.has(partLow) && !knownTokenParents.has(partLow)) {
          knownTokenParents.set(partLow, s);
        }
      }
    }
  }

  // 5. Scan tokens (allowing hyphenated adjectives like detail-oriented, fast-paced, results-driven)
  const rawDisplay = new Map<string, string>();
  const wordFreq = new Map<string, number>();
  const techSignal = new Set<string>();

  const tokens = rawText.match(/\b[A-Za-z][A-Za-z0-9/+\-.]*(?:-[A-Za-z0-9]+)*\b/g) || [];
  for (const raw of tokens) {
    const cleanRaw = raw.replace(/[.,;:!?)]+$/, '');
    const low = normalizeToken(cleanRaw);
    if (!low || low.length < 2 || /^\d+$/.test(low)) continue;

    // Exact match to a kept skill -> keep silently
    if (keptLower.has(low)) continue;

    // Grammar glue -> skip silently
    if (GLUE_STOP_WORDS.has(low)) continue;

    // Avoid shattering already-captured multi-word soft-skill phrases into fragments
    if (phraseCoveredWords.has(low) && !GENERIC_TITLE_WORDS.has(low) && !companyWords.has(low)) {
      continue;
    }

    // Order of precedence for clean, intuitive categorization:
    if (VAGUE_SOFT_SKILL_TERMS.has(low)) {
      recordNoise(
        low,
        'vague-soft-skill',
        1,
        `Vague soft skill "${low}" is excluded from ATS targets so scores reflect concrete skills.`
      );
      continue;
    }
    if (FILLER_ADJECTIVES.has(low)) {
      recordNoise(
        low,
        'filler-adjective',
        1,
        `Filler adjective "${low}" describes tone or style rather than a verifiable requirement.`
      );
      continue;
    }
    if (GENERIC_TITLE_WORDS.has(low)) {
      recordNoise(
        low,
        'title-word',
        1,
        `Generic job title or seniority word "${low}" excluded from skill matching.`
      );
      continue;
    }
    if (companyWords.has(low) && !BOILERPLATE_STOP_WORDS.has(low)) {
      const label = cleanRaw.length <= 24 ? cleanRaw : low;
      recordNoise(
        label,
        'company-context',
        2,
        company
          ? `Employer name token from "${company}" excluded from ATS keyword matching.`
          : `Job-posting context token excluded from ATS keyword matching.`
      );
      continue;
    }
    if (titleWords.has(low) && !BOILERPLATE_STOP_WORDS.has(low)) {
      recordNoise(
        low,
        'title-word',
        1,
        `Word from the role title "${roleTitle}" excluded so it doesn't dilute skill coverage.`
      );
      continue;
    }
    const parentSkill = knownTokenParents.get(low);
    if (parentSkill) {
      if (!BOILERPLATE_STOP_WORDS.has(low)) {
        recordNoise(
          cleanRaw,
          'duplicate-subtoken',
          1,
          `Already covered by kept multi-word skill "${parentSkill}" to avoid double-counting.`
        );
      }
      continue;
    }
    if (BOILERPLATE_STOP_WORDS.has(low)) {
      recordNoise(
        low,
        'stop-word',
        1,
        `Common job-description boilerplate term "${low}" excluded for sharper signal.`
      );
      continue;
    }

    // High-signal non-taxonomy technical token / acronym check
    if (isTechnicalOrAcronymToken(cleanRaw, low)) {
      techSignal.add(low);
      if (!rawDisplay.has(low)) rawDisplay.set(low, cleanRaw);
    }
    wordFreq.set(low, (wordFreq.get(low) || 0) + 1);
  }

  const extraKeywords = Array.from(wordFreq.entries())
    .filter(([w, count]) => {
      if (techSignal.has(w)) {
        return w.length >= 3 || (count >= 2 && w.length >= 2);
      }
      return false;
    })
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxExtraKeywords)
    .map(([w]) => rawDisplay.get(w) || w);

  // Build ordered, capped filtered noise list (most frequent per category first)
  const MAX_PER_CATEGORY = 14;
  const grouped = new Map<FilteredNoiseCategory, Array<{ term: string; category: FilteredNoiseCategory; count: number; reason?: string }>>();
  for (const cat of NOISE_CATEGORY_ORDER) grouped.set(cat, []);
  for (const entry of noiseMap.values()) {
    grouped.get(entry.category)!.push(entry);
  }

  const filteredNoise: FilteredNoiseKeyword[] = [];
  for (const cat of NOISE_CATEGORY_ORDER) {
    const entries = grouped.get(cat)!;
    entries.sort((a, b) => b.count - a.count || a.term.localeCompare(b.term));
    for (const item of entries.slice(0, MAX_PER_CATEGORY)) {
      filteredNoise.push({
        term: item.term,
        category: item.category,
        reason: item.reason,
      });
    }
  }

  return { keptSkills, extraKeywords, filteredNoise };
}
