import { unzipSync } from 'fflate';
import { LIMITS } from '../lib/limits.js';
import { REVIEW_LIMITS } from '../lib/review-core.js';

export const DOCUMENT_ACCEPT = '.pdf,.docx,.xlsx,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX = REVIEW_LIMITS.sourceChars;

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = text => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code) => {
  if (code[0] === '#') { const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : match; }
  return entities[code] ?? match;
});

// Word documents: paragraphs become lines and table cells are separated by " | ".
export function textFromDocx(bytes) {
  let xml;
  try {
    const files = unzipSync(bytes, { filter: entry => {
      if (entry.name !== 'word/document.xml') return false;
      if (entry.originalSize > LIMITS.xlsxEntryBytes) throw new Error('The Word document is too large.');
      return true;
    } });
    if (!files['word/document.xml']) throw new Error('missing');
    xml = new TextDecoder().decode(files['word/document.xml']);
  } catch (error) {
    throw new Error(error.message === 'The Word document is too large.' ? error.message : 'Could not read this .docx file. Use a valid, unencrypted Word document.');
  }
  const text = decode(xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, ''))
    .split('\n').map(line => line.replace(/\s*\|\s*$/, '').trimEnd()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

export async function readCandidateDocument(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (file.size > LIMITS.fileBytes) throw new Error('Each document must be 5 MB or smaller.');
  let text;
  if (extension === 'pdf') text = (await (await import('./pdf.js')).extractDocumentPDF(file, { maxChars: MAX })).text;
  else if (extension === 'docx') text = textFromDocx(new Uint8Array(await file.arrayBuffer()));
  else if (extension === 'xlsx') text = await (await import('./xlsx-import.js')).readXLSXText(file, MAX);
  else if (['txt', 'md', 'csv'].includes(extension)) text = (await file.text()).replace(/\r\n?/g, '\n').trim();
  else throw new Error('Upload a .pdf, .docx, .xlsx, .txt, .md or .csv file. Legacy .doc and .xls are not supported.');
  if (!text) throw new Error('No readable text was found in this document.');
  if (text.length > MAX) throw new Error(`The document text exceeds ${MAX.toLocaleString('en')} characters. Upload the finalised version only.`);
  return { name: file.name, text };
}
