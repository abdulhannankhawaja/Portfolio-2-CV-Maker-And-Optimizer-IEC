/**
 * Structured CV parsing, skill taxonomy matching, date normalization,
 * two-column/LinkedIn layout cleanup, and contradiction detection.
 */
import type {
  CandidateProfile,
  Contradiction,
  EducationEntry,
  ExperienceEntry,
  FactItem,
  ProjectEntry,
} from './schemas';

let idSeq = 1;
export function nextId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq}`;
}

export const KNOWN_SKILLS_TAXONOMY: string[] = [
  // Languages
  'Python', 'TypeScript', 'JavaScript', 'Java', 'C++', 'C#', 'Go', 'Rust', 'SQL', 'PHP', 'Ruby', 'Swift', 'Kotlin', 'Scala', 'R', 'Bash', 'HTML', 'CSS',
  // Backend & Web
  'FastAPI', 'Django', 'Flask', 'Node.js', 'Express', 'NestJS', 'Spring Boot', 'React', 'Next.js', 'Vue', 'Angular', 'Tailwind CSS', 'GraphQL', 'REST APIs', 'gRPC', 'WebSockets', 'Microservices', 'OAuth', 'JWT',
  // Data & Databases
  'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'SQLite', 'DynamoDB', 'Elasticsearch', 'Snowflake', 'BigQuery', 'Spark', 'Kafka', 'Airflow', 'ETL', 'Pandas', 'NumPy', 'Tableau', 'Power BI', 'Excel', 'Looker', 'dbt',
  // Cloud & DevOps
  'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Terraform', 'Ansible', 'Linux', 'CI/CD', 'GitHub Actions', 'Jenkins', 'GitLab CI', 'Nginx', 'Prometheus', 'Grafana', 'Datadog', 'OpenTelemetry', 'S3', 'Lambda', 'EC2', 'Cloud Run',
  // AI / ML
  'Machine Learning', 'Deep Learning', 'PyTorch', 'TensorFlow', 'Scikit-learn', 'NLP', 'LLMs', 'RAG', 'LangChain', 'LangGraph', 'CrewAI', 'Prompt Engineering', 'Vector Databases', 'Computer Vision', 'MLOps', 'Evaluation', 'Guardrails',
  // Testing & Practices
  'pytest', 'Jest', 'Playwright', 'Cypress', 'Unit Testing', 'TDD', 'Git', 'Agile', 'Scrum', 'Jira', 'Confluence', 'Figma', 'System Design', 'API Design', 'Security', 'OWASP', 'GDPR', 'HIPAA', 'SOC 2',
  // Product / Business / Soft Skills
  'Stakeholder Management', 'Cross-functional Leadership', 'Team Leadership', 'Mentoring', 'Project Management', 'Product Strategy', 'A/B Testing', 'Customer Discovery', 'Budget Management', 'Technical Writing', 'Public Speaking', 'Problem Solving', 'Communication', 'Financial Modeling', 'CRM', 'Salesforce', 'HubSpot', 'SEO', 'Content Strategy', 'Google Analytics',
];

export const TRANSFERABLE_MAP: Record<string, string[]> = {
  AWS: ['GCP', 'Azure', 'Docker', 'Cloud Run', 'Terraform'],
  GCP: ['AWS', 'Azure', 'Cloud Run', 'Docker'],
  Azure: ['AWS', 'GCP', 'Docker'],
  Kubernetes: ['Docker', 'CI/CD', 'Terraform', 'Linux'],
  Docker: ['Linux', 'CI/CD', 'Kubernetes'],
  FastAPI: ['Flask', 'Django', 'Python', 'REST APIs', 'Express'],
  Django: ['FastAPI', 'Flask', 'Python', 'PostgreSQL'],
  Flask: ['FastAPI', 'Django', 'Python', 'REST APIs'],
  React: ['Vue', 'Angular', 'Next.js', 'TypeScript', 'JavaScript'],
  'Next.js': ['React', 'TypeScript', 'Node.js'],
  PostgreSQL: ['MySQL', 'SQL', 'SQLite', 'DynamoDB'],
  MySQL: ['PostgreSQL', 'SQL', 'SQLite'],
  LangGraph: ['LangChain', 'CrewAI', 'LLMs', 'Python'],
  LangChain: ['LangGraph', 'LLMs', 'RAG', 'Python'],
  Terraform: ['Ansible', 'AWS', 'Docker', 'CI/CD'],
  'CI/CD': ['GitHub Actions', 'Jenkins', 'GitLab CI', 'Docker'],
  'GitHub Actions': ['CI/CD', 'GitLab CI', 'Jenkins'],
  TypeScript: ['JavaScript', 'Node.js', 'React'],
  JavaScript: ['TypeScript', 'Node.js', 'React'],
  'Team Leadership': ['Mentoring', 'Scrum', 'Stakeholder Management', 'Project Management'],
  'REST APIs': ['GraphQL', 'FastAPI', 'Express', 'API Design'],
  'System Design': ['Microservices', 'API Design', 'Cloud Run', 'PostgreSQL'],
  'Product Strategy': ['Stakeholder Management', 'A/B Testing', 'Customer Discovery', 'Project Management'],
  'Machine Learning': ['Python', 'Pandas', 'SQL', 'Data'],
  RAG: ['LLMs', 'Vector Databases', 'NLP', 'Python'],
};

const SKILL_ALIASES: Record<string, string> = {
  reactjs: 'React',
  'react.js': 'React',
  nextjs: 'Next.js',
  nodejs: 'Node.js',
  node: 'Node.js',
  postgres: 'PostgreSQL',
  k8s: 'Kubernetes',
  'rest api': 'REST APIs',
  restful: 'REST APIs',
  'amazon web services': 'AWS',
  'google cloud': 'GCP',
  'google cloud platform': 'GCP',
  'microsoft azure': 'Azure',
  cicd: 'CI/CD',
  'ci / cd': 'CI/CD',
  'large language models': 'LLMs',
  llm: 'LLMs',
  'scikit learn': 'Scikit-learn',
  sklearn: 'Scikit-learn',
  tailwind: 'Tailwind CSS',
  'power bi': 'Power BI',
  'github action': 'GitHub Actions',
  'gitlab': 'GitLab CI',
  'fast api': 'FastAPI',
  'open telemetry': 'OpenTelemetry',
  'py test': 'pytest',
  'unit test': 'Unit Testing',
  'unit tests': 'Unit Testing',
  'team lead': 'Team Leadership',
  'led a team': 'Team Leadership',
  'led team': 'Team Leadership',
  'managed a team': 'Team Leadership',
  'a/b test': 'A/B Testing',
  'ab testing': 'A/B Testing',
  'typescript': 'TypeScript',
  'javascript': 'JavaScript',
  'html5': 'HTML',
  'css3': 'CSS',
  'mongo': 'MongoDB',
  'elastic': 'Elasticsearch',
};

const MONTH_MAP: Record<string, string> = {
  jan: 'Jan', january: 'Jan',
  feb: 'Feb', february: 'Feb',
  mar: 'Mar', march: 'Mar',
  apr: 'Apr', april: 'Apr',
  may: 'May',
  jun: 'Jun', june: 'Jun',
  jul: 'Jul', july: 'Jul',
  aug: 'Aug', august: 'Aug',
  sep: 'Sep', sept: 'Sep', september: 'Sep',
  oct: 'Oct', october: 'Oct',
  nov: 'Nov', november: 'Nov',
  dec: 'Dec', december: 'Dec',
};

/**
 * Normalizes inconsistent date formats (e.g., "01/2021", "January 2021", "2021")
 * to ATS-friendly "MMM YYYY" or "YYYY" without changing factual meaning.
 */
export function normalizeDateToken(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (/^(present|current|now|ongoing)$/i.test(cleaned)) return 'Present';

  // MM/YYYY or MM-YYYY
  const slashMatch = cleaned.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (slashMatch) {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(slashMatch[1]) - 1;
    if (mIdx >= 0 && mIdx < 12) return `${monthNames[mIdx]} ${slashMatch[2]}`;
  }

  // Month YYYY
  const wordMatch = cleaned.match(/^([A-Za-z]+)\.?\s+(\d{4})$/);
  if (wordMatch) {
    const abbr = MONTH_MAP[wordMatch[1].toLowerCase()];
    if (abbr) return `${abbr} ${wordMatch[2]}`;
  }

  // YYYY-MM
  const isoMatch = cleaned.match(/^(\d{4})-(\d{2})$/);
  if (isoMatch) {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(isoMatch[2]) - 1;
    if (mIdx >= 0 && mIdx < 12) return `${monthNames[mIdx]} ${isoMatch[1]}`;
  }

  return cleaned;
}

/**
 * Extracts canonical skills mentioned anywhere in the text using boundary-safe regex.
 */
export function extractSkillsFromText(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  for (const [alias, canonical] of Object.entries(SKILL_ALIASES)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (regex.test(lower)) {
      found.add(canonical);
    }
  }

  for (const skill of KNOWN_SKILLS_TAXONOMY) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Special handling for short single-letter or symbol skills like C++, C#, R, Go
    if (skill === 'R') {
      if (/\b(R\s+programming|language:\s*R|Python,\s*R\b|RStudio)\b/i.test(text)) found.add('R');
      continue;
    }
    if (skill === 'Go') {
      if (/\b(Golang|Go\s*\(Golang\)|Go,\s*(Python|Java|Rust)|written\s+in\s+Go|using\s+Go)\b/.test(text)) found.add('Go');
      continue;
    }
    if (skill === 'Express') {
      // Avoid matching the English verb "express" (e.g., "express my interest", "express gratitude")
      if (
        /\b(Express\.js|ExpressJS)\b/i.test(text) ||
        (/\bExpress\b/.test(text) && !/\bExpress\s+(my|our|their|his|her|interest|gratitude|thanks|enthusiasm|appreciation|concerns?|views?|thoughts?|confidence)\b/i.test(text)) ||
        /\b(node\.?js|using|with|in|built\s+on|framework)\s+express\b/i.test(text)
      ) {
        found.add('Express');
      }
      continue;
    }
    const regex = new RegExp(`(^|[^a-zA-Z0-9+#])${escaped}([^a-zA-Z0-9+#]|$)`, skill.length <= 3 ? '' : 'i');
    if (regex.test(text)) {
      found.add(skill);
    }
  }

  return Array.from(found);
}

