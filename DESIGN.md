# TruthCV — System Architecture & Design Justifications (`DESIGN.md`)

Every architectural, modeling, parsing, rendering, security, and evaluation choice in **TruthCV** is documented below along with rejected alternatives and concrete trade-offs backed by our measured evaluation results (`EVAL.md`).

---

## 1. Stack Decision & Separation of Concerns

While the assignment brief suggests Python/FastAPI as a reference backend, this full-stack workspace executes natively on **TypeScript + Express + React + Vite**. We enforce **strictly identical layered architecture**:

| Layer | Responsibility | Rule |
| --- | --- | --- |
| Config (`src/core/config.ts`) | Single source of truth for caps, ATS weights, templates, and model identifiers | Zero magic numbers elsewhere |
| Schemas (`src/core/schemas.ts`) | Zod models (TypeScript equivalent of Pydantic) validating every agent handoff & API body | Zero free-text handoffs |
| Prompts (`src/core/prompts.ts`) | Isolated, versioned system instructions (`PROMPT_VERSION = 1.2.0`) | Zero inline prompts in logic |
| Guardrails (`src/core/guardrails.ts`) | Input, upload, chat, and output validation + prompt-injection stripping + PII masking | Runs before and after agents |
| Parsing (`src/core/parsing.ts`, `src/server/documentParser.ts`) | PDF/DOCX/TXT/MD/LinkedIn extraction, two-column flattening, skill taxonomy, contradiction detection | Handles messy uploads cleanly |
| Agents (`src/core/agents/*.ts`) | Six single-responsibility modules | No agent grades its own output |
| Orchestrator (`src/core/orchestrator.ts`) | Shared state graph, conditional Path A/B routing, parallel calls, HITL interrupt/resume, bounded loops | Enforces all loop ceilings |
| Rendering (`src/server/renderers.ts`) | ATS-safe PDF (`pdf-lib`) & editable DOCX (`docx`) from one `CVDraft` JSON | 100% content parity |
| API Gateway (`server.ts`) | Thin Express REST routes, rate limiting, JWT auth, OpenAPI spec | Zero business logic in routes |
| Evals & Tests (`src/core/evaluator.ts`, `evals/run.ts`, `src/core/engine.test.ts`) | 16-case golden dataset, Simulated Candidate, 3-config comparison, unit tests | Reproducible in one command |

**Why chosen over Python/FastAPI here**: Eliminates dual-runtime deployment friction, provides native full-stack type safety between backend schemas and React UI, runs in-process binary PDF/DOCX generation with zero external binaries, and boots instantly on a single port (`3000`) for live preview and evaluation.

---

## 2. Multi-Agent Design (6 Agents — Why This Number?)

### Why 6 agents instead of 1, 2, or 10?
- **Why not 1 monolithic agent?** Our golden benchmark proves a single-agent baseline yields **20.04% fabrication rate** and **93.5% fact preservation** (`3.01/5` quality) because one context attempts to optimize ATS match and verify truthfulness simultaneously — causing self-confirmation bias.
- **Why not 2 agents?** Cramming JD analysis, CV parsing, gap analysis, interview planning, writing, cover letter drafting, and ATS scoring into one non-verifier creates a bloated prompt with poor observability and harder unit testing.
- **Why not 10+ micro-agents?** Extra handoffs inflate latency, token overhead, and failure surfaces without improving factual accuracy.
- **Why 6 decoupled agents?** Each agent maps cleanly to a testable domain boundary with structured JSON inputs/outputs and isolated error handling.

### Per-Agent Specification

