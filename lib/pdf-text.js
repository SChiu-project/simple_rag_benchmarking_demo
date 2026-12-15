import { LIMITS } from './limits.js';

// Options are for candidate documents (requirements, UAT plans), which may be longer
// and contain blank pages; knowledge-base PDFs keep the strict defaults.
export async function extractPDFText(bytes, load, signal, { maxPages = LIMITS.pdfPages, maxChars = LIMITS.contextChars, allowBlank = false } = {}) {
  if (bytes.byteLength > LIMITS.fileBytes) throw new Error('Each PDF must be 5 MB or smaller.');
  const task = load({ data: bytes, isEvalSupported: false });
  const abort = () => { void task.destroy(); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    if (signal?.aborted) throw new Error('PDF validation timed out.');
    const pdf = await task.promise;
    if (!pdf.numPages || pdf.numPages > maxPages) throw new Error(`Each PDF must have 1 to ${maxPages} pages.`);
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      if (signal?.aborted) throw new Error('PDF validation timed out.');
      const content = await (await pdf.getPage(i)).getTextContent();
      const text = content.items.map(item => typeof item.str === 'string' ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      if (!text && !allowBlank) throw new Error(`Page ${i} has no selectable text. Scanned or blank pages are not supported.`);
      if (text) pages.push(text);
      if (pages.join('\n\n').length > maxChars) throw new Error(maxChars === LIMITS.contextChars ? 'PDF text exceeds the 60,000-character context limit.' : `PDF text exceeds ${maxChars.toLocaleString('en')} characters.`);
    }
    if (!pages.length) throw new Error('This PDF has no selectable text. Scanned PDFs are not supported.');
    return { text: pages.join('\n\n'), pages: pdf.numPages };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('Password-protected PDFs are not supported. Upload an unlocked copy.');
    if (error.name === 'InvalidPDFException') throw new Error('This PDF is invalid or damaged. Upload a readable PDF.');
    if (error.name === 'UnknownErrorException') throw new Error('This PDF could not be read. Try another text-based PDF.');
    throw error;
  } finally { signal?.removeEventListener('abort', abort); await task.destroy(); }
}
