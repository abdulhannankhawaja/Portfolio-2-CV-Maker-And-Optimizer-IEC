/**
 * Strict structured output schemas (TypeScript equivalent of Pydantic models).
 * Every agent input/output and API payload is validated against these schemas
 * to enforce zero free-text handoffs between agents.
 */
import { z } from 'zod';

export const WorkflowPathSchema = z.enum(['scratch', 'optimize']);
export type WorkflowPath = z.infer<typeof WorkflowPathSchema>;

export const EngineModeSchema = z.enum(['offline-local', 'hybrid-gemini']);
export type EngineMode = z.infer<typeof EngineModeSchema>;

export const TemplateIdSchema = z.enum([
  'executive-classic',
  'modern-linear',
  'technical-compact',
]);
export type CvTemplateId = z.infer<typeof TemplateIdSchema>;

export const FactSourceTypeSchema = z.enum([
  'cv-contact',
  'cv-summary',
  'cv-skills',
  'cv-experience',
  'cv-projects',
  'cv-education',
  'cv-certifications',
  'interview-answer',
  'user-edit',
  'transferable',
]);
export type FactSourceType = z.infer<typeof FactSourceTypeSchema>;

export const FactItemSchema = z.object({
  id: z.string(),
  category: z.enum([
    'contact',
    'title',
    'skill',
    'experience',
    'project',
    'education',
    'certification',
    'metric',
    'summary',
  ]),
  text: z.string().min(1),
  source: FactSourceTypeSchema,
  sourceDetail: z.string(),
  verified: z.boolean().default(true),
  employer: z.string().optional(),
  role: z.string().optional(),
  dateRange: z.string().optional(),
});
export type FactItem = z.infer<typeof FactItemSchema>;

export const ExperienceEntrySchema = z.object({
  id: z.string(),
  employer: z.string(),
  title: z.string(),
  location: z.string().optional(),
  startDate: z.string(),
  endDate: z.string(),
  bullets: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      sourceFactIds: z.array(z.string()),
    })
  ),
  sourceSection: z.string(),
});
export type ExperienceEntry = z.infer<typeof ExperienceEntrySchema>;

export const EducationEntrySchema = z.object({
  id: z.string(),
  institution: z.string(),
  degree: z.string(),
  year: z.string(),
  details: z.string().optional(),
  sourceFactIds: z.array(z.string()),
});
export type EducationEntry = z.infer<typeof EducationEntrySchema>;

export const ProjectEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  technologies: z.array(z.string()),
  sourceFactIds: z.array(z.string()),
});
export type ProjectEntry = z.infer<typeof ProjectEntrySchema>;

export const ContradictionSchema = z.object({
  id: z.string(),
  field: z.string(),
  cvValue: z.string(),
  interviewValue: z.string(),
  description: z.string(),
  resolved: z.boolean().default(false),
  chosenValue: z.string().optional(),
});
export type Contradiction = z.infer<typeof ContradictionSchema>;