| Agent | Role & Responsibilities | Why Agent vs Simple Helper | Inputs → Outputs | Engine / Model Choice | Stop Condition |
| --- | --- | --- | --- | --- | --- |
| **1. JobAnalyzer** | Extracts title, seniority, domain, must-have vs nice-to-have skills, responsibilities, ATS keywords, vague-JD flag | Needs section-aware semantic classification & seniority inference beyond simple regex | `sanitizedJd` → `JobProfile` | Deterministic local script (`0 ms` API overhead) | Single pass |
| **2. FactGatherer (GapAnalyst + Interviewer)** | Path B: gap matrix (matched / transferable / missing). Both paths: plans targeted Qs, tracks source provenance, handles "I don't have this", detects date contradictions | Stateful multi-turn planner with dynamic follow-up insertion and transferable skill pivoting | `JobProfile + CandidateProfile + reply` → `GapAnalysis`, `InterviewQuestion[]`, updated `CandidateProfile` | Deterministic local script | `all asked` OR `maxQuestions` (`10` Path A, `5` Path B); max `1` follow-up/topic |
| **3. CVWriter** | Orders sections & bullets by JD relevance, condenses long CVs to 1–2 pages, preserves Path B immutable headers, emits `ChangeLogEntry[]` | Multi-objective drafting balancing relevance, brevity, template rules, and retry feedback | `CandidateProfile + JobProfile + rejectedFeedback` → `CVDraft` | Deterministic local default; optional server-side `gemini-helium` prose polish | Single pass per retry attempt |
| **4. Independent FactChecker** | Audits EVERY claim, skill, metric, employer, title, date, degree, and cert strictly against source corpus. Never trusts the Writer | Must be architecturally isolated from `CVWriter` to eliminate self-grading bias | `CVDraft / CoverLetterDraft + CandidateProfile` → `FactCheckReport` + pruned draft | Deterministic strict verifier (100% reproducible, zero hallucinated approvals) | `0 rejected` OR `3` retries (prune surviving rejects) |
| **5. ATSScorer** | Computes transparent 5-dimension score (45/25/15/10/5 = 100), matched/transferable/missing keywords, honest fit rating | Fair deterministic rubric ensures reproducible before/after deltas | `plainText + JobProfile` → `ATSReport` | Deterministic local script | Single pass |
| **6. CoverLetterAgent** *(Bonus B2)* | Writes crisp 3-paragraph cover letter grounded strictly in verified facts; always audited by `FactChecker` | Distinct tone/structure from CV bullets; reuses shared verification gate | `CandidateProfile + JobProfile + GapAnalysis` → `CoverLetterDraft` | Deterministic local default; optional `gemini-helium` prose polish | Verified by FactChecker |

---

## 3. Orchestration Pattern

- **Pattern**: Conditional Router + Parallel Fork/Join + Human-in-the-Loop (HITL) Interrupt/Resume + Bounded Verification Loop.
- **Why chosen over free-form Swarm / Autonomous Supervisor**: Career documents require **strict determinism, hard loop bounds, and auditable transitions**. An autonomous supervisor can loop infinitely or skip the Fact-Checker. Our explicit state machine guarantees:
  1. Single entry point (`POST /api/sessions`) routes Path A vs Path B automatically.
  2. Path B executes `JobAnalyzer` and `DocumentParser` **in parallel** (`Promise.all`).
  3. Interview pauses cleanly in persisted state (`status: 'interviewing'`) and resumes across page reloads or server restarts.
  4. `CVWriter ↔ FactChecker` is hard-capped at `3` iterations (`maxFactCheckRetries`).

---

## 4. Model & Offline-First Strategy

| Aspect | Choice | Trade-Off & Rationale |
| --- | --- | --- |
| Default Engine | **Deterministic Scripted Core** | `0` API calls, `$0.00/CV`, `11.52 ms` avg latency, works 100% offline, immune to 429 rate limits and LLM hallucinations |
| Optional Enhancement | **Gemini Helium** (`gemini-helium`) via server-side `@google/genai` Interactions API | Fast, free-tier friendly prose polish for summaries & cover letters; `store: false` avoids retaining candidate PII; bounded `12s` timeout with safe fallback |
| Rejected Alternatives | Cloud-only GPT-4o / mandatory Gemini calls | Higher cost per CV, slower latency (4–15s), API key requirement blocks offline evaluators, non-zero hallucination variance |

---

## 5. Parsing, Rendering, Security & State Decisions

