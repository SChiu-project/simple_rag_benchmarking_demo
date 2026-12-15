import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaults } from '../lib/defaults.js';
import { MPFA_PAGES, MPFA_PROJECT_NAME, MPFA_SYSTEM_PROMPT, mpfaDocuments, mpfaRows } from '../lib/mpfa-project.js';
import { extractPDFText } from '../lib/pdf-text.js';
import { CLEAN_RULES, QUESTIONS, V0_PROMPT } from '../lib/variant-bank.js';
import { ALLOWED_MODEL_IDS, DEFAULT_MODEL_ID, defaultModelId, isModelAllowed } from '../lib/model-config.js';
import { LIMITS } from '../lib/limits.js';

const url = path => `https://test.public.blob.vercel-storage.com/${path}`;
const request = (body, method = 'POST', project) => ({ method, url: `/api/defaults${project ? '?project=' + project : ''}`, headers: { 'content-type': 'application/json' }, ...(body ? { body } : {}) });
const response = () => ({ setHeader() {}, status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } });
function memory() {
  const objects = new Map(); const puts = [];
  const api = createDefaults({
    getToken: () => 'test-token', getStoreId: () => '', security: { mutation() {}, requireAdmin() {} },
    blob: {
      list: async ({ prefix }) => ({ blobs: Array.from(objects, ([pathname, item]) => ({ pathname, url: url(pathname), uploadedAt: item.uploadedAt })).filter(item => item.pathname.startsWith(prefix)), hasMore: false }),
      put: async (path, content, options) => { puts.push({ path, content, options }); objects.set(path, { content, uploadedAt: new Date(Date.now() + puts.length) }); return { url: url(path), pathname: path, contentType: options.contentType, size: content.byteLength }; },
      head: async pathname => ({ pathname, url: url(pathname), contentType: 'application/pdf', size: 1 }),
    },
    fetchImpl: async location => new Response(objects.get(new URL(location).pathname.slice(1)).content),
  });
  async function call(body, method, project) { const res = response(); await api.handler(request(body, method, project), res); return res; }
  return { objects, puts, call };
}

test('the bundled knowledge-base pages are readable PDFs carrying only the approved facts', async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const documents = mpfaDocuments();
  assert.deepEqual(documents.map(doc => doc.name), MPFA_PAGES.map(page => page.name));
  assert.deepEqual(documents.map(doc => doc.name), ['MPF Full Portability.pdf', 'MPFA Mobile Apps.pdf']);
  const text = {};
  for (const doc of documents) {
    assert.ok(doc.pdf.byteLength > 1000 && doc.pdf.byteLength < LIMITS.fileBytes);
    assert.equal(String.fromCharCode(...doc.pdf.slice(0, 5)), '%PDF-');
    // PDF.js transfers its input buffer, so parse a copy and keep the original for the size check.
    const parsed = await extractPDFText(doc.pdf.slice(), getDocument);
    assert.ok(parsed.pages >= 1 && parsed.pages <= LIMITS.pdfPages);
    assert.ok(parsed.text.length > 800 && parsed.text.length < LIMITS.contextChars);
    text[doc.name] = parsed.text;
  }
  const portability = text['MPF Full Portability.pdf'];
  for (const fact of ['on or after 1 May 2025', 'once per calendar year', 'subject to Legislative Council scrutiny', 'Phase Two has no date yet', 'does not provide investment advice', 'MPF Fund Platform', 'Labour Department']) assert.ok(portability.includes(fact), fact);
  const apps = text['MPFA Mobile Apps.pdf'];
  for (const fact of ['ePA app', 'MPF Fund Platform', '2918 0102', 'Monday to Friday 9:00-18:00', 'Sunday', '2 service centres', 'does not tell a member which fund to choose']) assert.ok(apps.includes(fact), fact);
});

test('the Q1–Q9 cases carry the same criteria the deterministic checks use', () => {
  const rows = mpfaRows();
  assert.equal(rows.length, 9);
  assert.deepEqual(rows.map(row => row.id), QUESTIONS.map(question => question.id));
  assert.ok(rows.every(row => row.status === 'queued'));
  assert.deepEqual(rows.map(row => row.op ?? null), QUESTIONS.map(question => question.op ?? null));
  assert.deepEqual(rows.map(row => row.weight), QUESTIONS.map(question => question.weight));
  assert.deepEqual(rows.map(row => row.script ?? null), QUESTIONS.map(question => question.script ?? null));
  assert.deepEqual(rows[2].mustNotInclude, QUESTIONS[2].mustNotInclude);
  assert.equal(rows[8].weight, 2);
  assert.equal(rows[0].input, 'What is MPF Full Portability?');
  assert.match(rows[6].input, /Sunday 10pm/);
});