export const CandidateProfileSchema = z.object({
  fullName: z.string(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
  linkedin: z.string().optional(),
  github: z.string().optional(),
  headline: z.string().optional(),
  rawSummary: z.string().optional(),
  skills: z.array(z.string()),
  experiences: z.array(ExperienceEntrySchema),
  education: z.array(EducationEntrySchema),
  certifications: z.array(z.string()),
  projects: z.array(ProjectEntrySchema),
  facts: z.array(FactItemSchema),
  contradictions: z.array(ContradictionSchema).default([]),
  originalPageEstimate: z.number().default(1),
  wasTwoColumnOrTable: z.boolean().default(false),
  isLinkedInExport: z.boolean().default(false),
  originalRawText: z.string().optional(),
});
export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

export const FilteredNoiseCategorySchema = z.enum([
  'title-word',
  'filler-adjective',
  'vague-soft-skill',
  'stop-word',
  'company-context',
  'duplicate-subtoken',
]);
export type FilteredNoiseCategory = z.infer<typeof FilteredNoiseCategorySchema>;

export const FilteredNoiseKeywordSchema = z.object({
  term: z.string(),
  category: FilteredNoiseCategorySchema,
  reason: z.string().optional(),
});
export type FilteredNoiseKeyword = z.infer<typeof FilteredNoiseKeywordSchema>;

export const JobProfileSchema = z.object({
  title: z.string(),
  company: z.string().optional(),
  seniority: z.enum(['intern', 'junior', 'mid', 'senior', 'lead', 'executive', 'unspecified']),
  domain: z.string(),
  minYearsExperience: z.number().optional(),
  mustHaveSkills: z.array(z.string()),
  niceToHaveSkills: z.array(z.string()),
  responsibilities: z.array(z.string()),
  atsKeywords: z.array(z.string()),
  filteredNoiseKeywords: z.array(FilteredNoiseKeywordSchema).default([]),
  educationRequirement: z.string().optional(),
  vagueRequirements: z.boolean().default(false),
  truncatedFromChars: z.number().optional(),
  sanitizedText: z.string(),
  injectionWarnings: z.array(z.string()).default([]),
});
export type JobProfile = z.infer<typeof JobProfileSchema>;

export const GapItemSchema = z.object({
  skill: z.string(),
  priority: z.enum(['must-have', 'nice-to-have']),
  status: z.enum(['matched', 'transferable', 'missing']),
  evidence: z.string().optional(),
  transferableFrom: z.string().optional(),
  plausibleToAsk: z.boolean().default(false),
  reason: z.string(),
});
export type GapItem = z.infer<typeof GapItemSchema>;

export const GapAnalysisSchema = z.object({
  matched: z.array(GapItemSchema),
  transferable: z.array(GapItemSchema),
  missing: z.array(GapItemSchema),
  plausibleQuestionsCount: z.number(),
  fitLevel: z.enum(['strong', 'moderate', 'partial', 'weak']),
  honestAssessment: z.string(),
});
export type GapAnalysis = z.infer<typeof GapAnalysisSchema>;

export const InterviewQuestionSchema = z.object({
  id: z.string(),
  topic: z.string(),
  skillTarget: z.string().optional(),
  prompt: z.string(),
  rationale: z.string(),
  isFollowUp: z.boolean().default(false),
  priority: z.number(),
  category: z.enum(['contact', 'experience', 'skills', 'metrics', 'projects', 'education', 'certifications', 'gap']),
  asked: z.boolean().default(false),
  skipped: z.boolean().default(false),
});
export type InterviewQuestion = z.infer<typeof InterviewQuestionSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['interviewer', 'candidate', 'system']),
  content: z.string(),
  timestamp: z.string(),
  questionId: z.string().optional(),
  topic: z.string().optional(),
  guardrailFlag: z.string().optional(),
  factsCaptured: z.array(z.string()).optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ClaimCheckVerdictSchema = z.object({
  id: z.string(),
  section: z.string(),
  claimText: z.string(),
  verdict: z.enum(['verified', 'rephrased', 'rejected', 'removed']),
  matchedFactIds: z.array(z.string()),
  matchedSourceSnippet: z.string().optional(),
  reason: z.string(),
  retryAttempt: z.number(),
});
export type ClaimCheckVerdict = z.infer<typeof ClaimCheckVerdictSchema>;

export const FactCheckReportSchema = z.object({
  totalClaims: z.number(),
  verifiedCount: z.number(),
  rejectedCount: z.number(),
  removedCount: z.number(),
  rewriteAttemptsUsed: z.number(),
  maxRetriesAllowed: z.number(),
  fabricationRate: z.number(),
  factPreservationScore: z.number(),
  passed: z.boolean(),
  verdicts: z.array(ClaimCheckVerdictSchema),
});
export type FactCheckReport = z.infer<typeof FactCheckReportSchema>;