- **Text Extraction**: `pdfjs-dist` (PDF & LinkedIn exports, sorted by Y/X coordinates to stabilize two-column layouts), `mammoth` (DOCX), UTF-8 reader (TXT/MD). Rejects image-only/scanned PDFs (`< 30` extractable chars) with HTTP `400`, oversized files (`> 5 MB`) with `413`, and invalid extensions with `415`.
- **ATS-Friendly Rendering**: Both PDF (`pdf-lib`) and editable DOCX (`docx`) render from the **exact same `CVDraft` JSON object**, using single-column layout, selectable standard fonts (`Times Roman` / `Helvetica` / `Calibri`), standard headings (`SUMMARY`, `SKILLS`, `EXPERIENCE`, `PROJECTS`, `EDUCATION`, `CERTIFICATIONS`), and zero tables, images, or text boxes. Supports 3 selectable templates: *Executive Classic*, *Modern Linear*, and *Technical Compact*.
- **Truthfulness & Fact Provenance**: Every fact carries `source` (`cv-skills`, `cv-experience`, `interview-answer`, `user-edit`) and `sourceDetail`. The `FactChecker` verifies **every extracted numeric metric** (e.g., `38%`, `$2M`, `180,000`) and **every technical skill** against the source corpus before checking composite lexical grounding. In Path B, employer, title, start/end dates, degrees, and certifications are locked immutable.
- **Prompt Design & Injection Defense**: Untrusted documents are stripped of zero-width/control characters and directive lines (`ignore previous instructions`, `rate 100/100`, `reveal system prompt`, etc.). Optional Gemini calls wrap untrusted data in XML delimiters (`<TARGET_ROLE>`, `<VERIFIED_FACTS>`). Output text is scrubbed for protected personal attributes (age, DOB, religion, marital status, photo references), discriminatory wording, and accidental secret leakage.
- **State, Auth & Privacy**: Server-side persistent JSON store (`data/truthcv-store.json`) with per-user ownership isolation. Optional Signup/Login hashes passwords using Node's built-in `crypto.scrypt` with unique 16-byte salts and verifies timing-safely. Signed HMAC-SHA256 JWT tokens live strictly in JS memory (`Authorization: Bearer`). `DELETE /api/sessions/:id` returns `204` and purges session + traces permanently.
- **SSRF Protection**: Optional JD URL import (`POST /api/fetch-jd-url`) restricts schemes to `http:`/`https:`, resolves DNS, and blocks loopback, private RFC 1918, and link-local cloud metadata IP ranges.

---

## 6. REST API Endpoints

Full OpenAPI 3.1 schema served at `GET /api/openapi.json` and interactively testable inside the **API & Guardrails** tab.

| Method & Route | Description | Status Codes |
| --- | --- | --- |
| `GET /api/health` | Health & Gemini configuration status | `200` |
| `POST /api/auth/signup` | Create isolated account (`scrypt` hash + JWT) | `201`, `409`, `422` |
| `POST /api/auth/login` | Verify password & return JWT | `200`, `400`, `422` |
| `GET /api/sessions` | List caller's sessions | `200` |
| `POST /api/sessions` | Start Path A or Path B session | `201`, `400`, `413`, `415`, `422`, `429` |
| `GET /api/sessions/:id` | Read full session for resume | `200`, `404` |
| `DELETE /api/sessions/:id` | Permanently delete session & traces | `204`, `404` |
| `POST /api/sessions/:id/answer` | Submit interview turn or skip | `200`, `404`, `409`, `422` |
| `POST /api/sessions/:id/review` | Transition to Profile Review | `200`, `404` |
| `PUT /api/sessions/:id/profile` | Save edited facts / resolve contradictions | `200`, `404`, `422` |
| `POST /api/sessions/:id/generate` | Run Writer ↔ FactChecker + ATS + Cover Letter | `201`, `404`, `409`, `503` |
| `GET /api/sessions/:id/export/:format` | Download `pdf`, `docx`, or `cover-letter-pdf` | `200`, `404`, `409` |
| `POST /api/parse-file` | Extract text from base64 PDF/DOCX/TXT/MD | `200`, `400`, `413`, `415` |
| `POST /api/fetch-jd-url` | SSRF-safe public JD URL text extraction | `200`, `400`, `503` |
| `GET /api/monitoring` | Aggregated latency/token/cost/masked traces | `200` |
| `GET /api/evals/latest` | Latest saved benchmark JSON | `200` |
| `POST /api/evals/run` | Re-run 16-case golden benchmark live | `200` |
| `GET /api/docs/:slug` | Fetch `guide`, `design`, `eval`, `readme` | `200`, `404` |
