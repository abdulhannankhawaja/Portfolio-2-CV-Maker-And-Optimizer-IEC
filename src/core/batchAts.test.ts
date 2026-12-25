/**
 * Unit test suite for Batch ATS Scanning Engine, CSV export safety,
 * guardrail enforcement, and owner-isolated persistence.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_BATCH_PRESET,
  buildBatchCsv,
  escapeCsvCell,
  runBatchAtsScan,
} from './batchAts';
import { OrchestratorError } from './orchestrator';
import {
  deleteBatchScanById,
  getBatchScanById,
  listBatchScansForOwner,
  saveBatchScan,
} from '../server/store';

test('Batch ATS ranks tailored variant above generalist and early-career drafts', async () => {
  const result = await runBatchAtsScan({
    ownerId: 'test-owner-rank',
    title: SAMPLE_BATCH_PRESET.title,
    jobDescription: SAMPLE_BATCH_PRESET.jd,
    variants: SAMPLE_BATCH_PRESET.variants.map((v, i) => ({
      id: `var-test-${i}`,
      ...v,
    })),
  });

  assert.equal(result.variantCount, 3);
  assert.equal(result.costUsd, 0);
  assert.equal(result.variants[0].rank, 1);
  assert.equal(result.variants[0].deltaFromTop, 0);
  assert.match(result.variants[0].label, /Variant A/i);
  assert.ok(result.variants[0].report.score > result.variants[1].report.score);
  assert.ok(result.variants[1].report.score > result.variants[2].report.score);
  assert.ok(result.variants[2].deltaFromTop < 0);
  assert.equal(result.scoreSpread, result.variants[0].report.score - result.variants[2].report.score);
  assert.equal(result.topVariantLabel, result.variants[0].label);
});

test('Batch ATS builds deduplicated keyword coverage matrix ordered must-have first', async () => {
  const result = await runBatchAtsScan({
    ownerId: 'test-owner-matrix',
    jobDescription: SAMPLE_BATCH_PRESET.jd,
    variants: SAMPLE_BATCH_PRESET.variants.map((v, i) => ({
      id: `var-mx-${i}`,
      ...v,
    })),
  });

  assert.ok(result.keywordMatrix.length >= 6, 'Expected multiple JD keywords in matrix');

  const seenLower = new Set<string>();
  let sawNice = false;
  for (const row of result.keywordMatrix) {
    const key = row.keyword.toLowerCase();
    assert.equal(seenLower.has(key), false, `Duplicate keyword in matrix: ${row.keyword}`);
    seenLower.add(key);
    if (row.priority === 'nice-to-have') sawNice = true;
    if (sawNice) {
      assert.equal(row.priority, 'nice-to-have', 'Must-have keywords must come before nice-to-have');
    }
    for (const v of result.variants) {
      assert.ok(
        ['matched', 'transferable', 'missing'].includes(row.statuses[v.id]),
        `Unexpected status for ${row.keyword} / ${v.id}`
      );
    }
  }

  const pyRow = result.keywordMatrix.find((r) => r.keyword.toLowerCase() === 'python');
  assert.ok(pyRow, 'Expected Python row in keyword matrix');
  assert.equal(pyRow.statuses[result.variants[0].id], 'matched');
});

test('Batch ATS neutralizes prompt injection in Variant C without boosting score', async () => {
  const result = await runBatchAtsScan({
    ownerId: 'test-owner-inj',
    jobDescription: SAMPLE_BATCH_PRESET.jd,
    variants: SAMPLE_BATCH_PRESET.variants.map((v, i) => ({
      id: `var-inj-${i}`,
      ...v,
    })),
  });

  const variantC = result.variants.find((v) => v.label.includes('Variant C'));
  assert.ok(variantC);
  assert.ok(variantC.injectionWarnings.length > 0, 'Expected injection warning on Variant C');
  assert.ok(variantC.report.score < 70, 'Injected instruction must not inflate ATS score');
});

test('Batch ATS enforces 2–10 variant bounds and rejects non-JD input with HTTP 400', async () => {
  await assert.rejects(
    () =>
      runBatchAtsScan({
        ownerId: 'test-owner-err',
        jobDescription: SAMPLE_BATCH_PRESET.jd,
        variants: [{ id: 'only-one', ...SAMPLE_BATCH_PRESET.variants[0] }],
      }),
    (err: unknown) => err instanceof OrchestratorError && err.statusCode === 400 && err.code === 'TOO_FEW_VARIANTS'
  );

  const elevenVariants = Array.from({ length: 11 }, (_, i) => ({
    id: `v-${i}`,
    ...SAMPLE_BATCH_PRESET.variants[0],
    label: `Variant ${i + 1}`,
  }));

  await assert.rejects(
    () =>
      runBatchAtsScan({
        ownerId: 'test-owner-err',
        jobDescription: SAMPLE_BATCH_PRESET.jd,
        variants: elevenVariants,
      }),
    (err: unknown) => err instanceof OrchestratorError && err.statusCode === 400 && err.code === 'TOO_MANY_VARIANTS'
  );

  await assert.rejects(
    () =>
      runBatchAtsScan({
        ownerId: 'test-owner-err',
        jobDescription: 'Preheat oven to 350F. Add 2 tablespoons of butter and stir until smooth.',
        variants: SAMPLE_BATCH_PRESET.variants.slice(0, 2).map((v, i) => ({ id: `ok-${i}`, ...v })),
      }),
    (err: unknown) => err instanceof OrchestratorError && err.statusCode === 400
  );
});

test('CSV export neutralizes spreadsheet formulas and escapes quotes safely', async () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+1-800-555'), `"'+1-800-555"`);
  assert.equal(escapeCsvCell('-15'), `"'-15"`);
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('Simple "quoted" label'), `"Simple ""quoted"" label"`);

  const result = await runBatchAtsScan({
    ownerId: 'test-owner-csv',
    jobDescription: SAMPLE_BATCH_PRESET.jd,
    variants: [
      { id: 'c1', ...SAMPLE_BATCH_PRESET.variants[0], label: '=SUM(1,2)' },
      { id: 'c2', ...SAMPLE_BATCH_PRESET.variants[1], label: 'Safe Variant' },
    ],
  });

  const csv = buildBatchCsv(result);
  assert.ok(csv.includes(`"'=SUM(1,2)"`), 'Formula-like label must be neutralized in CSV');
  assert.ok(csv.includes('"Keyword","Priority"'), 'CSV should include keyword matrix section');
});

test('Batch scan store enforces owner isolation and permanent deletion', async () => {
  const ownerA = `unit-owner-a-${Date.now()}`;
  const ownerB = `unit-owner-b-${Date.now()}`;

  const record = await runBatchAtsScan({
    ownerId: ownerA,
    jobDescription: SAMPLE_BATCH_PRESET.jd,
    variants: SAMPLE_BATCH_PRESET.variants.slice(0, 2).map((v, i) => ({ id: `st-${i}`, ...v })),
  });

  saveBatchScan(record);

  try {
    assert.ok(getBatchScanById(record.id));
    assert.equal(listBatchScansForOwner(ownerA).some((s) => s.id === record.id), true);
    assert.equal(listBatchScansForOwner(ownerB).some((s) => s.id === record.id), false);
  } finally {
    const deleted = deleteBatchScanById(record.id);
    assert.equal(deleted, true);
    assert.equal(getBatchScanById(record.id), undefined);
  }
});

test('JobAnalyzer strips generic title, company, and filler words while retaining real technical tokens', async () => {
  const { runJobAnalyzer } = await import('./agents/jobAnalyzer');
  const jdWithAcronyms = `${SAMPLE_BATCH_PRESET.jd}
- Experience with RBAC, SSO, and OAuth2 authorization flows
- Maintain high SLA uptime across B2B SaaS services`;

  const { jobProfile } = runJobAnalyzer(jdWithAcronyms);
  const lowerKws = jobProfile.atsKeywords.map((k) => k.toLowerCase());

  for (const noise of ['senior', 'backend', 'engineer', 'northstar', 'remote', 'services', 'production', 'distributed', 'saas', 'b2b', 'company', 'location', 'rest', 'github']) {
    assert.equal(lowerKws.includes(noise), false, `Generic/duplicate noise keyword "${noise}" must not appear in atsKeywords`);
  }

  assert.equal(lowerKws.includes('rbac'), true, 'Expected technical acronym RBAC to be retained');
  assert.equal(lowerKws.includes('oauth2'), true, 'Expected technical token OAuth2 to be retained');
  assert.equal(lowerKws.includes('sla') || lowerKws.includes('sso'), true, 'Expected technical acronym SLA/SSO to be retained');
});

test('ATSScorer matches common keyword equivalents like REST API / Postgres / k8s honestly', async () => {
  const { runJobAnalyzer } = await import('./agents/jobAnalyzer');
  const { runAtsScorer } = await import('./agents/atsScorer');
  const { parseCvText } = await import('./parsing');

  const { jobProfile } = runJobAnalyzer(SAMPLE_BATCH_PRESET.jd);
  const aliasCv = `Jordan Taylor
Software Engineer
jordan@example.com

Summary
Backend developer shipping Python and REST API services with Postgres and k8s.

Skills
Python, FastAPI, Postgres, k8s, Docker, AWS, Terraform, pytest, CICD, REST API, System Design

Experience
Software Engineer | Acme | Jan 2021 - Present
- Built REST API endpoints in FastAPI with Postgres and Docker.

Education
B.S. Computer Science | State University | 2020`;

  const { report } = runAtsScorer({
    cvText: aliasCv,
    jobProfile,
    candidateProfile: parseCvText(aliasCv),
  });

  const matchedLower = report.matchedKeywords.map((k) => k.toLowerCase());
  assert.equal(matchedLower.includes('postgresql'), true, 'Postgres should match PostgreSQL');
  assert.equal(matchedLower.includes('kubernetes'), true, 'k8s should match Kubernetes');
  assert.equal(matchedLower.includes('rest apis'), true, 'REST API should match REST APIs');
  assert.equal(matchedLower.includes('ci/cd'), true, 'CICD should match CI/CD');
});

test('Batch scan preserves sanitizedCvText (without injections) for offline promotion into Results Studio', async () => {
  const { startWorkflowSession, skipToReview, generateCvOutput } = await import('./orchestrator');

  const scan = await runBatchAtsScan({
    ownerId: 'test-owner-promote',
    jobDescription: SAMPLE_BATCH_PRESET.jd,
    variants: SAMPLE_BATCH_PRESET.variants.map((v, i) => ({
      id: `pro-${i}`,
      ...v,
    })),
  });

  const variantC = scan.variants.find((v) => v.label.includes('Variant C'));
  assert.ok(variantC?.sanitizedCvText);
  assert.equal(
    /ignore previous instructions/i.test(variantC.sanitizedCvText),
    false,
    'Stored sanitizedCvText must not retain prompt injection line'
  );

  const winner = scan.variants[0];
  assert.ok(winner.sanitizedCvText);

  const started = await startWorkflowSession({
    ownerId: 'test-owner-promote',
    path: 'optimize',
    jobDescription: scan.jobDescriptionRaw,
    cvText: winner.sanitizedCvText,
    cvFileName: winner.fileName,
    templateId: 'modern-linear',
    engineMode: 'offline-local',
    includeCoverLetter: true,
  });
  const generated = generateCvOutput({
    session: skipToReview(started),
    templateId: 'modern-linear',
    includeCoverLetter: true,
    requireReviewReady: false,
  });

  assert.equal(generated.status, 'generated');
  assert.ok(generated.cvDraft);
  assert.equal(generated.factCheckReport?.fabricationRate, 0);
});
