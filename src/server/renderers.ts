/**
 * ATS-Friendly PDF (pdf-lib) and Editable DOCX (docx) Renderers.
 * Both formats are generated strictly from the exact same verified CVDraft JSON
 * (guaranteeing 100% content parity, single-column layout, selectable text,
 * standard section headings, and zero tables or text boxes).
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import type { CVDraft, CoverLetterDraft } from '../core/schemas';

const PDF_COLORS = {
  ink: rgb(0.06, 0.09, 0.16),
  body: rgb(0.2, 0.25, 0.33),
  muted: rgb(0.39, 0.45, 0.55),
  accent: rgb(0.26, 0.22, 0.79), // Editorial indigo (#4338CA)
  rule: rgb(0.84, 0.87, 0.91),
};

const HEX_COLORS = {
  ink: '0F172A',
  body: '334155',
  muted: '64748B',
  accent: '4338CA',
  rule: 'CBD5E1',
};

function sanitizePdfText(text: string): string {
  // Replace non-WinAnsi characters so pdf-lib standard fonts never throw encoding errors
  return (text || '')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[•·]/g, '-')
    .replace(/→/g, '->')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = sanitizePdfText(text);
  const words = safe.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Generates a single-column, ATS-safe, selectable PDF from a verified CVDraft.
 */