export const ChangeLogEntrySchema = z.object({
  id: z.string(),
  section: z.string(),
  action: z.enum(['reordered', 'reworded', 'emphasized', 'condensed', 'added-from-interview', 'removed-unsupported', 'normalized-dates', 'scrubbed-protected']),
  before: z.string().optional(),
  after: z.string(),
  reason: z.string(),
});
export type ChangeLogEntry = z.infer<typeof ChangeLogEntrySchema>;

export const ATSReportSchema = z.object({
  score: z.number().min(0).max(100),
  beforeScore: z.number().min(0).max(100).optional(),
  breakdown: z.object({
    keywordCoverage: z.number(),
    mustHaveMatch: z.number(),
    sectionStructure: z.number(),
    lengthAndDensity: z.number(),
    dateAndFormatConsistency: z.number(),
  }),
  matchedKeywords: z.array(z.string()),
  missingKeywords: z.array(z.string()),
  transferableKeywords: z.array(z.string()),
  estimatedPages: z.number(),
  warnings: z.array(z.string()),
  fitLevel: z.enum(['strong', 'moderate', 'partial', 'weak']),
  honestFitNote: z.string(),
});
export type ATSReport = z.infer<typeof ATSReportSchema>;

export const CVDraftSchema = z.object({
  templateId: TemplateIdSchema,
  fullName: z.string(),
  contactLine: z.string(),
  headline: z.string(),
  summary: z.string(),
  sectionOrder: z.array(z.string()),
  skills: z.array(z.string()),
  experiences: z.array(ExperienceEntrySchema),
  projects: z.array(ProjectEntrySchema),
  education: z.array(EducationEntrySchema),
  certifications: z.array(z.string()),
  plainText: z.string(),
  estimatedPages: z.number(),
  changeLog: z.array(ChangeLogEntrySchema),
});
export type CVDraft = z.infer<typeof CVDraftSchema>;

export const CoverLetterDraftSchema = z.object({
  subject: z.string(),
  greeting: z.string(),
  paragraphs: z.array(z.string()),
  signOff: z.string(),
  plainText: z.string(),
  factCheckPassed: z.boolean(),
  verdicts: z.array(ClaimCheckVerdictSchema),
});
export type CoverLetterDraft = z.infer<typeof CoverLetterDraftSchema>;