/**
 * Detects whether raw CV text came from a two-column or table-heavy layout
 * (multiple columns separated by wide spaces/tabs/pipes) and flattens safely.
 */
export function normalizeMultiColumnText(raw: string): {
  text: string;
  wasTwoColumnOrTable: boolean;
  isLinkedInExport: boolean;
} {
  const isLinkedInExport =
    /Page\s+\d+\s+of\s+\d+/i.test(raw) &&
    /(linkedin\.com\/in\/|Top Skills|Summary\s*\n|Licenses\s*&\s*Certifications)/i.test(raw);

  const lines = raw.split('\n');
  let multiColCount = 0;
  const flattened: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/Page\s+\d+\s+of\s+\d+/gi, '').trimEnd();
    // Detect tabular pipe rows or wide multi-column gaps
    if (/\t{2,}|\s{6,}[A-Za-z•\-*]/.test(line) || (line.includes('|') && line.split('|').length >= 4)) {
      multiColCount += 1;
      const parts = line
        .split(/\t{2,}|\s{6,}|\|/)
        .map((p) => p.trim())
        .filter(Boolean);
      flattened.push(...parts);
    } else {
      flattened.push(line);
    }
  }

  const wasTwoColumnOrTable = multiColCount >= 3 || raw.includes('||');
  return {
    text: flattened.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    wasTwoColumnOrTable,
    isLinkedInExport,
  };
}

