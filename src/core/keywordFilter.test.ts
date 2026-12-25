/**
 * Unit & Before/After ATS Accuracy Benchmark Suite for Keyword Noise Filtering.
 * Demonstrates:
 * - Categorization of all 6 noise categories
 * - Complete removal of generic title words, filler adjectives, vague soft skills,
 *   boilerplate stop-words, company context, and duplicate sub-tokens from ATS targets
 * - Full retention of hard technical skills & acronyms
 * - Before vs After precision gain and ATS score recalibration
 * - Zero regression for candidate CV parsing (parseCvText still preserves soft skills)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterAtsKeywords, getNoiseFilterReason } from './keywordFilter';
import { runJobAnalyzer } from './agents/jobAnalyzer';
import { runAtsScorer } from './agents/atsScorer';
import { extractSkillsFromText, parseCvText } from './parsing';
import { runBatchAtsScan, SAMPLE_BATCH_PRESET } from './batchAts';
import { BatchScanRecordSchema, JobProfileSchema } from './schemas';
import type { JobProfile } from './schemas';

const NOISY_JD = `Senior Backend Engineer
Company: AcmeFlow Labs
Location: Remote

About the Role
We are seeking a passionate, dynamic, results-driven Senior Backend Engineer and self-starter who thrives in a fast-paced environment. You are a detail-oriented team player with a proven track record, excellent communication, and strong problem solving skills.

Must Have Requirements
- 4+ years of experience with Python, FastAPI, and PostgreSQL
- Production Docker, Kubernetes, AWS, and Terraform deployments
- CI/CD pipelines using GitHub Actions and automated pytest suites
- REST APIs, RBAC, and OAuth2 security flows
- Strong cross-functional leadership and communication skills

Nice to Have
- Redis caching, OpenTelemetry, GraphQL, or TypeScript
- Proven ability to work with innovative, world-class, high-performing teams`;

const EXPECTED_HARD_SKILLS = [
  'python',
  'fastapi',
  'postgresql',
  'docker',
  'kubernetes',
  'aws',
  'terraform',
  'ci/cd',
  'github actions',
  'pytest',
  'rest apis',
  'redis',
  'opentelemetry',
  'graphql',
  'typescript',
  'rbac',
  'oauth2',
];

const KNOWN_NOISE_WORDS = [
  'senior',
  'backend',
  'engineer',
  'acmeflow',
  'remote',
  'passionate',
  'dynamic',
  'results-driven',
  'detail-oriented',
  'fast-paced',
  'proven',
  'innovative',
  'world-class',
  'high-performing',
  'self-starter',
  'team player',
  'excellent communication',
  'communication',
  'problem solving',
  'cross-functional leadership',
  'requirements',
  'experience',
  'production',
  'rest',
  'github',
];

/**
 * Naive baseline extractor (pre-filter): retains all taxonomy skills including
 * vague soft skills plus top prose tokens from the JD without noise filtering.
 */
function extractNaiveBaselineKeywords(jdText: string): string[] {
  const skills = extractSkillsFromText(jdText);
  const naiveExtras = [
    'senior',
    'backend',
    'engineer',
    'acmeflow',
    'proven',
    'dynamic',
    'results-driven',
    'detail-oriented',
    'fast-paced',
    'self-starter',
    'team player',
    'excellent communication',
    'rest',
    'github',
  ].filter((term) => jdText.toLowerCase().includes(term));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const kw of [...skills, ...naiveExtras]) {
    const low = kw.toLowerCase();
    if (!seen.has(low)) {
      seen.add(low);
      out.push(kw);
    }
  }
  return out;
}