export const AgentTraceStepSchema = z.object({
  id: z.string(),
  agent: z.enum([
    'Guardrails',
    'DocumentParser',
    'JobAnalyzer',
    'FactGatherer',
    'GapAnalyst',
    'CVWriter',
    'FactChecker',
    'ATSScorer',
    'CoverLetterAgent',
    'Renderer',
  ]),
  action: z.string(),
  decision: z.string(),
  status: z.enum(['ok', 'warning', 'rejected', 'error']),
  latencyMs: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number(),
  engine: z.enum(['deterministic-local', 'gemini-helium']),
  timestamp: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type AgentTraceStep = z.infer<typeof AgentTraceStepSchema>;

export const SessionStatusSchema = z.enum([
  'interviewing',
  'review',
  'generated',
  'error',
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const ApplicationStageSchema = z.enum([
  'draft',
  'applied',
  'interviewing',
  'offer',
  'archived',
]);
export type ApplicationStage = z.infer<typeof ApplicationStageSchema>;

export const SessionStateSchema = z.object({
  id: z.string(),
  ownerId: z.string().default('anonymous'),
  path: WorkflowPathSchema,
  status: SessionStatusSchema,
  engineMode: EngineModeSchema.default('offline-local'),
  templateId: TemplateIdSchema.default('modern-linear'),
  includeCoverLetter: z.boolean().default(true),
  applicationStage: ApplicationStageSchema.optional(),
  applicationNote: z.string().max(400).optional(),
  appliedDate: z.string().max(40).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  jobDescriptionRaw: z.string(),
  originalCvText: z.string().optional(),
  originalCvFileName: z.string().optional(),
  jobProfile: JobProfileSchema,
  candidateProfile: CandidateProfileSchema,
  gapAnalysis: GapAnalysisSchema.optional(),
  interviewPlan: z.array(InterviewQuestionSchema),
  questionsAskedCount: z.number().default(0),
  maxQuestions: z.number(),
  messages: z.array(ChatMessageSchema),
  atsBefore: ATSReportSchema.optional(),
  cvDraft: CVDraftSchema.optional(),
  factCheckReport: FactCheckReportSchema.optional(),
  atsAfter: ATSReportSchema.optional(),
  coverLetter: CoverLetterDraftSchema.optional(),
  guardrailEvents: z.array(
    z.object({
      id: z.string(),
      layer: z.enum(['input', 'upload', 'chat', 'output']),
      severity: z.enum(['info', 'warning', 'blocked']),
      code: z.string(),
      message: z.string(),
      timestamp: z.string(),
    })
  ).default([]),
  trace: z.array(AgentTraceStepSchema).default([]),
});
export type SessionState = z.infer<typeof SessionStateSchema>;

// ---- Batch ATS Scanning Schemas ----
export const BatchVariantSourceTypeSchema = z.enum([
  'saved-session',
  'pasted',
  'uploaded',
  'sample',
]);
export type BatchVariantSourceType = z.infer<typeof BatchVariantSourceTypeSchema>;

export const BatchVariantInputSchema = z.object({
  id: z.string().min(1).max(80).optional(),
  label: z.string().min(1).max(100),
  sourceType: BatchVariantSourceTypeSchema,
  sessionId: z.string().optional(),
  cvText: z.string().optional(),
  fileName: z.string().max(200).optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type BatchVariantInput = z.infer<typeof BatchVariantInputSchema>;

export const BatchScanRequestSchema = z.object({
  title: z.string().max(120).optional(),
  jobDescription: z.string(),
  variants: z.array(BatchVariantInputSchema).min(2).max(10),
});
export type BatchScanRequest = z.infer<typeof BatchScanRequestSchema>;

export const BatchVariantResultSchema = z.object({
  id: z.string(),
  label: z.string(),
  sourceType: BatchVariantSourceTypeSchema,
  sessionId: z.string().optional(),
  fileName: z.string().optional(),
  rank: z.number().int().positive(),
  deltaFromTop: z.number(),
  wordCount: z.number().int().nonnegative(),
  wasTwoColumnOrTable: z.boolean(),
  hasMixedDates: z.boolean(),
  injectionWarnings: z.array(z.string()),
  sanitizedCvText: z.string().optional(),
  report: ATSReportSchema,
});
export type BatchVariantResult = z.infer<typeof BatchVariantResultSchema>;

export const KeywordMatrixCellSchema = z.enum(['matched', 'transferable', 'missing']);
export type KeywordMatrixCell = z.infer<typeof KeywordMatrixCellSchema>;

export const KeywordMatrixRowSchema = z.object({
  keyword: z.string(),
  priority: z.enum(['must-have', 'nice-to-have']),
  statuses: z.record(z.string(), KeywordMatrixCellSchema),
});
export type KeywordMatrixRow = z.infer<typeof KeywordMatrixRowSchema>;

export const BatchScanRecordSchema = z.object({
  id: z.string(),
  ownerId: z.string().default('anonymous'),
  title: z.string(),
  createdAt: z.string(),
  roleTitle: z.string(),
  company: z.string().optional(),
  seniority: JobProfileSchema.shape.seniority,
  jobDescriptionRaw: z.string(),
  jobInjectionWarnings: z.array(z.string()).default([]),
  mustHaveCount: z.number().int().nonnegative(),
  niceToHaveCount: z.number().int().nonnegative(),
  variantCount: z.number().int().positive(),
  topVariantLabel: z.string(),
  topScore: z.number(),
  averageScore: z.number(),
  scoreSpread: z.number(),
  totalLatencyMs: z.number(),
  costUsd: z.number().default(0),
  variants: z.array(BatchVariantResultSchema),
  keywordMatrix: z.array(KeywordMatrixRowSchema),
  filteredNoiseKeywords: z.array(FilteredNoiseKeywordSchema).default([]),
});
export type BatchScanRecord = z.infer<typeof BatchScanRecordSchema>;

