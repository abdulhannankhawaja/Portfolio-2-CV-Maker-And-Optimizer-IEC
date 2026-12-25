/**
 * Persistent JSON-File Session, User, and Observability Telemetry Store.
 * Zero external database setup required for offline-first execution while
 * surviving server restarts, supporting per-user session isolation, hard DELETE
 * (GDPR/privacy cleanup), and PII-masked trace aggregation (Rubric L).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { AgentTraceStep, BatchScanRecord, SessionState } from '../core/schemas';
import { maskForLog } from '../core/guardrails';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: string;
}

export interface MaskedTraceRecord {
  id: string;
  sessionId: string;
  path: 'scratch' | 'optimize';
  agent: AgentTraceStep['agent'];
  action: string;
  decisionMasked: string;
  status: AgentTraceStep['status'];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  engine: AgentTraceStep['engine'];
  timestamp: string;
}

interface DatabaseShape {
  users: Record<string, StoredUser>;
  sessions: Record<string, SessionState>;
  batchScans: Record<string, BatchScanRecord>;
  traces: MaskedTraceRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'truthcv-store.json');

let db: DatabaseShape = { users: {}, sessions: {}, batchScans: {}, traces: [] };

function loadDb() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DatabaseShape>;
      db = {
        users: parsed.users || {},
        sessions: parsed.sessions || {},
        batchScans: parsed.batchScans || {},
        traces: parsed.traces || [],
      };
    }
  } catch {
    db = { users: {}, sessions: {}, batchScans: {}, traces: [] };
  }
}

function persistDb() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only environments; keep in-memory state working
  }
}

loadDb();

// Users
export function findUserByEmail(email: string): StoredUser | undefined {
  const lower = email.toLowerCase().trim();
  return Object.values(db.users).find((u) => u.email.toLowerCase() === lower);
}

export function saveUser(user: StoredUser): void {
  db.users[user.id] = user;
  persistDb();
}

// Sessions
export function saveSession(session: SessionState): void {
  db.sessions[session.id] = session;

  // Record PII-masked observability traces for any new steps
  const existingIds = new Set(db.traces.map((t) => `${t.sessionId}:${t.id}`));
  for (const step of session.trace) {
    const key = `${session.id}:${step.id}`;
    if (!existingIds.has(key)) {
      db.traces.push({
        id: step.id,
        sessionId: session.id,
        path: session.path,
        agent: step.agent,
        action: step.action,
        decisionMasked: maskForLog(step.decision),
        status: step.status,
        latencyMs: step.latencyMs,
        inputTokens: step.inputTokens,
        outputTokens: step.outputTokens,
        costUsd: step.costUsd,
        engine: step.engine,
        timestamp: step.timestamp,
      });
    }
  }
  // Cap trace log size cleanly to 2,000 most recent records
  if (db.traces.length > 2000) {
    db.traces = db.traces.slice(-2000);
  }
  persistDb();
}

export function getSessionById(id: string): SessionState | undefined {
  return db.sessions[id];
}

export function listSessionsForOwner(ownerId: string): SessionState[] {
  return Object.values(db.sessions)
    .filter((s) => s.ownerId === ownerId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteSessionById(id: string): boolean {
  if (!db.sessions[id]) return false;
  delete db.sessions[id];
  db.traces = db.traces.filter((t) => t.sessionId !== id);
  persistDb();
  return true;
}

// Batch ATS Scans (Owner-isolated history)
export function saveBatchScan(record: BatchScanRecord): void {
  db.batchScans[record.id] = record;

  // Keep storage bounded to 100 most recent batch scans across all owners
  const all = Object.values(db.batchScans).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (all.length > 100) {
    for (const old of all.slice(100)) {
      delete db.batchScans[old.id];
    }
  }
  persistDb();
}

export function getBatchScanById(id: string): BatchScanRecord | undefined {
  return db.batchScans[id];
}

export function listBatchScansForOwner(ownerId: string): BatchScanRecord[] {
  return Object.values(db.batchScans)
    .filter((b) => b.ownerId === ownerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteBatchScanById(id: string): boolean {
  if (!db.batchScans[id]) return false;
  delete db.batchScans[id];
  persistDb();
  return true;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx] * 100) / 100;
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
  recentTraces: MaskedTraceRecord[];
}

export function getMonitoringSummary(): MonitoringSummary {
  const sessions = Object.values(db.sessions);
  const traces = db.traces;

  const totalSessions = sessions.length;
  const pathASessions = sessions.filter((s) => s.path === 'scratch').length;
  const pathBSessions = sessions.filter((s) => s.path === 'optimize').length;

  const allLatencies = traces.map((t) => t.latencyMs);
  const totalInputTokens = traces.reduce((s, t) => s + t.inputTokens, 0);
  const totalOutputTokens = traces.reduce((s, t) => s + t.outputTokens, 0);
  const totalCostUsd = Math.round(traces.reduce((s, t) => s + t.costUsd, 0) * 1_000_000) / 1_000_000;
  const errors = traces.filter((t) => t.status === 'error' || t.status === 'rejected').length;

  const agentBuckets = new Map<string, MaskedTraceRecord[]>();
  for (const t of traces) {
    const arr = agentBuckets.get(t.agent) || [];
    arr.push(t);
    agentBuckets.set(t.agent, arr);
  }

  const byAgent = Array.from(agentBuckets.entries()).map(([agent, rows]) => {
    const lats = rows.map((r) => r.latencyMs);
    const tokSum = rows.reduce((s, r) => s + r.inputTokens + r.outputTokens, 0);
    const errCount = rows.filter((r) => r.status === 'error' || r.status === 'rejected').length;
    return {
      agent,
      calls: rows.length,
      p50Ms: percentile(lats, 50),
      p95Ms: percentile(lats, 95),
      avgTokens: Math.round(tokSum / Math.max(1, rows.length)),
      costUsd: Math.round(rows.reduce((s, r) => s + r.costUsd, 0) * 1_000_000) / 1_000_000,
      errorRatePercent: Math.round((errCount / Math.max(1, rows.length)) * 1000) / 10,
    };
  });

  return {
    totalSessions,
    pathASessions,
    pathBSessions,
    totalTraceSteps: traces.length,
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd,
    avgCostPerCv: totalSessions > 0 ? Math.round((totalCostUsd / totalSessions) * 1_000_000) / 1_000_000 : 0,
    errorRatePercent: traces.length > 0 ? Math.round((errors / traces.length) * 1000) / 10 : 0,
    overallP50Ms: percentile(allLatencies, 50),
    overallP95Ms: percentile(allLatencies, 95),
    byAgent,
    recentTraces: [...traces].slice(-60).reverse(),
  };
}