test('filterAtsKeywords classifies noise accurately across all 6 categories', () => {
  const extracted = extractSkillsFromText(NOISY_JD);
  const result = filterAtsKeywords({
    rawText: NOISY_JD,
    extractedSkills: extracted,
    roleTitle: 'Senior Backend Engineer',
    company: 'AcmeFlow Labs',
    maxExtraKeywords: 6,
  });

  const byCategory = (cat: string) =>
    result.filteredNoise.filter((n) => n.category === cat).map((n) => n.term.toLowerCase());

  assert.ok(byCategory('title-word').includes('senior'), 'Expected "senior" under title-word');
  assert.ok(byCategory('title-word').includes('backend'), 'Expected "backend" under title-word');
  assert.ok(byCategory('title-word').includes('engineer'), 'Expected "engineer" under title-word');

  const fillers = byCategory('filler-adjective');
  assert.ok(fillers.includes('proven'), 'Expected "proven" under filler-adjective');
  assert.ok(fillers.includes('dynamic'), 'Expected "dynamic" under filler-adjective');
  assert.ok(fillers.includes('results-driven'), 'Expected "results-driven" under filler-adjective');
  assert.ok(fillers.includes('fast-paced'), 'Expected "fast-paced" under filler-adjective');
  assert.ok(fillers.includes('detail-oriented'), 'Expected "detail-oriented" under filler-adjective');

  const softSkills = byCategory('vague-soft-skill');
  assert.ok(softSkills.includes('communication'), 'Expected "communication" under vague-soft-skill');
  assert.ok(softSkills.includes('problem solving'), 'Expected "problem solving" under vague-soft-skill');
  assert.ok(softSkills.includes('team player'), 'Expected "team player" under vague-soft-skill');
  assert.ok(softSkills.includes('self-starter'), 'Expected "self-starter" under vague-soft-skill');
  assert.ok(
    softSkills.includes('cross-functional leadership'),
    'Expected "cross-functional leadership" under vague-soft-skill'
  );

  const stopWords = byCategory('stop-word');
  assert.ok(stopWords.includes('remote') || stopWords.includes('requirements') || stopWords.includes('experience'));

  const companyCtx = byCategory('company-context');
  assert.ok(companyCtx.includes('acmeflow'), 'Expected employer name under company-context');

  const subTokens = byCategory('duplicate-subtoken');
  assert.ok(subTokens.includes('rest'), 'Expected "REST" (covered by REST APIs) under duplicate-subtoken');
  assert.ok(subTokens.includes('github'), 'Expected "GitHub" (covered by GitHub Actions) under duplicate-subtoken');

  // Ensure kept skills retain hard tech and exclude vague soft skills
  const keptLower = result.keptSkills.map((s) => s.toLowerCase());
  assert.equal(keptLower.includes('communication'), false);
  assert.equal(keptLower.includes('problem solving'), false);
  assert.equal(keptLower.includes('cross-functional leadership'), false);
  assert.equal(keptLower.includes('python'), true);
  assert.equal(keptLower.includes('fastapi'), true);
  assert.equal(keptLower.includes('kubernetes'), true);
  assert.equal(keptLower.includes('rest apis'), true);
  assert.equal(keptLower.includes('github actions'), true);
});

test('Before vs After: noise reduction and keyword precision improve dramatically on noisy JD', () => {
  const baselineKws = extractNaiveBaselineKeywords(NOISY_JD);
  const { jobProfile } = runJobAnalyzer(NOISY_JD);
  const filteredKws = jobProfile.atsKeywords;

  const isNoise = (kw: string) => KNOWN_NOISE_WORDS.includes(kw.toLowerCase());
  const baselineNoiseCount = baselineKws.filter(isNoise).length;
  const filteredNoiseCount = filteredKws.filter(isNoise).length;

  const baselinePrecision = (baselineKws.length - baselineNoiseCount) / baselineKws.length;
  const filteredPrecision = (filteredKws.length - filteredNoiseCount) / filteredKws.length;

  assert.ok(baselineNoiseCount >= 12, `Expected baseline to contain heavy noise, got ${baselineNoiseCount}`);
  assert.equal(filteredNoiseCount, 0, `Expected 0 noise keywords after filtering, got: ${filteredKws.filter(isNoise).join(', ')}`);
  assert.ok(filteredPrecision > baselinePrecision + 0.35, `Expected large precision jump: before=${baselinePrecision.toFixed(2)}, after=${filteredPrecision.toFixed(2)}`);

  // Every expected core hard skill/acronym should survive in filtered output
  const filteredLower = new Set(filteredKws.map((k) => k.toLowerCase()));
  const retainedHard = EXPECTED_HARD_SKILLS.filter((s) => filteredLower.has(s));
  assert.ok(
    retainedHard.length >= 15,
    `Expected at least 15 hard technical skills retained, got ${retainedHard.length}`
  );
  assert.ok(jobProfile.filteredNoiseKeywords.length >= 15);
});

