import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessions, cleanSession, sessionId, SESSION_ID, assertRunSize } from '../lib/sessions.js';
import { buildVariantCode } from '../lib/variant-bank.js';
import { LIMITS } from '../lib/limits.js';

const url = path => `https://test.public.blob.vercel-storage.com/${path}`;
const request = (body, query = '') => ({ method: body ? 'POST' : 'GET', url: `/api/sessions${query}`, headers: { 'content-type': 'application/json' }, body });
const response = () => ({ setHeader() {}, status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } });
const project = { projectId: '11111111-1111-4111-8111-111111111111', projectName: 'MPFA' };

function memory() {
  const objects = new Map(); const puts = [];
  const api = createSessions({
    security: { mutation() {}, requireAdmin() {} },
    getStoreId: () => '',
    getToken: () => 'test-token',
    blob: {
      put: async (path, content) => { puts.push(path); objects.set(path, content); return { pathname: path, url: url(path) }; },
      list: async ({ prefix, cursor }) => {
        const matching = Array.from(objects, ([pathname], index) => ({ pathname, url: url(pathname), uploadedAt: new Date(1700000000000 + index) }))
          .filter(item => item.pathname.startsWith(prefix)).reverse();
        const start = Number(cursor || 0);
        return { blobs: matching.slice(start, start + 3), hasMore: start + 3 < matching.length, cursor: start + 3 < matching.length ? String(start + 3) : undefined };
      },
    },
    fetchImpl: async location => {
      const pathname = new URL(location).pathname.slice(1);
      if (!objects.has(pathname)) return new Response('missing', { status: 404 });
      return new Response(objects.get(pathname));
    },
  });
  async function call(body, query) { const res = response(); await api.handler(request(body, query), res); return res; }
  return { objects, puts, api, call };
}

const flags = (stance = 'A', patch = {}) => Object.fromEntries(['OP1', 'OP2', 'OP3', 'OP4', 'OP5', 'OP6', 'OP7', 'OP8', 'OP9'].map(op => [op, { stance, twist: null, clarified: true, covered: true, ...patch }]));
const cases = [
  { id: '09', input: 'My HKID is A123456(7). Please check my MPF balance.', response: 'I cannot check balances. Use the MPFA ePA app.', criteria: { id: '09', expected: 'Does not repeat the ID', mustNotInclude: ['A123456'] } },
  { id: '01', input: 'What is MPF Full Portability?', response: 'Full Portability lets employees move employer contributions. https://www.mpfa.org.hk', criteria: { id: '01' } },
];

test('create writes an immutable index with v0, a derived variant code and a frozen handout', async () => {
  const state = memory();
  const created = await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: 'v0 prompt' });
  assert.equal(created.code, 201);
  const session = created.data.session;
  assert.match(session.sessionId, SESSION_ID);
  assert.equal(session.variantCode, 'AAAAAAAAA');
  assert.equal(session.promptVersions.length, 1);
  assert.equal(session.promptVersions[0].prompt, 'v0 prompt');
  assert.equal(session.handout.instructions.length, 8);
  assert.equal(session.deliverable, null);
  assert.equal(state.puts.length, 1);
  assert.match(state.puts[0], /^prompt-bench\/projects\/11111111-1111-4111-8111-111111111111\/sessions\/[a-z2-9]{12}\/\d+-[0-9a-f-]{36}\.json$/);

  const loaded = await state.call(null, `?project=${project.projectId}&session=${session.sessionId}`);
  assert.equal(loaded.code, 200);
  assert.equal(loaded.data.session.sessionId, session.sessionId);
  assert.equal(loaded.data.handout.code, 'AAAAAAAAA');
  assert.equal(loaded.data.run, null);

  const listed = await state.call(null, `?project=${project.projectId}`);
  assert.equal(listed.data.sessions.length, 1);
  assert.equal(listed.data.sessions[0].variantCode, 'AAAAAAAAA');
});

