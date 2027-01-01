import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraftEdit } from './draftEditor';
import { generateCvOutput, startWorkflowSession } from './orchestrator';
import { SAMPLE_PRESETS } from './samples';

async function createGeneratedSession() {
  const preset = SAMPLE_PRESETS.pathBBackend;
  const started = await startWorkflowSession({
    path: 'optimize',
    jobDescription: preset.jd,
    cvText: preset.cv,
    cvFileName: 'elena.txt',
    cvSizeBytes: preset.cv.length,
    includeCoverLetter: false,
  });
  return generateCvOutput({
    session: started,
    includeCoverLetter: false,
    requireReviewReady: false,
  });
}

test('applyDraftEdit saves verified summary edit and preserves 0% fabrication', async () => {
  const session = await createGeneratedSession();
  const res = applyDraftEdit({
    session,
    patch: {
      summary: 'Senior Software Engineer with Python, FastAPI, PostgreSQL, and AWS experience at Meridian Labs.',
    },
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.match(res.session.cvDraft!.summary, /Meridian Labs/);
  assert.match(res.session.cvDraft!.plainText, /Meridian Labs/);
  assert.equal(res.session.factCheckReport!.fabricationRate, 0);
  assert.equal(res.session.factCheckReport!.passed, true);
  assert.ok(res.session.cvDraft!.changeLog[0].section === 'SUMMARY');
});

test('applyDraftEdit blocks unverified metrics in summary without mutating session', async () => {
  const session = await createGeneratedSession();
  const originalSummary = session.cvDraft!.summary;

  const res = applyDraftEdit({
    session,
    patch: {
      summary: 'Senior Software Engineer who increased annual revenue by $9.5M across 40 engineers.',
    },
  });

  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.equal(res.code, 'UNVERIFIED_CLAIM');
  assert.ok(res.rejectedClaims.length >= 1);
  assert.match(res.rejectedClaims[0].reason, /\$9\.5M|40/i);
  assert.equal(session.cvDraft!.summary, originalSummary);
});

test('applyDraftEdit blocks unsupported skills and allows removing/reordering verified skills', async () => {
  const session = await createGeneratedSession();
  const badRes = applyDraftEdit({
    session,
    patch: {
      skills: [...session.cvDraft!.skills, 'Rust', 'Kubernetes'],
    },
  });

  assert.equal(badRes.ok, false);
  if (!badRes.ok) {
    assert.equal(badRes.code, 'UNVERIFIED_CLAIM');
    assert.ok(badRes.rejectedClaims.some((c) => /Rust|Kubernetes/.test(c.claimText)));
  }

  // Removing a skill and moving Python first succeeds and re-scores ATS immediately
  const trimmed = session.cvDraft!.skills.filter((s) => s.toLowerCase() !== 'pytest');
  const goodRes = applyDraftEdit({
    session,
    patch: { skills: trimmed },
  });
  assert.equal(goodRes.ok, true);
  if (!goodRes.ok) return;
  assert.equal(
    goodRes.session.cvDraft!.skills.some((s) => s.toLowerCase() === 'pytest'),
    false
  );
  assert.equal(goodRes.atsAfterEdit <= goodRes.atsBeforeEdit, true);
  assert.equal(goodRes.session.atsAfter!.score, goodRes.atsAfterEdit);
});

test('applyDraftEdit blocks fabricated experience bullets while allowing verified edits and removals', async () => {
  const session = await createGeneratedSession();
  const firstRole = session.cvDraft!.experiences[0];

  const rejected = applyDraftEdit({
    session,
    patch: {
      experienceEdit: {
        experienceId: firstRole.id,
        bullets: [
          ...firstRole.bullets,
          { text: 'Architected Kubernetes clusters with Rust lowering cloud spend by 72%.' },
        ],
      },
    },
  });

  assert.equal(rejected.ok, false);
  if (!rejected.ok) {
    assert.equal(rejected.code, 'UNVERIFIED_CLAIM');
    assert.ok(rejected.rejectedClaims.length >= 1);
  }

  const trimmedBullets = firstRole.bullets.slice(0, Math.max(1, firstRole.bullets.length - 1));
  const accepted = applyDraftEdit({
    session,
    patch: {
      experienceEdit: {
        experienceId: firstRole.id,
        bullets: trimmedBullets.map((b) => ({ id: b.id, text: b.text })),
      },
    },
  });

  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.session.cvDraft!.experiences[0].bullets.length, trimmedBullets.length);
  assert.equal(accepted.session.cvDraft!.experiences[0].employer, firstRole.employer);
  assert.equal(accepted.session.cvDraft!.experiences[0].title, firstRole.title);
  assert.equal(accepted.session.cvDraft!.experiences[0].startDate, firstRole.startDate);
});
