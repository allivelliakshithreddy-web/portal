const fs = require('fs');
const path = require('path');

/**
 * Generates a valid single/multi-line PDF 1.4 document with clean typography.
 * Used for creating real downloadable study notes and question papers from seed data.
 */
function escapePdfText(str) {
  return String(str)
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text, maxChars = 84) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length > maxChars) {
        if (current) lines.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function createSimplePdf({ title, subtitle, body, outputPath }) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const wrapped = wrapText(body, 82);
  const contentLines = [
    'BT',
    '/F2 18 Tf',
    '54 748 Td',
    `(${escapePdfText(title)}) Tj`,
    '/F1 11 Tf',
    '0 -22 Td',
    `(${escapePdfText(subtitle)}) Tj`,
    '0 -16 Td',
    'ET',
    '0.85 w 54 700 m 558 700 l S',
    'BT',
    '/F1 10.5 Tf',
    '54 680 Td',
    '15 TL',
  ];

  for (const line of wrapped.slice(0, 40)) {
    contentLines.push(`(${escapePdfText(line)}) Tj T*`);
  }
  contentLines.push('ET');

  const streamContent = contentLines.join('\n');
  const objects = [];

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n'
  );
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
  objects.push(
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  );

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  fs.writeFileSync(outputPath, pdf, 'utf8');
  return fs.statSync(outputPath).size;
}

module.exports = { createSimplePdf };