const SECTION_HEADER_MAP: Array<{ regex: RegExp; section: string }> = [
  { regex: /^(professional\s+)?(summary|profile|about(\s+me)?|objective|executive\s+summary)$/i, section: 'summary' },
  { regex: /^(technical\s+)?(skills|core\s+competencies|top\s+skills|tech\s+stack|technologies|expertise|tools)$/i, section: 'skills' },
  { regex: /^(work\s+|professional\s+)?(experience|employment(\s+history)?|career\s+history)$/i, section: 'experience' },
  { regex: /^(key\s+|selected\s+|personal\s+)?projects?$/i, section: 'projects' },
  { regex: /^(education|academic\s+background|academics)$/i, section: 'education' },
  { regex: /^(certifications?|licenses?\s*(&|and)\s*certifications?|credentials|courses)$/i, section: 'certifications' },
];

function detectSectionHeader(line: string): string | null {
  const cleaned = line.replace(/^[\s#*\-=•:]+|[\s#*\-=•:]+$/g, '').trim();
  if (cleaned.length < 3 || cleaned.length > 40) return null;
  for (const entry of SECTION_HEADER_MAP) {
    if (entry.regex.test(cleaned)) return entry.section;
  }
  return null;
}

const DATE_RANGE_REGEX =
  /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December)\.?\s+\d{4}|\d{1,2}\/\d{4}|\d{4}-\d{2}|\b(?:19|20)\d{2}\b)\s*(?:–|—|-|to)\s*(Present|Current|Now|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December)\.?\s+\d{4}|\d{1,2}\/\d{4}|\d{4}-\d{2}|\b(?:19|20)\d{2}\b)/i;

