/**
 * OpenAPI 3.1 specification for TruthCV REST API (Rubric M12).
 * Served at GET /api/openapi.json and rendered interactively in the API Docs workspace.
 */

export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'TruthCV Multi-Agent CV Builder & Optimizer API',
    version: '2.0.0',
    description:
      'Session-based REST API backing TruthCV. Enforces strict schema validation, input/upload/chat/output guardrails, conditional Path A/B routing, HITL interview pause/resume, independent fact-checking, PDF/DOCX rendering, and PII-masked observability.',
  },
  servers: [{ url: '/api', description: 'Current host API base' }],
  paths: {
    '/health': {
      get: {
        summary: 'Service health & engine capability check',
        responses: {
          '200': { description: 'Service healthy; reports whether optional Gemini key is configured.' },
        },
      },
    },
    '/auth/signup': {
      post: {
        summary: 'Create user account (Bonus B1)',
        description: 'Hashes password using Node crypto.scrypt with unique random salt and returns a signed JWT.',
        responses: {
          '201': { description: 'Account created and JWT returned.' },
          '409': { description: 'Email already registered.' },
          '422': { description: 'Invalid email or short password (< 8 chars).' },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Authenticate and receive Bearer JWT (Bonus B1)',
        responses: {
          '200': { description: 'Authenticated successfully; JWT returned.' },
          '400': { description: 'Invalid email or password.' },
        },
      },
    },
    '/sessions': {
      get: {
        summary: 'List sessions belonging strictly to caller (user ID or anonymous guest)',
        responses: { '200': { description: 'Array of session summaries.' } },
      },
      post: {
        summary: 'Start Path A (scratch) or Path B (optimize) session',
        description:
          'Validates JD authenticity and optional CV upload (PDF, DOCX, TXT, MD, max 5 MB), runs JobAnalyzer || DocumentParser in parallel, computes Gap Analysis + baseline ATS (Path B), and pauses at the first interview question.',
        responses: {
          '201': { description: 'Session created with ID and initial interview state.' },
          '400': { description: 'Empty/non-JD text, oversized JD, or unreadable/scanned CV.' },
          '413': { description: 'Uploaded CV exceeds 5 MB limit.' },
          '415': { description: 'Unsupported file extension.' },
          '422': { description: 'Invalid request schema.' },
          '429': { description: 'Rate limit exceeded.' },
        },
      },
    },
    '/sessions/{id}': {
      get: {
        summary: 'Retrieve complete session state for resume',
        responses: {
          '200': { description: 'Full SessionState object.' },
          '404': { description: 'Session not found or owned by another user.' },
        },
      },
      delete: {
        summary: 'Permanently delete session, uploaded text, and associated traces (Privacy / GDPR)',
        responses: {
          '204': { description: 'Session and traces permanently deleted.' },
          '404': { description: 'Session not found.' },
        },
      },
    },
    '/sessions/{id}/answer': {
      post: {
        summary: 'Submit an interview reply or "I don\'t have this" skip',
        description:
          'Runs chat guardrails (prompt-injection & off-topic checks), extracts provenance-tagged facts, inserts at most 1 follow-up on vague answers, and detects CV-vs-chat date contradictions.',
        responses: {
          '200': { description: 'Answer processed and updated SessionState returned.' },
          '404': { description: 'Session not found.' },
          '409': { description: 'Session is not currently in interviewing state.' },
          '422': { description: 'Empty reply payload.' },
        },
      },
    },
    '/sessions/{id}/review': {
      post: {
        summary: 'Advance directly to Profile Review checkpoint',
        responses: {
          '200': { description: 'Session transitioned to review state.' },
          '404': { description: 'Session not found.' },
        },
      },
    },
    '/sessions/{id}/profile': {
      put: {
        summary: 'Update CandidateProfile facts or resolve contradictions before generation',
        responses: {
          '200': { description: 'Updated SessionState saved.' },
          '404': { description: 'Session not found.' },
          '422': { description: 'Invalid CandidateProfile payload.' },
        },
      },
    },
    '/sessions/{id}/generate': {
      post: {
        summary: 'Run Writer <-> FactChecker loop, ATSScorer, and CoverLetterAgent',
        description:
          'Executes bounded Writer <-> independent FactChecker retries (max 3), optional server-side Gemini polish when selected and configured, ATS scoring (before vs after on Path B), and optional planted-fabrication red-team verification.',
        responses: {
          '201': { description: 'Verified CV draft, Fact-Check report, ATS report, and optional Cover Letter.' },
          '404': { description: 'Session not found.' },
          '409': { description: 'Interview still active — finish or skip to review first.' },
          '503': { description: 'Optional upstream service unavailable.' },
        },
      },
    },
    '/sessions/{id}/export/{format}': {
      get: {
        summary: 'Download verified CV as ATS-safe PDF or editable DOCX (or Cover Letter PDF)',
        description: 'format = pdf | docx | txt | cover-letter-pdf | cover-letter-docx | cover-letter-txt. Rendered identically from verified CVDraft / CoverLetterDraft JSON.',
        responses: {
          '200': { description: 'Binary PDF or DOCX attachment.' },
          '404': { description: 'Session not found.' },
          '409': { description: 'CV has not been generated yet.' },
        },
      },
    },
    '/batch-scans': {
      get: {
        summary: 'List saved offline batch ATS scan runs belonging strictly to caller',
        responses: {
          '200': { description: 'Array of BatchScanSummary records.' },
        },
      },
      post: {
        summary: 'Run deterministic offline batch ATS scan across 2–10 CV variants against one JD',
        description:
          'Validates JD authenticity and 2–10 CV variants (saved sessions owned by caller, pasted text, uploaded files, or sample preset), strips prompt injections, scores all variants across the 5 ATS dimensions in parallel, computes a deduplicated keyword coverage matrix, and persists the scan under caller ownership.',
        responses: {
          '201': { description: 'Completed BatchScanRecord with ranked variants and keyword matrix.' },
          '400': { description: 'Non-JD text, invalid variant count (< 2 or > 10), or missing variant content.' },
          '404': { description: 'Referenced saved session not found or owned by another user.' },
          '422': { description: 'Invalid request schema.' },
        },
      },
    },
    '/batch-scans/{id}': {
      get: {
        summary: 'Retrieve a saved BatchScanRecord owned by the caller',
        responses: {
          '200': { description: 'Full BatchScanRecord object.' },
          '404': { description: 'Batch scan not found or owned by another user.' },
        },
      },
      delete: {
        summary: 'Permanently delete a saved batch ATS scan record',
        responses: {
          '204': { description: 'Batch scan permanently deleted.' },
          '404': { description: 'Batch scan not found or owned by another user.' },
        },
      },
    },
    '/batch-scans/{id}/promote': {
      post: {
        summary: 'Promote the winning (or selected) batch variant straight into Results Studio',
        description:
          'Reuses an existing generated session if the variant originated from one owned by the caller; otherwise runs the offline-first deterministic pipeline (DocumentParser, Writer <-> FactChecker loop, ATSScorer, CoverLetterAgent) and saves a new verified session ready for PDF/DOCX export.',
        responses: {
          '200': { description: 'Existing owned generated session returned for immediate display.' },
          '201': { description: 'New verified SessionState generated offline and saved.' },
          '400': { description: 'Variant lacks stored sanitized CV text (older batch scan).' },
          '404': { description: 'Batch scan or selected variant not found for this account.' },
        },
      },
    },
    '/parse-file': {
      post: {
        summary: 'Extract plain text from base64 PDF, DOCX, TXT, or MD file',
        responses: {
          '200': { description: 'Extracted text, file type, and estimated page count.' },
          '400': { description: 'Corrupt or empty file.' },
          '413': { description: 'File exceeds 5 MB limit.' },
          '415': { description: 'Unsupported media type.' },
        },
      },
    },
    '/fetch-jd-url': {
      post: {
        summary: 'SSRF-safe text extraction from a public HTTP/HTTPS job posting URL (Bonus B5)',
        responses: {
          '200': { description: 'Extracted JD text.' },
          '400': { description: 'Invalid/private URL or fetch failure.' },
          '503': { description: 'Remote host timeout.' },
        },
      },
    },
    '/monitoring': {
      get: {
        summary: 'Aggregated observability metrics (p50/p95 latency, tokens, cost, error rate, masked traces)',
        responses: { '200': { description: 'MonitoringSummary payload.' } },
      },
    },
    '/evals/latest': {
      get: {
        summary: 'Fetch latest saved benchmark evaluation results (evals/results.json)',
        responses: { '200': { description: 'Saved EvaluationSuiteResult payload.' } },
      },
    },
    '/evals/run': {
      post: {
        summary: 'Execute reproducible 16-case golden benchmark comparing 3 configurations live',
        responses: { '200': { description: 'Freshly computed EvaluationSuiteResult saved to disk.' } },
      },
    },
    '/docs/{slug}': {
      get: {
        summary: 'Read project documentation markdown (guide | design | eval | readme)',
        responses: {
          '200': { description: 'Markdown document content.' },
          '404': { description: 'Document slug not found.' },
        },
      },
    },
  },
} as const;
