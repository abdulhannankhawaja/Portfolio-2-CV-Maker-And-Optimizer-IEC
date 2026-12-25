import { useEffect, useState } from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import { api, type SessionSummary } from '../lib/api';

export function SavedSessionsView({
  onResume,
  onNewSession,
  onNotify,
  refreshKey,
}: {
  onResume: (id: string) => void;
  onNewSession: () => void;
  onNotify: (msg: string) => void;
  refreshKey: string;
}) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await api.listSessions();
      setSessions(res.sessions);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [refreshKey]);

  async function handleDelete(id: string) {
    await api.deleteSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
    onNotify('Session deleted permanently.');
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-indigo-700">Privacy-First Session Isolation</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Saved sessions</h1>
          <p className="mt-1 text-sm text-slate-600">
            Only sessions belonging to your current guest workspace or signed-in account appear here.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewSession}
          className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 whitespace-nowrap"
        >
          New session
        </button>
      </div>

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-200/70" />
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-900">No saved sessions yet</p>
          <p className="mt-1 text-sm text-slate-600">
            Start a Path A interview or Path B optimization to save and resume your progress anytime.
          </p>
          <button
            type="button"
            onClick={onNewSession}
            className="mt-4 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800"
          >
            Create first CV session
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Role / Candidate</th>
                <th className="px-4 py-3">Path</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">ATS</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sessions.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{s.roleTitle}</div>
                    <div className="text-xs text-slate-500">
                      {s.candidateName}
                      {s.company ? ` · ${s.company}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                    {s.path === 'scratch' ? 'Path A' : 'Path B'}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium capitalize text-slate-700 whitespace-nowrap">
                    {s.status}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-900 whitespace-nowrap">
                    {typeof s.atsAfter === 'number'
                      ? typeof s.atsBefore === 'number'
                        ? `${s.atsBefore} → ${s.atsAfter}`
                        : s.atsAfter
                      : typeof s.atsBefore === 'number'
                      ? s.atsBefore
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onResume(s.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Resume <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete session ${s.roleTitle}`}
                        onClick={() => handleDelete(s.id)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
