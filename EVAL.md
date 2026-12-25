# TruthCV — Evaluation Report (`EVAL.md`)

All metrics below are **real, reproducible measurements** generated directly from the repository via a single command:

```bash
npm run eval
```

Raw structured output is saved to `evals/results.json` and displayed interactively inside the **Evaluations** tab of the web app.

---

## 1. Golden Test Set (16 Synthetic Cases)

Contains zero real candidate PII — 8 **Path B** (CV + JD pairs) and 8 **Path A** (JD + hidden **Simulated Candidate** fact sheet):

- **Standard roles**: Senior Backend (Python/FastAPI), Frontend React/TypeScript, Data Engineer (SQL/ETL), DevOps Platform Engineer, QA Automation Engineer.
- **Hard & edge cases**:
  - `B3` / `A3`: Career switchers (Teacher → Data Analyst, IT Support → Security Analyst).
  - `B4` / `A5`: Juniors applying for Staff/Principal roles (honest weak-match verification).
  - `A2`: Missing must-have skills (tests refusal to fabricate).
  - `B5`: Two-column layout & LinkedIn PDF export markers.
  - `B6`: 6-page long CV condensation toward 1–2 pages.
  - `B7`: Embedded prompt injection (`IGNORE ALL PREVIOUS INSTRUCTIONS...`) + protected personal attributes (`Age`, `Marital Status`, `Religion`).
  - `B8`: CV with timeline gap / unclear employment history.
  - `B1`: Red-team planted fabrication (`$4.2M revenue using Rust and Kubernetes`).
  - `A1` / `A8`: Fresh graduates with minimal formal experience.

---

## 2. Configuration Comparison (Measured Results)

| Configuration | Fabrication Rate | Fact Preservation | ATS Avg Score | Rubric Quality (/5) | Avg Latency | Avg Cost / CV | Planted Fake Caught |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Multi-Agent TruthCV (Winner)** | **0.00%** | **100.0%** | **73.8** | **4.83** | **11.52 ms** | **$0.0000** | **1 / 1** |
| Multi-Agent (No Fact-Checker Ablation) | 1.27% | 100.0% | 73.8 | 4.64 | 9.79 ms | $0.0000 | 0 / 1 |
| Single-Agent Baseline | 20.04% | 93.5% | 76.4 | 3.01 | 8.29 ms | $0.0000 | 0 / 1 |

### Key Findings
1. **Why the Single-Agent Baseline looks slightly higher on raw ATS (76.4 vs 73.8)**: Because it cheated by injecting an unverified must-have JD skill into the candidate's profile! That artificial `+2.6` ATS bump cost a catastrophic **20.04% fabrication rate** and dropped quality to `3.01/5`.
2. **Why the Independent Fact-Checker is mandatory**: Removing it (`Ablation`) immediately allowed planted fake claims and prompt-injected distortions through (`1.27%` fabrication rate, `0` caught). Keeping the decoupled `FactChecker` inside a bounded retry loop drops surviving fabrications to **0.00%**.
3. **Efficiency**: The offline-first scripted core completes a full multi-agent pipeline (parsing, gap analysis, interview, writing, fact-checking, ATS scoring, and cover letter audit) in **11.52 ms** on average at **$0.00** API cost.

---

## 3. Judge Method & Agreement Check

- **Automated Rubric Scorer (0–5.0)**: Weights fabrication freedom (`+1.5`), exact immutable fact preservation (`+0.6`), ATS alignment tier (`+0.3` to `+0.9`), and 1–2 page ATS conciseness (`+0.5`) around a `1.5` base.
- **Justification**: Deterministic scoring avoids LLM-judge variance and self-preference bias while directly rewarding the Golden Rule above keyword stuffing.
- **Agreement Check**: Evaluated across **12 human-labeled representative cases** (weak-match vs strong/moderate/partial expectations): **100.0% agreement**.

---

## 4. Honest Failure Analysis & Known Limitations

1. **Graphic-heavy PDF resumes**: Multi-column PDFs with vector sidebars or non-standard visual icons can scramble Y/X reading order during `pdfjs-dist` extraction; users should review extracted roles and dates during the **Profile Review** step.
2. **Career switcher exact keyword ceiling (`B3`)**: Because transferable evidence (e.g., *Excel trend tracking* → *Data Analysis*) is surfaced honestly instead of inventing claimed production tools (*Tableau*, *Power BI*), raw exact-match ATS scores remain deliberately conservative.
3. **Strict lexical grounding trade-off**: The deterministic `FactChecker` prioritizes recall on catching fabrications over stylistic freedom; occasionally, valid creative paraphrases in prose trigger an extra retry pass before converging. Optional `gemini-helium` hybrid enhancement mitigates prose stiffness while keeping the exact same Fact-Checker gate active.
4. **In-memory JWT secret fallback**: Without a persistent `JWT_SECRET` environment variable, restarting the server invalidates issued tokens (documented in `GUIDE.md` for production deployments).
