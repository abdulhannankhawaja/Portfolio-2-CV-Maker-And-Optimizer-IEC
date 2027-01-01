import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  applyCoverLetterEdit,
  buildCoverLetterPlainText,
  countWords,
  generateVerifiedCoverLetterForSession,
} from './coverLetterEditor';
import { generateCvOutput, startWorkflowSession } from './orchestrator';
import {
  renderCoverLetterToDocx,
  renderCoverLetterToPdf,
  renderCoverLetterToTxt,
  renderCvToTxt,
} from '../server/renderers';
import { SAMPLE_PRESETS } from './samples';
import type { SessionState } from './schemas';

async function makeTestSession(includeCoverLetter = true): Promise<SessionState> {
  const preset = SAMPLE_PRESETS.pathBBackend;
  const started = await startWorkflowSession({
    path: 'optimize',
    jobDescription: preset.jd,
    cvText: preset.cv,
    cvFileName: 'elena.txt',
    cvSizeBytes: preset.cv.length,
    templateId: 'modern-linear',
    includeCoverLetter,
  });
  return generateCvOutput({
    session: started,
    includeCoverLetter,
    requireReviewReady: false,
  });
}

test('buildCoverLetterPlainText formats subject, greeting, paragraphs, and signOff cleanly', () => {
  const text = buildCoverLetterPlainText({
    subject: 'Application — Role',
    greeting: 'Dear Hiring Team,',
    paragraphs: ['First paragraph.', 'Second paragraph.'],
    signOff: 'Sincerely,\nAlex Rivera',
  });
  assert.equal(
    text,
    'Application — Role\n\nDear Hiring Team,\n\nFirst paragraph.\n\nSecond paragraph.\n\nSincerely,\nAlex Rivera'
  );
  assert.equal(countWords('First paragraph. Second paragraph.'), 4);
});

test('applyCoverLetterEdit allows verified claims and polite closing edits', async () => {
  const session = await makeTestSession(true);
  assert.ok(session.coverLetter, 'Expected initial cover letter');
  const firstSkill = session.candidateProfile.skills[0];

  const res = applyCoverLetterEdit({
    session,
    patch: {
      subject: `Application for ${session.jobProfile.title} — ${session.candidateProfile.fullName}`,
      greeting: 'Dear Hiring Manager,',
      paragraphs: [
        `I am excited to apply for the ${session.jobProfile.title} role and bring verified experience with ${firstSkill}.`,
        'I value clear engineering communication and thoughtful collaboration with product teams.',
        'Thank you for your time and consideration.',
      ],
      signOff: `Warm regards,\n${session.candidateProfile.fullName}`,
    },
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.session.coverLetter?.factCheckPassed, true);
  assert.equal(res.session.coverLetter?.greeting, 'Dear Hiring Manager,');
  assert.match(res.session.coverLetter?.plainText || '', /Warm regards,/);
  assert.ok(res.wordCount > 10);
  assert.ok(res.verifiedSentences >= 3);
});

test('applyCoverLetterEdit blocks unverified skills and fabricated metrics', async () => {
  const session = await makeTestSession(true);
  const originalPlain = session.coverLetter!.plainText;

  const res = applyCoverLetterEdit({
    session,
    patch: {
      subject: session.coverLetter!.subject,
      greeting: session.coverLetter!.greeting,
      paragraphs: [
        'I previously architected a Rust and Kubernetes platform that increased annual revenue by $9.9M.',
        'Thank you for your consideration.',
      ],
      signOff: session.coverLetter!.signOff,
    },
  });

  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.equal(res.code, 'UNVERIFIED_CLAIM');
  assert.ok(res.rejectedClaims.length >= 1);
  assert.equal(res.rejectedClaims[0].section, 'Paragraph 1');
  assert.equal(session.coverLetter!.plainText, originalPlain);
});

test('applyCoverLetterEdit validates required non-empty fields', async () => {
  const session = await makeTestSession(true);
  const emptyParagraphs = applyCoverLetterEdit({
    session,
    patch: {
      subject: 'Valid subject',
      greeting: 'Hello,',
      paragraphs: ['   '],
      signOff: 'Best,\nCandidate',
    },
  });
  assert.equal(emptyParagraphs.ok, false);
  if (!emptyParagraphs.ok) {
    assert.equal(emptyParagraphs.code, 'VALIDATION_ERROR');
  }
});

test('generateVerifiedCoverLetterForSession creates a fact-checked letter on demand', async () => {
  const session = await makeTestSession(false);
  assert.equal(session.coverLetter, undefined);

  const updated = generateVerifiedCoverLetterForSession(session);
  assert.ok(updated.coverLetter, 'Expected generated cover letter');
  assert.equal(updated.includeCoverLetter, true);
  assert.equal(updated.coverLetter!.factCheckPassed, true);
  assert.ok(updated.coverLetter!.paragraphs.length >= 1);
  assert.ok(updated.coverLetter!.plainText.length > 40);
});

test('cover letter PDF/DOCX/TXT and CV TXT render valid files with multi-page PDF pagination', async () => {
  const session = await makeTestSession(true);
  const letter = session.coverLetter!;
  const draft = session.cvDraft!;

  const pdfBuf = await renderCoverLetterToPdf(letter, draft);
  assert.equal(pdfBuf.subarray(0, 4).toString('utf-8'), '%PDF');

  const docxBuf = await renderCoverLetterToDocx(letter, draft);
  assert.equal(docxBuf.subarray(0, 2).toString('utf-8'), 'PK');
  assert.ok(docxBuf.length > 1000);

  const txtBuf = renderCoverLetterToTxt(letter);
  assert.match(txtBuf.toString('utf-8'), new RegExp(letter.greeting.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const cvTxtBuf = renderCvToTxt(draft);
  assert.match(cvTxtBuf.toString('utf-8'), new RegExp(draft.fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));

  // Verify pagination does not silently drop paragraphs on long letters
  const longLetter = {
    ...letter,
    paragraphs: Array.from({ length: 14 }, (_, i) =>
      `Paragraph ${i + 1}: ` + 'Clear engineering collaboration and thoughtful communication. '.repeat(12)
    ),
  };
  const multiPageBuf = await renderCoverLetterToPdf(longLetter, {
    ...draft,
    templateId: 'executive-classic',
  });
  const parsedPdf = await PDFDocument.load(multiPageBuf);
  assert.ok(parsedPdf.getPageCount() >= 2, `Expected >=2 pages, got ${parsedPdf.getPageCount()}`);
});
