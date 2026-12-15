import { rowsFromXLSX, textFromXLSX } from './xlsx.js';

self.onmessage = event => {
  try {
    if (event.data?.mode === 'text') self.postMessage({ text: textFromXLSX(event.data.buffer, event.data.maxChars) });
    else self.postMessage({ rows: rowsFromXLSX(event.data) });
  } catch (error) { self.postMessage({ error: error.message }); }
};