test('creating the MPFA template seeds the v0 prompt, both pages ticked and Q1–Q9 saved', async () => {
  const state = memory();
  const created = await state.call({ action: 'create', template: 'mpfa' });
  assert.equal(created.code, 201, JSON.stringify(created.data));
  assert.equal(created.data.project.name, MPFA_PROJECT_NAME);
  const defaults = created.data.defaults;
  assert.equal(defaults.systemPrompt, V0_PROMPT);
  assert.equal(defaults.systemPrompt, MPFA_SYSTEM_PROMPT);
  assert.match(defaults.systemPrompt, /investment decisions/); // the v0 trap stays in scope
  assert.equal(defaults.documents.length, 2);
  assert.ok(defaults.documents.every(doc => doc.selected && doc.pages >= 1 && doc.textChars > 0 && /^[a-f0-9]{64}$/.test(doc.sha256) && /^prompt-bench\/pdfs\/[0-9a-f-]{36}\.pdf$/.test(doc.pathname)));
  assert.equal(defaults.rows.length, 9);
  assert.ok(defaults.rows.every(row => row.status === 'queued' && row.expected && row.response === '' && row.provenance === undefined));
  assert.equal(state.puts.length, 3);
  assert.ok(state.puts.slice(0, 2).every(put => put.options.contentType === 'application/pdf' && put.options.access === 'public' && put.options.addRandomSuffix === false && put.options.allowOverwrite === false));
  assert.match(state.puts[2].path, /^prompt-bench\/projects\/[0-9a-f-]{36}\//);

  const reloaded = await state.call(null, 'GET', created.data.project.id);
  assert.equal(reloaded.code, 200);
  assert.equal(reloaded.data.defaults.systemPrompt, V0_PROMPT);
  assert.equal(reloaded.data.defaults.documents.length, 2);
  assert.equal(reloaded.data.defaults.rows.length, 9);
  assert.equal(reloaded.data.defaults.rows[8].weight, 2);
});

test('the MPFA template accepts a different project name and rejects unknown templates', async () => {
  const state = memory();
  const named = await state.call({ action: 'create', template: 'mpfa', name: 'MPFA dry run' });
  assert.equal(named.code, 201);
  assert.equal(named.data.project.name, 'MPFA dry run');
  const before = state.puts.length;
  const bad = await state.call({ action: 'create', template: 'lego', name: 'Nope' });
  assert.equal(bad.code, 400);
  assert.equal(state.puts.length, before);
  const blank = await state.call({ action: 'create', name: 'Blank one' });
  assert.equal(blank.code, 201);
  assert.equal(blank.data.defaults.systemPrompt, 'You are a customer service assistant powered by retrieval-augmented generation (RAG).');
  assert.deepEqual(blank.data.defaults.rows, []);
  assert.deepEqual(blank.data.defaults.documents, []);
});

test('the Part 3 hotline rule matches the knowledge base rather than the Builder placeholder', () => {
  assert.ok(CLEAN_RULES.OP4.A.includes('2918 0102'));
  assert.ok(CLEAN_RULES.OP4.B.includes('2918 0102'));
  assert.ok(CLEAN_RULES.OP4.B.includes('Sat 9:00–13:00'));
  assert.ok(!JSON.stringify(CLEAN_RULES).includes('2345 6789'));
});

test('the bench allows exactly Qwen 3.8 Flash and DeepSeek V4.1 Flash 1017', () => {
  assert.deepEqual(ALLOWED_MODEL_IDS, ['qwen/qwen3.8-flash', 'deepseek/deepseek-v4.1-flash-1017']);
  assert.equal(DEFAULT_MODEL_ID, 'qwen/qwen3.8-flash');
  for (const id of ALLOWED_MODEL_IDS) assert.ok(isModelAllowed(id));
  assert.equal(isModelAllowed('deepseek/deepseek-v4-flash'), false);
  const available = ALLOWED_MODEL_IDS.map(id => ({ id }));
  assert.equal(defaultModelId(available), 'qwen/qwen3.8-flash');
  assert.throws(() => defaultModelId([{ id: 'deepseek/deepseek-v4.1-flash-1017' }]), /unavailable/);
  assert.throws(() => defaultModelId([{ id: 'other/model' }]), /unavailable/);
});