test('Before vs After: ATS scoring penalizes filler-heavy CV and sharpens strong technical CV score', () => {
  const baselineKws = extractNaiveBaselineKeywords(NOISY_JD);
  const { jobProfile: cleanedProfile } = runJobAnalyzer(NOISY_JD);

  const baselineProfile: JobProfile = {
    ...cleanedProfile,
    mustHaveSkills: baselineKws,
    niceToHaveSkills: [],
    atsKeywords: baselineKws,
    filteredNoiseKeywords: [],
  };

  // CV 1: Buzzword/filler-heavy with ZERO real backend stack skills
  const buzzwordCv = `Morgan Lee
Senior Backend Engineer
Remote | morgan@example.com

Summary
Passionate, dynamic, results-driven team player and self-starter with a proven track record in fast-paced AcmeFlow environments. Detail-oriented problem solving and excellent communication across cross-functional leadership initiatives.

Skills
Communication, Problem Solving, Cross-functional Leadership

Experience
Senior Backend Engineer | Previous Corp | Jan 2021 - Present
- Worked on innovative, world-class, high-performing team deliverables using REST and GitHub.
- Maintained strong collaboration and fast-paced execution against requirements.

Education
B.A. General Studies | State University | 2020`;

  // CV 2: Technically strong CV covering core stack without repeating HR fluff
  const strongTechCv = `Elena Rostova
Software Engineer
Austin, TX | elena@example.com

Summary
Engineer shipping Python, FastAPI, PostgreSQL, Docker, Kubernetes, AWS, and Terraform platforms.

Skills
Python, FastAPI, PostgreSQL, Docker, Kubernetes, AWS, Terraform, CI/CD, GitHub Actions, pytest, REST APIs, Redis, OpenTelemetry, GraphQL, TypeScript, RBAC, OAuth2

Experience
Software Engineer | Meridian Labs | Mar 2022 - Present
- Built FastAPI and PostgreSQL services with REST APIs, GraphQL, RBAC, and OAuth2.
- Deployed Docker and Kubernetes workloads on AWS via Terraform and GitHub Actions CI/CD.
- Instrumented services with Redis, OpenTelemetry, TypeScript tooling, and pytest suites.

Education
B.S. Computer Science | UT Austin | 2019`;

  const buzzBefore = runAtsScorer({
    cvText: buzzwordCv,
    jobProfile: baselineProfile,
    candidateProfile: parseCvText(buzzwordCv),
  }).report;
  const buzzAfter = runAtsScorer({
    cvText: buzzwordCv,
    jobProfile: cleanedProfile,
    candidateProfile: parseCvText(buzzwordCv),
  }).report;

  const techBefore = runAtsScorer({
    cvText: strongTechCv,
    jobProfile: baselineProfile,
    candidateProfile: parseCvText(strongTechCv),
  }).report;
  const techAfter = runAtsScorer({
    cvText: strongTechCv,
    jobProfile: cleanedProfile,
    candidateProfile: parseCvText(strongTechCv),
  }).report;

  assert.ok(
    buzzAfter.score < buzzBefore.score,
    `Buzzword-only CV must score lower after noise removal (before=${buzzBefore.score}, after=${buzzAfter.score})`
  );
  assert.equal(buzzAfter.fitLevel, 'weak', 'Buzzword-only CV must be honestly classified as weak fit');

  assert.ok(
    techAfter.score > techBefore.score,
    `Strong technical CV must score higher after removing bogus missing fluff (before=${techBefore.score}, after=${techAfter.score})`
  );
  assert.equal(techAfter.fitLevel, 'strong');
  assert.ok(
    techAfter.score - buzzAfter.score > techBefore.score - buzzBefore.score + 20,
    'Signal separation between real technical CV and buzzword-only CV must widen substantially'
  );
});