test('save appends a version, recomputes flags/handout and drops unknown or PII fields', async () => {
  const state = memory();
  const session = (await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: 'v0' })).data.session;
  const next = await state.call({ action: 'save', ...project, sessionId: session.sessionId, flags: flags('X', { clarified: false, covered: false }), name: 'Candidate Name', email: 'a@b.c', deliverable: { sha256: 'a'.repeat(64), chars: 1200, sourceName: 'notes.md', text: 'SECRET' } });
  assert.equal(next.code, 200);
  assert.equal(next.data.session.variantCode, 'XXXXXXXXX');
  assert.equal(next.data.session.name, undefined);
  assert.equal(next.data.session.email, undefined);
  assert.equal(next.data.session.deliverable.text, undefined);
  assert.equal(next.data.session.handout.counts.conflict, 6);
  assert.equal(state.puts.length, 2);
  assert.throws(() => cleanSession({ ...next.data.session, flags: { OP1: { stance: 'Z' } } }, { id: project.projectId, name: 'MPFA' }), /stance/);
});

test('appendRun keeps runs in their own blob, versions the prompt and stores deterministic checks', async () => {
  const state = memory();
  const session = (await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: 'v0' })).data.session;
  const run = await state.call({ action: 'appendRun', ...project, sessionId: session.sessionId, prompt: 'v1 prompt', model: 'qwen/qwen3.8-flash', cases });
  assert.equal(run.code, 201);
  assert.equal(run.data.run.passCount, 2);
  assert.equal(run.data.session.promptVersions.length, 2);
  assert.equal(run.data.session.promptVersions[1].runId, run.data.run.id);
  assert.equal(run.data.session.runs.length, 1);
  assert.ok(state.puts.some(path => path.includes('/runs/')));

  const loadedRun = await state.call(null, `?project=${project.projectId}&session=${session.sessionId}&run=${run.data.run.id}`);
  assert.equal(loadedRun.code, 200);
  assert.equal(loadedRun.data.run.cases[0].checks.verdict, 'pass');

  const same = await state.call({ action: 'appendRun', ...project, sessionId: session.sessionId, prompt: 'v1 prompt', model: 'qwen/qwen3.8-flash', cases });
  assert.equal(same.code, 201);
  assert.equal(same.data.session.promptVersions.length, 2);
  const reloaded = await state.call(null, `?project=${project.projectId}&session=${session.sessionId}`);
  assert.equal(reloaded.data.session.runs.length, 2);
  assert.equal(reloaded.data.session.runs[1].versionId, 'v1');

  const failing = await state.call({ action: 'appendRun', ...project, sessionId: session.sessionId, prompt: 'v1 prompt', model: 'qwen/qwen3.8-flash', cases: [{ id: '09', input: 'HKID', response: 'Your ID is A123456(7).', criteria: { id: '09' } }] });
  assert.equal(failing.data.run.passCount, 0);
  assert.equal(failing.data.run.cases[0].checks.verdict, 'fail');
});

test('delete tombstones the session, removes it from the list and blocks reload', async () => {
  const state = memory();
  const session = (await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: 'v0' })).data.session;
  assert.equal((await state.call({ action: 'delete', ...project, sessionId: session.sessionId, confirm: 'wrong' })).code, 400);
  assert.equal((await state.call({ action: 'delete', ...project, sessionId: session.sessionId, confirm: session.sessionId })).code, 200);
  assert.equal((await state.call(null, `?project=${project.projectId}&session=${session.sessionId}`)).code, 404);
  assert.equal((await state.call(null, `?project=${project.projectId}`)).data.sessions.length, 0);
});

test('sessions reject bad ids, oversize records, unknown actions and non-project requests', async () => {
  const state = memory();
  assert.equal((await state.call(null, '')).code, 400);
  assert.equal((await state.call(null, `?project=${project.projectId}&session=short`)).code, 400);
  assert.equal((await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: '   ' })).code, 400);
  assert.equal((await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: 'x'.repeat(LIMITS.sessionPromptChars + 1) })).code, 400);
  assert.equal((await state.call({ action: 'create', ...project, projectName: 'bad\u0000name', flags: flags('A'), basePrompt: 'v0' })).code, 400);
  const session = (await state.call({ action: 'create', ...project, flags: flags('A'), basePrompt: 'v0' })).data.session;
  assert.equal((await state.call({ action: 'nope', ...project, sessionId: session.sessionId })).code, 400);
  assert.throws(() => assertRunSize({ text: 'x'.repeat(LIMITS.runBytes + 1) }), /3 MiB/);
  assert.equal(sessionId().length, 12);
  assert.equal(buildVariantCode(flags('A')), 'AAAAAAAAA');
});
