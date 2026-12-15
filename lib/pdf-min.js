// Minimal selectable-text PDF writer for the bundled MPFA knowledge-base pages.
// It emits one Helvetica text page set with no compression, so the app's own PDF
// reader (pdfjs) can extract the text exactly as written. Latin-1 only: characters
// outside printable ASCII are replaced with a space rather than silently corrupting
// the stream. Use it for generated reference pages, not for uploaded documents.

const PAGE = Object.freeze({ width: 595.28, height: 841.89, margin: 56, leading: 14, top: 785, lines: 48, wrap: 96 });
const NON_ASCII = /[^\x20-\x7e]/g;

function escape(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(NON_ASCII, ' ');
}

function wrapLine(line) {
  const words = String(line).split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const out = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= PAGE.wrap) current = candidate;
    else { if (current) out.push(current); current = word; }
  }
  if (current) out.push(current);
  return out;
}

function stream(lines) {
  return ['BT', '/F1 11 Tf', `${PAGE.leading} TL`, `${PAGE.margin} ${PAGE.top} Td`, ...lines.map(line => `(${escape(line)}) Tj T*`), 'ET'].join('\n');
}

/** Build a multi-page, selectable-text PDF from plain text lines. Returns a Uint8Array. */
export function textAsPDF(lines = []) {
  const flat = lines.flatMap(line => wrapLine(line));
  const pages = [];
  for (let i = 0; i < flat.length; i += PAGE.lines) pages.push(flat.slice(i, i + PAGE.lines));
  if (!pages.length) pages.push(['']);

  const objects = new Map();
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(2, `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((lines, index) => {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    const body = stream(lines);
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.set(contentId, `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
  });

  const size = Math.max(...objects.keys()) + 1;
  const chunks = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets = new Array(size).fill(0);
  let position = chunks[0].length;
  for (let id = 1; id < size; id += 1) {
    const entry = Buffer.from(`${id} 0 obj\n${objects.get(id)}\nendobj\n`, 'latin1');
    offsets[id] = position;
    chunks.push(entry);
    position += entry.length;
  }
  const xref = ['xref', `0 ${size}`, '0000000000 65535 f '];
  for (let id = 1; id < size; id += 1) xref.push(`${String(offsets[id]).padStart(10, '0')} 00000 n `);
  xref.push('trailer', `<< /Size ${size} /Root 1 0 R >>`, 'startxref', String(position), '%%EOF', '');
  chunks.push(Buffer.from(xref.join('\n'), 'latin1'));
  return new Uint8Array(Buffer.concat(chunks));
}
