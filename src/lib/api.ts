/**
 * Typed frontend API client for TruthCV.
 * Stores optional Bearer JWT strictly in JS memory (never localStorage/sessionStorage).
 */
import type {
  BatchScanRecord,
  BatchVariantInput,
  CandidateProfile,
  EngineMode,
  SessionState,
  WorkflowPath,
} from '../core/schemas';
import type { TemplateId } from '../core/config';
import type { EvaluationSuiteResult } from '../core/evaluator';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

export interface SessionSummary {
  id: string;
  path: WorkflowPath;
  status: string;
  roleTitle: string;
  company?: string;
  candidateName: string;
  atsBefore?: number;
  atsAfter?: number;
  templateId: TemplateId;
  updatedAt: string;
}

export interface BatchScanSummary {
  id: string;
  title: string;
  roleTitle: string;
  company?: string;
  variantCount: number;
  topVariantLabel: string;
  topScore: number;
  averageScore: number;
  scoreSpread: number;
  totalLatencyMs: number;
  createdAt: string;
}

export interface MonitoringSummary {
  totalSessions: number;
  pathASessions: number;
  pathBSessions: number;
  totalTraceSteps: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  avgCostPerCv: number;
  errorRatePercent: number;
  overallP50Ms: number;
  overallP95Ms: number;
  byAgent: Array<{
    agent: string;
    calls: number;
    p50Ms: number;
    p95Ms: number;
    avgTokens: number;
    costUsd: number;
    errorRatePercent: number;
  }>;
  recentTraces: Array<{
    id: string;
    sessionId: string;
    path: string;
    agent: string;
    action: string;
    decisionMasked: string;
    status: string;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    engine: string;
    timestamp: string;
  }>;
}

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const res = await fetch(path, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || 'ERROR', data.message || `Request failed (${res.status}).`);
  }
  return data as T;
}

export const api = {
  health: () =>
    apiFetch<{ status: string; version: string; offlineFirst: boolean; geminiConfigured: boolean; defaultModel: string }>('/api/health'),

  signup: (payload: { name: string; email: string; password: string }) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSessions: () => apiFetch<{ sessions: SessionSummary[] }>('/api/sessions'),

  startSession: (payload: {
    path: WorkflowPath;
    jobDescription: string;
    cvText?: string;
    cvFileName?: string;
    cvSizeBytes?: number;
    templateId?: TemplateId;
    engineMode?: EngineMode;
    includeCoverLetter?: boolean;
  }) =>
    apiFetch<SessionState>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSession: (id: string) => apiFetch<SessionState>(`/api/sessions/${encodeURIComponent(id)}`),

  deleteSession: (id: string) =>
    apiFetch<void>(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  submitAnswer: (id: string, answer: string, forceDontHave = false) =>
    apiFetch<SessionState>(`/api/sessions/${encodeURIComponent(id)}/answer`, {
      method: 'POST',
      body: JSON.stringify({ answer, forceDontHave }),
    }),

  skipToReview: (id: string) =>
    apiFetch<SessionState>(`/api/sessions/${encodeURIComponent(id)}/review`, { method: 'POST' }),

  saveProfile: (id: string, profile: CandidateProfile) =>
    apiFetch<SessionState>(`/api/sessions/${encodeURIComponent(id)}/profile`, {
      method: 'PUT',
      body: JSON.stringify(profile),
    }),

  generateCv: (
    id: string,
    options?: {
      templateId?: TemplateId;
      includeCoverLetter?: boolean;
      engineMode?: EngineMode;
      plantedFabrication?: string;
      requireReviewReady?: boolean;
    }
  ) =>
    apiFetch<SessionState & { geminiNotice?: string }>(`/api/sessions/${encodeURIComponent(id)}/generate`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  parseFile: (fileName: string, fileBase64: string) =>
    apiFetch<{ text: string; fileType: string; pageCount: number; sizeBytes: number }>('/api/parse-file', {
      method: 'POST',
      body: JSON.stringify({ fileName, fileBase64 }),
    }),

  fetchJdUrl: (url: string) =>
    apiFetch<{ text: string }>('/api/fetch-jd-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  listBatchScans: () => apiFetch<{ scans: BatchScanSummary[] }>('/api/batch-scans'),

  runBatchScan: (payload: {
    title?: string;
    jobDescription: string;
    variants: BatchVariantInput[];
  }) =>
    apiFetch<BatchScanRecord>('/api/batch-scans', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBatchScan: (id: string) =>
    apiFetch<BatchScanRecord>(`/api/batch-scans/${encodeURIComponent(id)}`),

  deleteBatchScan: (id: string) =>
    apiFetch<void>(`/api/batch-scans/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  promoteBatchVariant: (id: string, variantId?: string) =>
    apiFetch<{ session: SessionState; reusedSession: boolean }>(
      `/api/batch-scans/${encodeURIComponent(id)}/promote`,
      {
        method: 'POST',
        body: JSON.stringify(variantId ? { variantId } : {}),
      }
    ),

  monitoring: () => apiFetch<MonitoringSummary>('/api/monitoring'),
  latestEvals: () => apiFetch<EvaluationSuiteResult>('/api/evals/latest'),
  runEvals: () => apiFetch<EvaluationSuiteResult>('/api/evals/run', { method: 'POST' }),
  openApi: () => apiFetch<Record<string, unknown>>('/api/openapi.json'),
  getDoc: (slug: string) => apiFetch<{ slug: string; filename: string; content: string }>(`/api/docs/${encodeURIComponent(slug)}`),

  async downloadExport(sessionId: string, format: 'pdf' | 'docx' | 'cover-letter-pdf', suggestedName: string) {
    const headers: Record<string, string> = {};
    if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/export/${format}`, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new ApiError(res.status, err.error || 'EXPORT_ERROR', err.message || 'Export failed.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  },

  rawTestRequest: async (method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;
    const t0 = performance.now();
    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const latencyMs = Math.round(performance.now() - t0);
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Keep raw text
    }
    return { status: res.status, latencyMs, body: parsed };
  },
};
