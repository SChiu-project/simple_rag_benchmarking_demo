import { LIMITS } from '../lib/limits.js';
import { QUESTIONS } from '../lib/variant-bank.js';

// Raised for anything the user can fix in their own file (a bad op name, a too-long
// weight list). The XLSX reader re-throws these instead of blaming the archive.
export class QuestionImportError extends Error {}

export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const out = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; out.push(row); row = [];
    } else field += c;
  }
  if (quoted) throw new Error('A quoted CSV field is not closed.');
  if (field !== '' || row.length) { row.push(field); out.push(row); }
  return out.filter(r => r.some(v => v.trim() !== ''));
}

const COLUMNS = { op: 'op', expected: 'expected', must_include: 'mustInclude', must_not_include: 'mustNotInclude', weight: 'weight', script: 'script' };
const headerKey = value => String(value ?? '').trim().toLowerCase().replace(/\s+/g, '_');
const OP = /^(?:OP[1-9]|F[1-3])$/;

export function criteriaForInput(input) {
  const match = QUESTIONS.find(question => question.input === String(input).trim());
  return match ? { op: match.op, expected: match.expected, mustInclude: match.mustInclude, mustNotInclude: match.mustNotInclude, weight: match.weight, script: match.script ?? null } : null;
}

export function listCell(value, label) {
  const items = String(value ?? '').split(';').map(item => item.trim()).filter(Boolean);
  if (items.length > LIMITS.criteriaItems) throw new QuestionImportError(`At most ${LIMITS.criteriaItems} items are allowed in ${label}.`);
  if (items.some(item => item.length > LIMITS.criteriaItemChars)) throw new QuestionImportError(`Each ${label} item must be at most ${LIMITS.criteriaItemChars} characters.`);
  return items;
}

// Builds one imported row. `input`-only files keep working; recognised optional
// columns add evaluation criteria. When the question is one of Q1–Q9, the bank's
// expected behaviour fills any gap so the interview works out of the box.
export function importedRow({ id, input, extras = {} }) {
  const bank = criteriaForInput(input);
  const row = { id, input };
  const op = extras.op != null && extras.op !== '' ? String(extras.op).trim().toUpperCase() : bank?.op ?? null;
  if (op) { if (!OP.test(op)) throw new QuestionImportError('The op column accepts OP1–OP9 or F1–F3.'); row.op = op; }
  const expected = extras.expected != null && extras.expected !== '' ? String(extras.expected).trim() : bank?.expected ?? '';
  if (expected) { if (expected.length > LIMITS.expectedChars) throw new QuestionImportError(`Expected behaviour must be at most ${LIMITS.expectedChars.toLocaleString()} characters.`); row.expected = expected; }
  const mustInclude = extras.mustInclude != null && extras.mustInclude !== '' ? listCell(extras.mustInclude, 'must_include') : bank?.mustInclude ?? [];
  if (mustInclude.length) row.mustInclude = mustInclude;
  const mustNotInclude = extras.mustNotInclude != null && extras.mustNotInclude !== '' ? listCell(extras.mustNotInclude, 'must_not_include') : bank?.mustNotInclude ?? [];
  if (mustNotInclude.length) row.mustNotInclude = mustNotInclude;
  const script = extras.script != null && extras.script !== '' ? String(extras.script).trim().toLowerCase() : bank?.script ?? null;
  if (script) { if (!['traditional', 'simplified'].includes(script)) throw new QuestionImportError('The script column accepts traditional or simplified.'); row.script = script; }
  const weight = extras.weight != null && extras.weight !== '' ? Number(extras.weight) : bank?.weight ?? 1;
  if (!Number.isInteger(weight) || weight < 1 || weight > LIMITS.criteriaWeight) throw new QuestionImportError(`Weight must be a whole number from 1 to ${LIMITS.criteriaWeight}.`);
  if (weight !== 1) row.weight = weight;
  return row;
}

export function rowsFromCSV(text) {
  const grid = parseCSV(text);
  if (grid.length < 2) throw new Error('The file has no data rows under the header.');
  const headers = grid[0].map(headerKey);
  const column = headers.indexOf('input');
  if (column < 0) throw new Error('Could not find the required column named "input".');
  // Criteria columns are only read when the file is a criteria file (it has an `op`
  // column). This keeps every older input-only/extra-column export working.
  const extras = {};
  if (headers.includes('op')) headers.forEach((header, index) => { const key = COLUMNS[header]; if (key && index !== column && !(key in extras)) extras[key] = index; });
  const lines = grid.slice(1).filter(row => (row[column] ?? '').trim());
  const questions = lines.map(row => row[column].trim());
  return questionsToRows(questions, index => Object.fromEntries(Object.entries(extras).map(([key, columnIndex]) => [key, lines[index][columnIndex]])));
}

export function questionsToRows(questions, extrasFor = () => ({})) {
  if (!questions.length) throw new QuestionImportError('Every input cell is empty.');
  if (questions.length > LIMITS.cases) throw new QuestionImportError(`Import at most ${LIMITS.cases} questions per file.`);
  if (questions.some(question => question.length > LIMITS.questionChars)) throw new QuestionImportError(`Each question must be at most ${LIMITS.questionChars.toLocaleString()} characters.`);
  return questions.map((input, i) => importedRow({ id: String(i + 1).padStart(2, '0'), input, extras: extrasFor(i) }));
}

export const csvCell = value => /[",\n\r]/.test(String(value)) ? '"' + String(value).replace(/"/g, '""') + '"' : String(value);
export function resultsCSV(rows, snapshot, project) {
  const header = ['id', 'input', 'response', 'status', 'error', 'elapsed_ms', 'prompt_tokens', 'completion_tokens', 'total_tokens', 'model', 'selected_documents', 'system_prompt', 'document_fingerprints', 'run_at', 'project_id', 'project_name', 'output_limit', 'verdict', 'failed_checks', 'op'];
  const data = rows.map(row => {
    const source = row.status === 'done' || row.status === 'error' ? row.provenance || snapshot : null;
    return [row.id, row.input, row.response, row.status, row.error, row.elapsedMs ?? '', row.usage?.prompt_tokens ?? '', row.usage?.completion_tokens ?? '', row.usage?.total_tokens ?? '', source?.model ?? '', source?.documentNames?.join('; ') ?? '', source?.systemPrompt ?? '', source?.documentFingerprints ? JSON.stringify(source.documentFingerprints) : '', source?.runAt ?? '', source?.projectId ?? project?.id ?? '', source?.projectName ?? project?.name ?? '', source ? source.outputTokens ?? 1024 : '', row.checks?.verdict ?? '', (row.checks?.failed ?? []).map(item => item.check).join('; '), row.op ?? ''];
  });
  return '\uFEFF' + [header, ...data].map(row => row.map(value => csvCell(value ?? '')).join(',')).join('\r\n');
}