/**
 * Parses an uploaded CV (sanitized text) into a fully provenance-tracked CandidateProfile.
 */
export function parseCvText(sanitizedText: string): CandidateProfile {
  const { text, wasTwoColumnOrTable, isLinkedInExport } = normalizeMultiColumnText(sanitizedText);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const facts: FactItem[] = [];

  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = text.match(/(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/);
  const linkedinMatch = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9\-_%]+/i);
  const githubMatch = text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-zA-Z0-9\-_]+/i);

  // Extract name from first clean line that isn't a section header or contact line
  let fullName = 'Candidate Name';
  let location: string | undefined;
  let headline: string | undefined;

  for (let i = 0; i < Math.min(lines.length, 5); i++) {
    const l = lines[i].replace(/^#+\s*/, '').trim();
    if (detectSectionHeader(l)) break;
    if (l.includes('@') || l.includes('linkedin.com') || l.includes('github.com')) continue;
    if (fullName === 'Candidate Name' && /^[A-Za-z][A-Za-z\s.'\-]{1,45}$/.test(l) && l.split(/\s+/).length <= 5) {
      fullName = l;
      facts.push({
        id: nextId('fact'),
        category: 'contact',
        text: fullName,
        source: 'cv-contact',
        sourceDetail: 'CV Header',
        verified: true,
      });
      continue;
    }
    if (!headline && l.length <= 75 && !/\d{3}[-.\s]\d{4}/.test(l) && !/,/.test(l)) {
      headline = l;
    } else if (!location && /,/.test(l) && l.length <= 70) {
      location = l.split('|')[0].trim();
    }
  }

  // Split into sections
  const sections: Record<string, string[]> = {
    header: [],
    summary: [],
    skills: [],
    experience: [],
    projects: [],
    education: [],
    certifications: [],
  };

  let currentSection = 'header';
  for (const line of lines) {
    const header = detectSectionHeader(line);
    if (header) {
      currentSection = header;
      continue;
    }
    sections[currentSection].push(line);
  }

  const rawSummary = sections.summary.join(' ').trim() || undefined;
  if (rawSummary) {
    facts.push({
      id: nextId('fact'),
      category: 'summary',
      text: rawSummary,
      source: 'cv-summary',
      sourceDetail: 'CV Summary',
      verified: true,
    });
  }

  // Skills extraction (explicit Skills section + full text)
  const explicitSkills = extractSkillsFromText(sections.skills.join(', '));
  const fullTextSkills = extractSkillsFromText(text);
  // Also keep non-taxonomy comma-separated items from explicit Skills section
  const customSkills = sections.skills
    .join(', ')
    .replace(/^[-•*]\s*/gm, '')
    .split(/[,;|•]/)
    .map((s) => s.replace(/^[A-Za-z\s]+:\s*/, '').trim())
    .filter((s) => s.length >= 2 && s.length <= 32 && !/\d{4}/.test(s));

  const skillSet = new Set<string>([...explicitSkills, ...fullTextSkills]);
  for (const cs of customSkills) {
    if (skillSet.size < 36 && !Array.from(skillSet).some((x) => x.toLowerCase() === cs.toLowerCase())) {
      skillSet.add(cs);
    }
  }
  const skills = Array.from(skillSet);
  for (const s of skills) {
    facts.push({
      id: nextId('fact'),
      category: 'skill',
      text: s,
      source: explicitSkills.includes(s) ? 'cv-skills' : 'cv-experience',
      sourceDetail: explicitSkills.includes(s) ? 'CV Skills section' : 'Mentioned in CV text',
      verified: true,
    });
  }

  // Experience parsing (preserve immutable employer, title, dates!)
  const experiences: ExperienceEntry[] = [];
  let activeExp: ExperienceEntry | null = null;

  for (const line of sections.experience) {
    const isBullet = /^[-•*–·]\s+/.test(line);
    const dateMatch = line.match(DATE_RANGE_REGEX);

    if (!isBullet && (dateMatch || (/\s[|—–]\s/.test(line) && line.length < 110))) {
      // Flush previous experience
      if (activeExp) experiences.push(activeExp);

      const startRaw = dateMatch ? dateMatch[1] : '';
      const endRaw = dateMatch ? dateMatch[2] : '';
      const lineWithoutDate = dateMatch ? line.replace(DATE_RANGE_REGEX, '').replace(/[()|\-,]+\s*$/g, '').trim() : line;
      const segments = lineWithoutDate.split(/\s*[|@•–—]\s*|\s+at\s+/i).map((p) => p.trim()).filter(Boolean);

      const title: string = segments[0] || 'Role';
      const employer: string = segments[1] || (activeExp ? '' : 'Organization');
      const startDate = startRaw ? normalizeDateToken(startRaw) : 'Unspecified';
      const endDate = endRaw ? normalizeDateToken(endRaw) : 'Present';

      const titleFactId = nextId('fact');
      facts.push({
        id: titleFactId,
        category: 'title',
        text: `${title} at ${employer} (${startDate} – ${endDate})`,
        source: 'cv-experience',
        sourceDetail: `CV Experience: ${employer || title}`,
        verified: true,
        employer,
        role: title,
        dateRange: `${startDate} – ${endDate}`,
      });

      activeExp = {
        id: nextId('exp'),
        employer: employer || 'Previous Employer',
        title,
        location: segments[2],
        startDate,
        endDate,
        bullets: [],
        sourceSection: 'CV Experience',
      };
      continue;
    }

    if (activeExp && line.length > 6) {
      const cleanBullet = line.replace(/^[-•*–·]\s+/, '').trim();
      // If second line right after header contains only employer/location and no action verb, enrich header
      if (activeExp.bullets.length === 0 && activeExp.employer === 'Previous Employer' && cleanBullet.length < 55 && !/[.]$/.test(cleanBullet)) {
        const subParts = cleanBullet.split(/\s*[|]\s*/);
        activeExp.employer = subParts[0].trim();
        if (subParts[1]) activeExp.location = subParts[1].trim();
        continue;
      }
      const fId = nextId('fact');
      facts.push({
        id: fId,
        category: 'experience',
        text: cleanBullet,
        source: 'cv-experience',
        sourceDetail: `CV Experience: ${activeExp.employer}`,
        verified: true,
        employer: activeExp.employer,
        role: activeExp.title,
        dateRange: `${activeExp.startDate} – ${activeExp.endDate}`,
      });
      activeExp.bullets.push({
        id: nextId('bul'),
        text: cleanBullet,
        sourceFactIds: [fId],
      });
    } else if (!activeExp && line.length > 10) {
      // Unstructured experience line fallback
      const fId = nextId('fact');
      activeExp = {
        id: nextId('exp'),
        employer: 'Experience Record',
        title: line.slice(0, 60),
        startDate: 'Unspecified',
        endDate: 'Unspecified',
        bullets: [],
        sourceSection: 'CV Experience',
      };
      facts.push({
        id: fId,
        category: 'experience',
        text: line.replace(/^[-•*]\s+/, '').trim(),
        source: 'cv-experience',
        sourceDetail: 'CV Experience',
        verified: true,
      });
      activeExp.bullets.push({
        id: nextId('bul'),
        text: line.replace(/^[-•*]\s+/, '').trim(),
        sourceFactIds: [fId],
      });
    }
  }
  if (activeExp) experiences.push(activeExp);

  // Education parsing
  const education: EducationEntry[] = [];
  for (const line of sections.education) {
    const clean = line.replace(/^[-•*]\s+/, '').trim();
    if (clean.length < 4) continue;
    const yearMatch = clean.match(/\b(19|20)\d{2}(?:\s*[-–]\s*(?:(19|20)\d{2}|Present))?\b/i);
    const year = yearMatch ? yearMatch[0] : 'Unspecified';
    const withoutYear = yearMatch ? clean.replace(yearMatch[0], '').replace(/[|,()\-]+\s*$/g, '').trim() : clean;
    const parts = withoutYear.split(/\s*[|,—–]\s*/).map((p) => p.trim()).filter(Boolean);
    const degree = parts[0] || clean;
    const institution = parts[1] || 'Institution';
    const fId = nextId('fact');
    facts.push({
      id: fId,
      category: 'education',
      text: `${degree}, ${institution} (${year})`,
      source: 'cv-education',
      sourceDetail: 'CV Education',
      verified: true,
    });
    education.push({
      id: nextId('edu'),
      degree,
      institution,
      year,
      details: parts.slice(2).join(', ') || undefined,
      sourceFactIds: [fId],
    });
  }

  // Projects parsing
  const projects: ProjectEntry[] = [];
  for (const line of sections.projects) {
    const clean = line.replace(/^[-•*]\s+/, '').trim();
    if (clean.length < 5) continue;
    const splitIdx = clean.indexOf(':') > 0 && clean.indexOf(':') < 48 ? clean.indexOf(':') : clean.indexOf(' - ');
    const name = splitIdx > 0 ? clean.slice(0, splitIdx).trim() : clean.slice(0, 42).trim();
    const desc = splitIdx > 0 ? clean.slice(splitIdx + (clean[splitIdx] === ':' ? 1 : 3)).trim() : clean;
    const tech = extractSkillsFromText(clean);
    const fId = nextId('fact');
    facts.push({
      id: fId,
      category: 'project',
      text: `${name}: ${desc}`,
      source: 'cv-projects',
      sourceDetail: 'CV Projects',
      verified: true,
    });
    projects.push({
      id: nextId('proj'),
      name,
      description: desc,
      technologies: tech,
      sourceFactIds: [fId],
    });
  }

  // Certifications parsing
  const certifications: string[] = [];
  for (const line of sections.certifications) {
    const clean = line.replace(/^[-•*]\s+/, '').trim();
    if (clean.length < 3) continue;
    certifications.push(clean);
    facts.push({
      id: nextId('fact'),
      category: 'certification',
      text: clean,
      source: 'cv-certifications',
      sourceDetail: 'CV Certifications',
      verified: true,
    });
  }

  // Estimate original page count (~50 lines or ~2,900 chars per page)
  const wordCount = text.split(/\s+/).length;
  const originalPageEstimate = Math.max(1, Math.ceil(Math.max(lines.length / 46, wordCount / 460)));

  return {
    fullName,
    email: emailMatch?.[0],
    phone: phoneMatch?.[0],
    location,
    linkedin: linkedinMatch?.[0],
    github: githubMatch?.[0],
    headline,
    rawSummary,
    skills,
    experiences,
    education,
    certifications,
    projects,
    facts,
    contradictions: [],
    originalPageEstimate,
    wasTwoColumnOrTable,
    isLinkedInExport,
    originalRawText: text,
  };
}

/**
 * Creates a clean empty CandidateProfile for Path A (Build from Scratch).
 */
export function createEmptyCandidateProfile(): CandidateProfile {
  return {
    fullName: 'Candidate',
    skills: [],
    experiences: [],
    education: [],
    certifications: [],
    projects: [],
    facts: [],
    contradictions: [],
    originalPageEstimate: 1,
    wasTwoColumnOrTable: false,
    isLinkedInExport: false,
  };
}

/**
 * Detects date or years-of-experience contradictions between an existing CV
 * and a candidate's new interview answer (Bonus Edge Case F).
 */
export function detectContradictions(
  profile: CandidateProfile,
  answerText: string
): Contradiction[] {
  const detected: Contradiction[] = [];
  const answerYears: string[] = answerText.match(/\b(19|20)\d{2}\b/g) || [];
  if (answerYears.length === 0) return detected;

  const lowerAnswer = answerText.toLowerCase();

  for (const exp of profile.experiences) {
    const empLower = exp.employer.toLowerCase();
    const roleLower = exp.title.toLowerCase();
    const mentionsExp =
      (empLower.length > 2 && lowerAnswer.includes(empLower)) ||
      (roleLower.length > 4 && lowerAnswer.includes(roleLower));

    if (!mentionsExp && profile.experiences.length > 1) continue;

    const cvStartYear = exp.startDate.match(/\b(19|20)\d{2}\b/)?.[0];
    if (cvStartYear && !answerYears.includes(cvStartYear) && /\b(started|joined|since|from|in)\s+(19|20)\d{2}\b/i.test(answerText)) {
      const claimedMatch = answerText.match(/\b(?:started|joined|since|from|in)\s+((?:19|20)\d{2})\b/i);
      if (claimedMatch && claimedMatch[1] !== cvStartYear) {
        const exists = profile.contradictions.some(
          (c) => c.cvValue === cvStartYear && c.interviewValue === claimedMatch[1]
        );
        if (!exists) {
          detected.push({
            id: nextId('ctr'),
            field: `${exp.title} (${exp.employer}) start year`,
            cvValue: exp.startDate,
            interviewValue: claimedMatch[1],
            description: `Your CV lists ${exp.startDate} for ${exp.employer}, while your interview answer mentions ${claimedMatch[1]}. Please confirm which date is correct during Profile Review.`,
            resolved: false,
          });
        }
      }
    }
  }

  return detected;
}

/**
 * Extracts explicit numeric metrics from a text snippet (e.g., "30%", "$2M", "team of 4", "150k users").
 */
export function extractMetrics(text: string): string[] {
  const regex =
    /(?:\$\s?\d+(?:[.,]\d+)?\s?[kKmMbB]?|\b\d+(?:[.,]\d+)?\s*%|\b\d+(?:[.,]\d+)?\s?x\b|\b\d+(?:,\d{3})*\+?\s*(?:users|customers|clients|engineers|people|developers|members|requests|rps|ms|seconds|hours|days|weeks|months|years|yrs|projects|services|pipelines|reduction|increase|faster|growth|revenue|tickets)\b|\bteam\s+of\s+\d+\b|\b\d+\+\s*(?:years|yrs)\b)/gi;
  const matches = text.match(regex) || [];
  return Array.from(new Set(matches.map((m) => m.trim().toLowerCase())));
}

export function normalizeNumericToken(token: string): string {
  const numMatch = token.match(/\d+(?:[.,]\d+)?/);
  return numMatch ? numMatch[0].replace(/,/g, '') : token.toLowerCase();
}