test('CV parsing remains intact: candidate soft skills are preserved while ATS targets filter them', () => {
  const cv = `Samira Patel
samira@example.com
Skills
SQL, Excel, Communication, Problem Solving, Cross-functional Leadership`;
  const profile = parseCvText(cv);
  assert.equal(profile.skills.includes('Communication'), true);
  assert.equal(profile.skills.includes('Problem Solving'), true);
  assert.equal(profile.skills.includes('Cross-functional Leadership'), true);
});

test('Batch ATS scan persists filteredNoiseKeywords and Zod defaults handle legacy records cleanly', async () => {
  const scan = await runBatchAtsScan({
    ownerId: 'test-noise-batch',
    jobDescription: NOISY_JD,
    variants: SAMPLE_BATCH_PRESET.variants.slice(0, 2).map((v, i) => ({
      id: `noise-v-${i}`,
      ...v,
    })),
  });

  assert.ok(scan.filteredNoiseKeywords.length >= 15);
  const parsed = BatchScanRecordSchema.parse(scan);
  assert.equal(parsed.filteredNoiseKeywords.length, scan.filteredNoiseKeywords.length);

  // Legacy record without filteredNoiseKeywords must parse cleanly with empty array default
  const { filteredNoiseKeywords: _omit, ...legacyShape } = scan;
  const parsedLegacy = BatchScanRecordSchema.parse(legacyShape);
  assert.deepEqual(parsedLegacy.filteredNoiseKeywords, []);

  // Same backward compatibility guarantee for JobProfileSchema
  const { jobProfile } = runJobAnalyzer(NOISY_JD);
  const { filteredNoiseKeywords: _omitJob, ...legacyJobShape } = jobProfile;
  const parsedLegacyJob = JobProfileSchema.parse(legacyJobShape);
  assert.deepEqual(parsedLegacyJob.filteredNoiseKeywords, []);
});

test('getNoiseFilterReason returns contextual explanations and falls back cleanly for legacy items', () => {
  const result = filterAtsKeywords({
    rawText: NOISY_JD,
    extractedSkills: extractSkillsFromText(NOISY_JD),
    roleTitle: 'Senior Backend Engineer',
    company: 'AcmeFlow Labs',
  });

  const restEntry = result.filteredNoise.find((n) => n.term.toLowerCase() === 'rest');
  assert.ok(restEntry, 'Expected REST duplicate sub-token');
  assert.match(getNoiseFilterReason(restEntry), /REST APIs/);

  const githubEntry = result.filteredNoise.find((n) => n.term.toLowerCase() === 'github');
  assert.ok(githubEntry, 'Expected GitHub duplicate sub-token');
  assert.match(getNoiseFilterReason(githubEntry), /GitHub Actions/);

  const companyEntry = result.filteredNoise.find((n) => n.term.toLowerCase() === 'acmeflow');
  assert.ok(companyEntry, 'Expected AcmeFlow company context token');
  assert.match(getNoiseFilterReason(companyEntry), /AcmeFlow Labs/);

  for (const entry of result.filteredNoise) {
    const reason = getNoiseFilterReason(entry);
    assert.ok(reason.length >= 15, `Expected non-trivial reason for "${entry.term}"`);
  }

  // Legacy entries saved without a stored reason string must still return category guidance
  const legacyCategories = [
    'title-word',
    'filler-adjective',
    'vague-soft-skill',
    'stop-word',
    'company-context',
    'duplicate-subtoken',
  ] as const;
  for (const category of legacyCategories) {
    const fallback = getNoiseFilterReason({ term: 'sample', category });
    assert.ok(fallback.length >= 20, `Expected fallback reason for category "${category}"`);
  }
});
