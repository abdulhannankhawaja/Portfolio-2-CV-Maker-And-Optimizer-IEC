/**
 * Centralized configuration and system constants for TruthCV.
 * All limits, weights, and model identifiers live here so agents,
 * guardrails, API routes, and evaluations share a single source of truth.
 */

export const APP_CONFIG = {
  appName: 'TruthCV',
  version: '2.0.0',

  // File upload & input guardrails
  maxFileSizeBytes: 5 * 1024 * 1024, // 5 MB hard cap (HTTP 413)
  allowedExtensions: ['.pdf', '.docx', '.txt', '.md'] as const,
  minJdChars: 60,
  maxJdChars: 24_000,
  minCvChars: 40,
  maxCvChars: 48_000,
  maxAnswerChars: 2_000,
  minExtractableTextChars: 30,
  minBatchVariants: 2,
  maxBatchVariants: 10,

  // Bounded orchestration loops (Mandatory Rubric M2)
  maxInterviewQuestionsPathA: 10,
  maxInterviewQuestionsPathB: 5,
  maxFollowUpsPerTopic: 1,
  maxFactCheckRetries: 3,

  // Condensation & ATS targets
  maxCvPagesTarget: 2,
  maxBulletsPerRole: 5,
  maxSummaryWords: 65,

  // Optional server-side Gemini free-tier model (never hardcoded API keys)
  geminiModelDefault: 'gemini-helium',
  geminiTimeoutMs: 12_000,

  // Rate limiting (per IP per minute on API server)
  rateLimitWindowMs: 60_000,
  rateLimitMaxRequests: 120,

  // ATS transparent scoring weights (sum = 100)
  atsWeights: {
    keywordCoverage: 45,
    mustHaveMatch: 25,
    sectionStructure: 15,
    lengthAndDensity: 10,
    dateAndFormatConsistency: 5,
  },

  // Estimated token cost model (USD per 1M tokens) for observability comparison
  costPerMillionTokens: {
    deterministicLocal: { input: 0, output: 0 },
    geminiHelium: { input: 0.1, output: 0.4 },
  },
} as const;

export const SUPPORTED_TEMPLATES = [
  {
    id: 'executive-classic',
    name: 'Executive Classic',
    description: 'Single-column serif-accented hierarchy designed for leadership and enterprise ATS parsers.',
    fontFamily: 'Times-Roman',
    atsSafe: true,
  },
  {
    id: 'modern-linear',
    name: 'Modern Linear',
    description: 'Crisp sans-serif layout with clean hairline rules and balanced whitespace.',
    fontFamily: 'Helvetica',
    atsSafe: true,
  },
  {
    id: 'technical-compact',
    name: 'Technical Compact',
    description: 'Dense single-column layout bringing skills and core stack upfront for engineering roles.',
    fontFamily: 'Helvetica',
    atsSafe: true,
  },
] as const;

export type TemplateId = (typeof SUPPORTED_TEMPLATES)[number]['id'];

export const STANDARD_CV_SECTIONS = [
  'SUMMARY',
  'SKILLS',
  'EXPERIENCE',
  'PROJECTS',
  'EDUCATION',
  'CERTIFICATIONS',
] as const;

export type CvSectionName = (typeof STANDARD_CV_SECTIONS)[number];