export async function renderCvToPdf(draft: CVDraft): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${draft.fullName} — CV`);
  pdfDoc.setCreator('TruthCV Multi-Agent Builder');

  const isClassic = draft.templateId === 'executive-classic';
  const isCompact = draft.templateId === 'technical-compact';

  const bodyFont = await pdfDoc.embedFont(
    isClassic ? StandardFonts.TimesRoman : StandardFonts.Helvetica
  );
  const boldFont = await pdfDoc.embedFont(
    isClassic ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold
  );

  const PAGE_W = 612; // US Letter
  const PAGE_H = 792;
  const MARGIN_X = isCompact ? 42 : 48;
  const MARGIN_TOP = isCompact ? 42 : 50;
  const MARGIN_BOTTOM = 44;
  const MAX_W = PAGE_W - MARGIN_X * 2;

  const baseSize = isCompact ? 9.5 : 10;
  const lineH = isCompact ? 13 : 14;

  let page: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN_TOP;
    }
  };

  const drawRule = (color = PDF_COLORS.rule, thickness = 0.75) => {
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness,
      color,
    });
    y -= 10;
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(36);
    y -= 6;
    page.drawText(sanitizePdfText(title.toUpperCase()), {
      x: MARGIN_X,
      y,
      size: 10,
      font: boldFont,
      color: isClassic ? PDF_COLORS.ink : PDF_COLORS.accent,
    });
    y -= 5;
    drawRule(isClassic ? PDF_COLORS.ink : PDF_COLORS.rule, isClassic ? 1 : 0.75);
  };

  const drawWrapped = (
    text: string,
    opts?: { font?: PDFFont; size?: number; color?: typeof PDF_COLORS.body; indent?: number; gapAfter?: number }
  ) => {
    const f = opts?.font || bodyFont;
    const sz = opts?.size || baseSize;
    const c = opts?.color || PDF_COLORS.body;
    const indent = opts?.indent || 0;
    const lines = wrapText(text, f, sz, MAX_W - indent);
    for (const line of lines) {
      ensureSpace(lineH + 2);
      page.drawText(line, { x: MARGIN_X + indent, y, size: sz, font: f, color: c });
      y -= lineH;
    }
    if (opts?.gapAfter) y -= opts.gapAfter;
  };

  // Header
  const nameSize = isClassic ? 20 : 18;
  page.drawText(sanitizePdfText(draft.fullName), {
    x: MARGIN_X,
    y,
    size: nameSize,
    font: boldFont,
    color: PDF_COLORS.ink,
  });
  y -= nameSize + 2;

  if (draft.headline) {
    drawWrapped(draft.headline, { font: boldFont, size: 10.5, color: PDF_COLORS.accent, gapAfter: 2 });
  }
  if (draft.contactLine) {
    drawWrapped(draft.contactLine, { size: 9, color: PDF_COLORS.muted, gapAfter: 6 });
  }
  drawRule(PDF_COLORS.accent, 1.25);

  // Ordered single-column sections
  for (const section of draft.sectionOrder) {
    if (section === 'SUMMARY' && draft.summary) {
      drawSectionHeading('Summary');
      drawWrapped(draft.summary, { gapAfter: 6 });
    } else if (section === 'SKILLS' && draft.skills.length > 0) {
      drawSectionHeading('Skills');
      drawWrapped(draft.skills.join(', '), { gapAfter: 6 });
    } else if (section === 'EXPERIENCE' && draft.experiences.length > 0) {
      drawSectionHeading('Experience');
      for (const exp of draft.experiences) {
        ensureSpace(34);
        const leftTitle = sanitizePdfText(`${exp.title} - ${exp.employer}`);
        const rightDate = sanitizePdfText(`${exp.startDate} - ${exp.endDate}`);
        page.drawText(leftTitle, { x: MARGIN_X, y, size: 10.2, font: boldFont, color: PDF_COLORS.ink });
        const dateW = bodyFont.widthOfTextAtSize(rightDate, 9);
        page.drawText(rightDate, {
          x: PAGE_W - MARGIN_X - dateW,
          y,
          size: 9,
          font: bodyFont,
          color: PDF_COLORS.muted,
        });
        y -= lineH;
        for (const bullet of exp.bullets) {
          drawWrapped(`- ${bullet.text}`, { indent: 8, gapAfter: 1.5 });
        }
        y -= 5;
      }
    } else if (section === 'PROJECTS' && draft.projects.length > 0) {
      drawSectionHeading('Projects');
      for (const proj of draft.projects) {
        ensureSpace(26);
        const tech = proj.technologies.length > 0 ? ` (${proj.technologies.join(', ')})` : '';
        drawWrapped(`${proj.name}${tech}`, { font: boldFont, size: 9.8, color: PDF_COLORS.ink });
        drawWrapped(proj.description, { indent: 8, gapAfter: 4 });
      }
    } else if (section === 'EDUCATION' && draft.education.length > 0) {
      drawSectionHeading('Education');
      for (const ed of draft.education) {
        ensureSpace(20);
        const edText = sanitizePdfText(`${ed.degree} - ${ed.institution}`);
        const yearText = sanitizePdfText(ed.year);
        page.drawText(edText, { x: MARGIN_X, y, size: 10, font: boldFont, color: PDF_COLORS.ink });
        const yrW = bodyFont.widthOfTextAtSize(yearText, 9);
        page.drawText(yearText, {
          x: PAGE_W - MARGIN_X - yrW,
          y,
          size: 9,
          font: bodyFont,
          color: PDF_COLORS.muted,
        });
        y -= lineH + 2;
      }
    } else if (section === 'CERTIFICATIONS' && draft.certifications.length > 0) {
      drawSectionHeading('Certifications');
      for (const cert of draft.certifications) {
        drawWrapped(`- ${cert}`, { indent: 8, gapAfter: 1.5 });
      }
    }
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

/**
 * Generates an editable, ATS-safe single-column DOCX from the exact same CVDraft.
 */
export async function renderCvToDocx(draft: CVDraft): Promise<Buffer> {
  const isClassic = draft.templateId === 'executive-classic';
  const fontFamily = isClassic ? 'Times New Roman' : 'Calibri';
  const children: Paragraph[] = [];

  const sectionHeading = (label: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 220, after: 80 },
      border: {
        bottom: {
          color: isClassic ? HEX_COLORS.ink : HEX_COLORS.rule,
          size: 6,
          space: 2,
          style: BorderStyle.SINGLE,
        },
      },
      children: [
        new TextRun({
          text: label.toUpperCase(),
          bold: true,
          font: fontFamily,
          size: 20,
          color: isClassic ? HEX_COLORS.ink : HEX_COLORS.accent,
        }),
      ],
    });

  // Header
  children.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 40 },
      children: [
        new TextRun({ text: draft.fullName, bold: true, font: fontFamily, size: 36, color: HEX_COLORS.ink }),
      ],
    })
  );

  if (draft.headline) {
    children.push(
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({ text: draft.headline, bold: true, font: fontFamily, size: 22, color: HEX_COLORS.accent }),
        ],
      })
    );
  }

  if (draft.contactLine) {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        border: {
          bottom: { color: HEX_COLORS.accent, size: 12, space: 6, style: BorderStyle.SINGLE },
        },
        children: [
          new TextRun({ text: draft.contactLine, font: fontFamily, size: 18, color: HEX_COLORS.muted }),
        ],
      })
    );
  }

  for (const section of draft.sectionOrder) {
    if (section === 'SUMMARY' && draft.summary) {
      children.push(sectionHeading('Summary'));
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [new TextRun({ text: draft.summary, font: fontFamily, size: 20, color: HEX_COLORS.body })],
        })
      );
    } else if (section === 'SKILLS' && draft.skills.length > 0) {
      children.push(sectionHeading('Skills'));
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [new TextRun({ text: draft.skills.join(', '), font: fontFamily, size: 20, color: HEX_COLORS.body })],
        })
      );
    } else if (section === 'EXPERIENCE' && draft.experiences.length > 0) {
      children.push(sectionHeading('Experience'));
      for (const exp of draft.experiences) {
        children.push(
          new Paragraph({
            spacing: { before: 100, after: 40 },
            children: [
              new TextRun({ text: `${exp.title} — ${exp.employer}`, bold: true, font: fontFamily, size: 21, color: HEX_COLORS.ink }),
              new TextRun({ text: `   |   ${exp.startDate} – ${exp.endDate}`, font: fontFamily, size: 19, color: HEX_COLORS.muted }),
            ],
          })
        );
        for (const bullet of exp.bullets) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 40 },
              children: [new TextRun({ text: bullet.text, font: fontFamily, size: 20, color: HEX_COLORS.body })],
            })
          );
        }
      }
    } else if (section === 'PROJECTS' && draft.projects.length > 0) {
      children.push(sectionHeading('Projects'));
      for (const proj of draft.projects) {
        const tech = proj.technologies.length > 0 ? ` (${proj.technologies.join(', ')})` : '';
        children.push(
          new Paragraph({
            spacing: { before: 60, after: 40 },
            children: [
              new TextRun({ text: `${proj.name}${tech}: `, bold: true, font: fontFamily, size: 20, color: HEX_COLORS.ink }),
              new TextRun({ text: proj.description, font: fontFamily, size: 20, color: HEX_COLORS.body }),
            ],
          })
        );
      }
    } else if (section === 'EDUCATION' && draft.education.length > 0) {
      children.push(sectionHeading('Education'));
      for (const ed of draft.education) {
        children.push(
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({ text: `${ed.degree} — ${ed.institution}`, bold: true, font: fontFamily, size: 20, color: HEX_COLORS.ink }),
              new TextRun({ text: `   |   ${ed.year}`, font: fontFamily, size: 19, color: HEX_COLORS.muted }),
            ],
          })
        );
      }
    } else if (section === 'CERTIFICATIONS' && draft.certifications.length > 0) {
      children.push(sectionHeading('Certifications'));
      for (const cert of draft.certifications) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 40 },
            children: [new TextRun({ text: cert, font: fontFamily, size: 20, color: HEX_COLORS.body })],
          })
        );
      }
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}

/**
 * Generates an ATS-safe, selectable PDF version of the Fact-Checked Cover Letter
 * matching the selected CV template typography and supporting multi-page pagination.
 */
export async function renderCoverLetterToPdf(
  letter: CoverLetterDraft,
  draft?: Pick<CVDraft, 'templateId' | 'fullName' | 'headline' | 'contactLine'>
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(letter.subject);
  pdfDoc.setCreator('TruthCV Multi-Agent Builder');

  const isClassic = draft?.templateId === 'executive-classic';
  const isCompact = draft?.templateId === 'technical-compact';

  const bodyFont = await pdfDoc.embedFont(
    isClassic ? StandardFonts.TimesRoman : StandardFonts.Helvetica
  );
  const boldFont = await pdfDoc.embedFont(
    isClassic ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold
  );

  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN_X = isCompact ? 48 : 56;
  const MARGIN_TOP = isCompact ? 48 : 56;
  const MARGIN_BOTTOM = 52;
  const MAX_W = PAGE_W - MARGIN_X * 2;
  const bodySize = isCompact ? 10 : 10.5;
  const lineH = isCompact ? 14.5 : 15.5;

  let page: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN_TOP;
    }
  };

  const drawWrapped = (
    text: string,
    opts?: { font?: PDFFont; size?: number; color?: typeof PDF_COLORS.body; gapAfter?: number; lh?: number }
  ) => {
    const f = opts?.font || bodyFont;
    const sz = opts?.size || bodySize;
    const c = opts?.color || PDF_COLORS.body;
    const lh = opts?.lh || lineH;
    const lines = wrapText(text, f, sz, MAX_W);
    for (const line of lines) {
      ensureSpace(lh + 2);
      page.drawText(line, { x: MARGIN_X, y, size: sz, font: f, color: c });
      y -= lh;
    }
    if (opts?.gapAfter) y -= opts.gapAfter;
  };

  // Optional candidate header matching the CV template
  if (draft?.fullName) {
    const nameSize = isClassic ? 20 : 18;
    page.drawText(sanitizePdfText(draft.fullName), {
      x: MARGIN_X,
      y,
      size: nameSize,
      font: boldFont,
      color: PDF_COLORS.ink,
    });
    y -= nameSize + 2;

    if (draft.headline) {
      drawWrapped(draft.headline, { font: boldFont, size: 10.5, color: PDF_COLORS.accent, gapAfter: 2, lh: 14 });
    }
    if (draft.contactLine) {
      drawWrapped(draft.contactLine, { size: 9, color: PDF_COLORS.muted, gapAfter: 6, lh: 13 });
    }
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 1.25,
      color: isClassic ? PDF_COLORS.ink : PDF_COLORS.accent,
    });
    y -= 24;
  }

  // Subject
  drawWrapped(letter.subject, {
    font: boldFont,
    size: 12,
    color: PDF_COLORS.ink,
    gapAfter: 14,
    lh: 16.5,
  });

  // Greeting
  drawWrapped(letter.greeting, {
    font: boldFont,
    size: bodySize,
    color: PDF_COLORS.body,
    gapAfter: 10,
  });

  // Body paragraphs
  for (const para of letter.paragraphs) {
    drawWrapped(para, { gapAfter: 10 });
  }

  // Sign-off (keep lines together if near page break)
  const signOffLines = letter.signOff.split('\n').filter(Boolean);
  ensureSpace(signOffLines.length * lineH + 10);
  y -= 6;
  for (let i = 0; i < signOffLines.length; i += 1) {
    page.drawText(sanitizePdfText(signOffLines[i]), {
      x: MARGIN_X,
      y,
      size: bodySize,
      font: i === 1 ? boldFont : bodyFont,
      color: PDF_COLORS.ink,
    });
    y -= lineH;
  }

  return Buffer.from(await pdfDoc.save());
}

/**
 * Generates an editable, ATS-safe single-column DOCX version of the Fact-Checked Cover Letter
 * matching the selected CV template typography.
 */
export async function renderCoverLetterToDocx(
  letter: CoverLetterDraft,
  draft?: Pick<CVDraft, 'templateId' | 'fullName' | 'headline' | 'contactLine'>
): Promise<Buffer> {
  const isClassic = draft?.templateId === 'executive-classic';
  const fontFamily = isClassic ? 'Times New Roman' : 'Calibri';
  const children: Paragraph[] = [];

  if (draft?.fullName) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 40 },
        children: [
          new TextRun({ text: draft.fullName, bold: true, font: fontFamily, size: 36, color: HEX_COLORS.ink }),
        ],
      })
    );
    if (draft.headline) {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({ text: draft.headline, bold: true, font: fontFamily, size: 22, color: HEX_COLORS.accent }),
          ],
        })
      );
    }
    if (draft.contactLine) {
      children.push(
        new Paragraph({
          spacing: { after: 220 },
          border: {
            bottom: {
              color: isClassic ? HEX_COLORS.ink : HEX_COLORS.accent,
              size: 12,
              space: 6,
              style: BorderStyle.SINGLE,
            },
          },
          children: [
            new TextRun({ text: draft.contactLine, font: fontFamily, size: 18, color: HEX_COLORS.muted }),
          ],
        })
      );
    }
  }

  children.push(
    new Paragraph({
      spacing: { before: draft?.fullName ? 120 : 0, after: 220 },
      children: [
        new TextRun({ text: letter.subject, bold: true, font: fontFamily, size: 24, color: HEX_COLORS.ink }),
      ],
    })
  );

  children.push(
    new Paragraph({
      spacing: { after: 180 },
      children: [
        new TextRun({ text: letter.greeting, bold: true, font: fontFamily, size: 21, color: HEX_COLORS.body }),
      ],
    })
  );

  for (const para of letter.paragraphs) {
    children.push(
      new Paragraph({
        spacing: { after: 180, line: 276 },
        children: [
          new TextRun({ text: para, font: fontFamily, size: 21, color: HEX_COLORS.body }),
        ],
      })
    );
  }

  const signOffLines = letter.signOff.split('\n').filter(Boolean);
  signOffLines.forEach((line, idx) => {
    children.push(
      new Paragraph({
        spacing: { before: idx === 0 ? 120 : 0, after: 40 },
        children: [
          new TextRun({
            text: line,
            bold: idx === 1,
            font: fontFamily,
            size: 21,
            color: HEX_COLORS.ink,
          }),
        ],
      })
    );
  });

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 864, right: 864, bottom: 864, left: 864 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}

/**
 * Generates a UTF-8 plain text export of the Fact-Checked Cover Letter.
 */
export function renderCoverLetterToTxt(letter: CoverLetterDraft): Buffer {
  const text = (letter.plainText || '')
    .trim()
    .replace(/\r?\n/g, '\n');
  return Buffer.from(`${text}\n`, 'utf-8');
}

/**
 * Generates a UTF-8 plain text export of the verified CVDraft.
 */
export function renderCvToTxt(draft: CVDraft): Buffer {
  const text = (draft.plainText || '')
    .trim()
    .replace(/\r?\n/g, '\n');
  return Buffer.from(`${text}\n`, 'utf-8');
}

