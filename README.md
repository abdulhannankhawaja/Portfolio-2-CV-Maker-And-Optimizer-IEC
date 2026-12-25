# TruthCV — Offline-First Multi-Agent AI CV Builder & Optimizer

**TruthCV** is a production-grade multi-agent career document studio built for **Portfolio Project 02**. It creates tailored, ATS-safe CVs from scratch (**Path A**) or optimizes existing CVs (**Path B**) against a specific job description while strictly enforcing **The Golden Rule: Never Invent**.

By default, all 6 agents run instantaneously **offline via deterministic TypeScript scripting** (`$0.00` cost per CV, `~11.5 ms` average pipeline latency, zero API quotas). Users can optionally enable **Hybrid Gemini Enhancement** (`gemini-helium` via server-side `@google/genai` Interactions API) for prose polishing — every enhanced sentence still passes through the independent **Fact-Checker** before reaching the user.

---

## Agent Architecture Diagram

```text
                    ┌───────────────────────────┐
                    │  Input / Upload Guardrail │ (size, MIME, non-JD, injection)
                    └─────────────┬─────────────┘
                                  │
                     Conditional Router (Path A vs B)
                    ┌─────────────┴─────────────┐
                    ▼                           ▼
         [Path A: Scratch]             [Path B: Optimize]
         ┌─────────────────┐    ┌────────────────┬────────────────┐
         │ 1. JobAnalyzer  │    │ 1. JobAnalyzer │ DocumentParser │ (parallel)
         └────────┬────────┘    └────────┬───────┴────────┬───────┘
                  │                      └────────┬───────┘
                  │                               ▼
                  │                      ┌─────────────────┐
                  │                      │ 2a. GapAnalyst  │ + Baseline ATS Score
                  │                      └────────┬────────┘
                  ▼                               ▼
         ┌─────────────────────────────────────────────────┐
         │ 2b. FactGatherer / Interviewer (HITL Interrupt) │
         │ Path A cap: 10 Qs | Path B cap: 5 Qs | 1 f/u    │
         └────────────────────────┬────────────────────────┘
                                  ▼
                    ┌───────────────────────────┐
                    │  Profile Review Checkpoint│ (Edit facts, resolve contradictions)
                    └─────────────┬─────────────┘
                                  ▼
              ┌─────────── [3. CVWriter] ◄────────────┐
              │       (Offline | Optional Gemini)     │
              ▼                                       │
      [4. Independent FactChecker] ──(rejected < 3)───┘
              │ (all verified or max retries → prune)
              ├──────────────────────────────┐
              ▼                              ▼
      [5. ATSScorer]                [6. CoverLetterAgent]
      (Before vs After)                      │
              │                     [FactChecker Audit]
              └──────────────┬───────────────┘
                             ▼
              ┌──────────────────────────────┐
              │  PDF (pdf-lib) & DOCX (docx) │ (Single-column, identical content)
              └──────────────────────────────┘
```

**Stop Conditions:**
- Interview loop stops when all relevant questions are answered **or** at `maxQuestions` (`10` for Path A, `5` for Path B), with at most `1` follow-up per topic.
- Verification loop stops when `FactChecker` returns `0` rejected claims **or** after `3` retries (unsupported claims are strictly pruned before export).

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Run the full-stack server (Express API + React Studio on port 3000)
npm run dev

# 3. Run unit & integration tests (9/9 passing)
npx --yes tsx --test src/core/engine.test.ts

# 4. Run the reproducible 16-case golden benchmark
npm run eval

# 5. Type-check and build production bundle
npm run lint && npm run build
```

---

## Documentation Suite

| Document | Purpose |
| --- | --- |
| [`GUIDE.md`](./GUIDE.md) | Complete step-by-step engineering walkthrough covering every module, script, guardrail, edge case, API route, and execution command |
| [`DESIGN.md`](./DESIGN.md) | Full justification of every architectural decision, agent count, orchestration choice, model selection, rejected alternatives, and trade-offs |
| [`EVAL.md`](./EVAL.md) | Measured 16-case golden benchmark comparing Multi-Agent TruthCV vs No Fact-Checker vs Single-Agent Baseline, judge agreement, and failure analysis |
| In-App **API & Guardrails** | Live OpenAPI 3.1 explorer with exact HTTP status codes (`200`, `201`, `204`, `400`, `404`, `409`, `413`, `415`, `422`, `429`, `503`) |

---

## Key Rubric Coverage

- **Mandatory Core (M1–M18)**: Layered separation of concerns, 6 decoupled agents, conditional routing, HITL pause/resume, Zod structured outputs, bounded loops, independent Fact-Checker, single-column PDF/DOCX export parity, modern React UI, 16-case golden eval with Simulated Candidate, multi-layer guardrails, PII-masked observability dashboard, exact HTTP error codes, and automated tests.
- **Bonus Features (B1–B7)**: Salted `scrypt` + HMAC JWT authentication & per-user session isolation (`B1`), Fact-Checked Cover Letter agent (`B2`), React + Tailwind editorial studio (`B3`), side-by-side/inline Visual Diff & 3 ATS-safe templates (`B4`), PDF/DOCX/TXT/MD/LinkedIn PDF & SSRF-safe JD URL inputs (`B5`), and 8+ handled edge cases (`B6`).

---

## Privacy & Security

- Zero hardcoded API keys; optional `GEMINI_API_KEY` stays strictly on the server with `store: false`.
- Emails, phone numbers, and raw CV contents are masked in telemetry traces.
- `DELETE /api/sessions/:id` permanently removes session state, uploaded CV text, and trace logs.
- No real personal CVs are committed — all sample presets and golden cases are synthetic.
