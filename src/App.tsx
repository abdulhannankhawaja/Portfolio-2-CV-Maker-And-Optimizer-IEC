import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  FileText,
  FolderClock,
  Layers,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  ShieldCheck,
  Sun,
  User,
  X,
} from 'lucide-react';
import type { SessionState } from './core/schemas';
import { api, setAuthToken, type AuthUser } from './lib/api';
import { useTheme } from './lib/theme';
import { AuthModal } from './components/AuthModal';
import { BatchAtsView } from './components/BatchAtsView';
import { IntakeView } from './components/IntakeView';
import { GapAnalysisView, InterviewChatView, ProfileReviewView } from './components/WorkflowPanels';
import { ResultsStudioView } from './components/ResultsStudioView';
import { EvalsView, MonitoringView } from './components/MonitoringAndEvals';
import { ApiAndGuardrailsView, DocumentationView } from './components/DocsAndApiView';
import { SavedSessionsView } from './components/SavedSessionsView';

type NavSection = 'intake' | 'workflow' | 'sessions' | 'batch' | 'monitoring' | 'evals' | 'api' | 'docs';
type WorkflowSubStage = 'gap' | 'interview' | 'review' | 'results';

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [nav, setNav] = useState<NavSection>('intake');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSession, setActiveSession] = useState<SessionState | null>(null);
  const [workflowStage, setWorkflowStage] = useState<WorkflowSubStage>('gap');
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [syncState, setSyncState] = useState<'synced' | 'offline'>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced'
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const checkHealth = () => {
      api.health()
        .then((h) => {
          setGeminiConfigured(h.geminiConfigured);
          setSyncState(navigator.onLine ? 'synced' : 'offline');
        })
        .catch(() => {
          setGeminiConfigured(false);
          setSyncState('offline');
        });
    };

    const handleOnline = () => checkHealth();
    const handleOffline = () => setSyncState('offline');

    checkHealth();
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3600);
  }

  function handleSessionStarted(session: SessionState) {
    setActiveSession(session);
    if (session.path === 'optimize' && session.gapAnalysis) {
      setWorkflowStage('gap');
    } else if (session.status === 'interviewing') {
      setWorkflowStage('interview');
    } else {
      setWorkflowStage('review');
    }
    setNav('workflow');
    notify(
      session.path === 'optimize'
        ? `Gap analysis ready (baseline ATS: ${session.atsBefore?.score ?? '—'}/100).`
        : 'Job analyzed — ready for targeted interview.'
    );
  }

  function handleSessionUpdated(session: SessionState) {
    setActiveSession(session);
    if (session.status === 'generated') {
      setWorkflowStage('results');
    } else if (session.status === 'review') {
      setWorkflowStage('review');
    } else if (session.status === 'interviewing') {
      setWorkflowStage('interview');
    }
  }

  async function handleResumeSession(id: string) {
    try {
      const s = await api.getSession(id);
      setActiveSession(s);
      if (s.status === 'generated') setWorkflowStage('results');
      else if (s.status === 'review') setWorkflowStage('review');
      else if (s.path === 'optimize' && s.questionsAskedCount === 0 && s.gapAnalysis) setWorkflowStage('gap');
      else setWorkflowStage('interview');
      setNav('workflow');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not resume session.');
    }
  }

  function handlePromoteBatchSession(session: SessionState, reusedSession: boolean) {
    setActiveSession(session);
    setWorkflowStage('results');
    setNav('workflow');
    notify(
      reusedSession
        ? 'Opened existing verified CV session in Results Studio.'
        : 'Promoted variant to Results Studio with full fact-check & export.'
    );
  }

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setActiveSession(null);
    setNav('intake');
    notify('Signed out — switched to guest workspace.');
  }

  const navItems: Array<{ id: NavSection; label: string; icon: typeof PlusCircle; group: 'workspace' | 'proof'; disabled?: boolean }> = [
    { id: 'intake', label: 'New Session', icon: PlusCircle, group: 'workspace' },
    { id: 'workflow', label: 'Active Workflow', icon: FileText, group: 'workspace', disabled: !activeSession },
    { id: 'sessions', label: 'Saved Sessions', icon: FolderClock, group: 'workspace' },
    { id: 'batch', label: 'Batch ATS Scanner', icon: Layers, group: 'workspace' },
    { id: 'monitoring', label: 'Monitoring', icon: Activity, group: 'proof' },
    { id: 'evals', label: 'Evaluations', icon: BarChart3, group: 'proof' },
    { id: 'api', label: 'API & Guardrails', icon: ShieldCheck, group: 'proof' },
    { id: 'docs', label: 'Documentation', icon: BookOpen, group: 'proof' },
  ];

  const breadcrumbMap: Record<NavSection, string> = {
    intake: 'Workspace / New Session',
    workflow: `Workspace / ${workflowStage === 'gap' ? 'Gap Analysis' : workflowStage === 'interview' ? 'Interview Chat' : workflowStage === 'review' ? 'Profile Review' : 'Results Studio'}`,
    sessions: 'Workspace / Saved Sessions',
    batch: 'Workspace / Batch ATS Scanner',
    monitoring: 'Proof & Ops / Monitoring',
    evals: 'Proof & Ops / Golden Evaluations',
    api: 'Proof & Ops / API & Guardrail Lab',
    docs: 'Proof & Ops / Documentation',
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 transition-colors duration-150 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex h-16 items-center border-b border-slate-200 px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setNav('intake')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-slate-100"
          >
            TruthCV
          </button>
        </div>
        <nav className="flex-1 space-y-6 p-3" aria-label="Primary navigation">
          <div>
            <div className="px-3 pb-2 text-[11px] font-semibold text-slate-400 dark:text-slate-500">Workspace</div>
            <div className="space-y-0.5">
              {navItems
                .filter((i) => i.group === 'workspace')
                .map((item) => {
                  const Icon = item.icon;
                  const active = nav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={item.disabled}
                      onClick={() => setNav(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                        active
                          ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div>
            <div className="px-3 pb-2 text-[11px] font-semibold text-slate-400 dark:text-slate-500">Proof &amp; Operations</div>
            <div className="space-y-0.5">
              {navItems
                .filter((i) => i.group === 'proof')
                .map((item) => {
                  const Icon = item.icon;
                  const active = nav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setNav(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          Offline-first multi-agent core · 0% fabrication target
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40 dark:bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col bg-white p-4 shadow-xl dark:border-r dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <span className="text-lg font-bold text-slate-900 dark:text-slate-100">TruthCV</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onClick={() => {
                      setNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap disabled:opacity-40 ${
                      nav === item.id
                        ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-medium text-slate-600 dark:text-slate-300">
              {breadcrumbMap[nav]}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div
              role="status"
              aria-live="polite"
              aria-label={
                syncState === 'synced'
                  ? 'Active offline synchronization'
                  : 'Offline local mode active'
              }
              title={
                syncState === 'synced'
                  ? 'Active offline-first synchronization — local store ready'
                  : 'Network unavailable — saving changes locally offline'
              }
              className="inline-flex items-center gap-2 pr-1 text-xs font-medium text-slate-600 select-none dark:text-slate-300"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  syncState === 'synced'
                    ? 'sync-status-dot bg-emerald-500 dark:bg-emerald-400'
                    : 'sync-status-dot-amber bg-amber-500 dark:bg-amber-400'
                }`}
              />
              <span className="hidden whitespace-nowrap sm:inline">
                {syncState === 'synced' ? 'Offline sync' : 'Offline local'}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            {user ? (
              <>
                <span className="hidden text-xs font-medium text-slate-700 dark:text-slate-200 sm:inline">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <User className="h-3.5 w-3.5" /> Sign in
              </button>
            )}
          </div>
        </header>

        {/* Active Workflow Step Sub-Nav */}
        {nav === 'workflow' && activeSession && (
          <div className="no-print border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900 lg:px-8">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {activeSession.path === 'optimize' && activeSession.gapAnalysis && (
                <button
                  type="button"
                  onClick={() => setWorkflowStage('gap')}
                  className={`rounded-md px-3 py-1 font-medium whitespace-nowrap ${
                    workflowStage === 'gap'
                      ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  1. Gap Analysis
                </button>
              )}
              <button
                type="button"
                onClick={() => setWorkflowStage('interview')}
                className={`rounded-md px-3 py-1 font-medium whitespace-nowrap ${
                  workflowStage === 'interview'
                    ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {activeSession.path === 'optimize' ? '2.' : '1.'} Interview Chat
              </button>
              <button
                type="button"
                onClick={() => setWorkflowStage('review')}
                className={`rounded-md px-3 py-1 font-medium whitespace-nowrap ${
                  workflowStage === 'review'
                    ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {activeSession.path === 'optimize' ? '3.' : '2.'} Profile Review
              </button>
              <button
                type="button"
                disabled={!activeSession.cvDraft}
                onClick={() => setWorkflowStage('results')}
                className={`rounded-md px-3 py-1 font-medium whitespace-nowrap disabled:opacity-40 ${
                  workflowStage === 'results'
                    ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {activeSession.path === 'optimize' ? '4.' : '3.'} Results &amp; Export
              </button>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 md:p-8">
          {nav === 'intake' && (
            <IntakeView geminiConfigured={geminiConfigured} onSessionStarted={handleSessionStarted} />
          )}

          {nav === 'workflow' && activeSession && workflowStage === 'gap' && activeSession.gapAnalysis && (
            <GapAnalysisView
              session={activeSession}
              onStartInterview={() => setWorkflowStage('interview')}
              onSkipToReview={async () => {
                const updated = await api.skipToReview(activeSession.id);
                handleSessionUpdated(updated);
              }}
            />
          )}

          {nav === 'workflow' && activeSession && workflowStage === 'interview' && (
            <InterviewChatView session={activeSession} onSessionUpdated={handleSessionUpdated} />
          )}

          {nav === 'workflow' && activeSession && workflowStage === 'review' && (
            <ProfileReviewView session={activeSession} onSessionUpdated={handleSessionUpdated} />
          )}

          {nav === 'workflow' && activeSession && workflowStage === 'results' && activeSession.cvDraft && (
            <ResultsStudioView
              session={activeSession}
              onSessionUpdated={handleSessionUpdated}
              onSessionDeleted={() => {
                setActiveSession(null);
                setNav('intake');
              }}
              onOpenBatchScanner={() => setNav('batch')}
              onNotify={notify}
            />
          )}

          {nav === 'sessions' && (
            <SavedSessionsView
              refreshKey={`${user?.id || 'guest'}-${activeSession?.updatedAt || ''}`}
              onResume={handleResumeSession}
              onNewSession={() => setNav('intake')}
              onNotify={notify}
            />
          )}

          {nav === 'batch' && (
            <BatchAtsView
              activeSession={activeSession}
              refreshKey={`${user?.id || 'guest'}-${activeSession?.updatedAt || ''}`}
              onPromoteToResults={handlePromoteBatchSession}
              onNotify={notify}
            />
          )}

          {nav === 'monitoring' && <MonitoringView />}
          {nav === 'evals' && <EvalsView />}
          {nav === 'api' && <ApiAndGuardrailsView />}
          {nav === 'docs' && <DocumentationView onNotify={notify} />}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-5 right-5 z-50 rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {toast}
        </div>
      )}

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          notify(`Signed in as ${u.name}`);
        }}
      />
    </div>
  );
}
