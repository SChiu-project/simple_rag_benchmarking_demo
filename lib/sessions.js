import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { head, list, put } from '@vercel/blob';
import { auth, apiFailure, jsonBody } from './auth.js';
import { ApiError } from './openrouter.js';
import { LIMITS, utf8Bytes } from './limits.js';
import { PROJECT_ID, projectName } from './projects.js';
import { normalizeFlags, buildHandout } from './handout.js';
import { VARIANT_CODE, buildVariantCode } from './variant-bank.js';
import { runChecks } from './checks.js';
import { FINISH_REASONS } from './result-metadata.js';
import { cleanReview } from './review.js';
import { flagsFromReview } from './review-core.js';

// Opaque, name-free session identifier: 12 characters of an unambiguous alphabet.
export const SESSION_ID = /^[a-hj-km-np-z2-9]{12}$/;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const SESSIONS_ROOT = 'prompt-bench/projects/';
const DELETED_ROOT = 'prompt-bench/deleted-sessions/';
export const RUN_ID = /^[0-9a-f-]{36}$/;

const SHA256 = /^[a-f0-9]{64}$/;
const OP_CODE = /^(?:OP[1-9]|F[1-3])$/;
const ISO = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function sessionId() {
  return Array.from(randomBytes(12), byte => ALPHABET[byte % ALPHABET.length]).join('');
}

export function hashPrompt(prompt) { return createHash('sha256').update(prompt).digest('hex'); }

function sessionPrefix(projectId) { return `${SESSIONS_ROOT}${projectId}/sessions/`; }
const INDEX_PATH = /^prompt-bench\/projects\/([^/]+)\/sessions\/([a-hj-km-np-z2-9]{12})\/\d{1,16}-[0-9a-f-]{36}\.json$/;
const RUN_PATH = /^prompt-bench\/projects\/([^/]+)\/sessions\/([a-hj-km-np-z2-9]{12})\/runs\/\d{1,16}-([0-9a-f-]{36})\.json$/;
const DELETED_PATH = /^prompt-bench\/deleted-sessions\/([^/]+)\/([a-hj-km-np-z2-9]{12})\.json$/;

function versionPath(projectId, id) { return `${sessionPrefix(projectId)}${id}/`; }
// Monotonic per instance: two writes in the same millisecond must still order, because
// "latest wins" is decided by upload time and then by pathname.
let lastStamp = 0;
const stamp = () => { const now = Date.now(); lastStamp = now > lastStamp ? now : lastStamp + 1; return lastStamp; };

function text(value, maximum, label, required = false) {
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) throw new ApiError(400, `Invalid ${label}.`);
  return value;
}
function integer(value, minimum, maximum, label) {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < minimum || value > maximum) throw new ApiError(400, `Invalid ${label}.`);
  return value;
}
function stringList(value, maximum, itemMaximum, label) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > maximum) throw new ApiError(400, `Invalid ${label}.`);
  return value.map(item => text(item, itemMaximum, label, true));
}

function cleanUsage(usage) {
  if (usage == null) return null;
  if (typeof usage !== 'object' || Array.isArray(usage)) throw new ApiError(400, 'Invalid token usage.');
  return Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens'].map(key => {
    const value = usage[key];
    if (value != null && (!Number.isFinite(value) || value < 0)) throw new ApiError(400, 'Invalid token usage.');
    return [key, value ?? null];
  }));
}

function cleanCriteria(criteria = {}) {
  if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) throw new ApiError(400, 'Invalid case criteria.');
  if (criteria.op != null && !OP_CODE.test(criteria.op)) throw new ApiError(400, 'Invalid case open point.');
  let weight = 1;
  if (criteria.weight != null) {
    if (!Number.isInteger(criteria.weight) || criteria.weight < 1 || criteria.weight > LIMITS.criteriaWeight) throw new ApiError(400, 'Invalid case weight.');
    weight = criteria.weight;
  }
  return {
    id: criteria.id == null ? null : text(criteria.id, 80, 'case ID'),
    op: criteria.op ?? null,
    expected: text(criteria.expected ?? '', LIMITS.expectedChars, 'expected behaviour'),
    mustInclude: stringList(criteria.mustInclude, LIMITS.criteriaItems, LIMITS.criteriaItemChars, 'must-include list'),
    mustNotInclude: stringList(criteria.mustNotInclude, LIMITS.criteriaItems, LIMITS.criteriaItemChars, 'must-not-include list'),
    weight,
    script: ['traditional', 'simplified'].includes(criteria.script) ? criteria.script : null,
  };
}

function cleanCase(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Invalid case result.');
  const criteria = cleanCriteria(value.criteria ?? {});
  const response = text(value.response ?? '', LIMITS.responseChars, 'response');
  const error = text(value.error ?? '', LIMITS.errorChars, 'error');
  const truncated = value.truncated === true;
  const checked = runChecks({ criteria, response, truncated, error, requireLink: value.requireLink === true, requireDisclaimer: value.requireDisclaimer === true });
  const finishReason = FINISH_REASONS.includes(value.finishReason) ? value.finishReason : null;
  return {
    id: text(value.id, 80, 'case ID', true),
    input: text(value.input ?? '', LIMITS.questionChars, 'question'),
    status: response ? 'done' : error ? 'error' : 'queued',
    response, error,
    elapsedMs: integer(value.elapsedMs, 0, 3600000, 'elapsed time'),
    usage: cleanUsage(value.usage),
    truncated,
    finishReason,
    criteria,
    checks: checked,
  };
}

function cleanRun(body, sessionIdValue, project, at) {
  const cases = Array.isArray(body.cases) ? body.cases : null;
  if (!cases || cases.length > LIMITS.cases) throw new ApiError(400, 'A run stores 1–50 cases.');
  const cleaned = cases.map(cleanCase);
  if (new Set(cleaned.map(item => item.id)).size !== cleaned.length) throw new ApiError(400, 'Case IDs must be unique within a run.');
  return {
    version: 1,
    id: randomUUID(),
    sessionId: sessionIdValue,
    projectId: project.id,
    at,
    model: text(body.model ?? '', 200, 'run model'),
    cases: cleaned,
    caseCount: cleaned.length,
    passCount: cleaned.filter(item => item.checks.verdict === 'pass').length,
    failCount: cleaned.filter(item => item.checks.verdict === 'fail').length,
  };
}

function cleanVersion(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Invalid prompt version.');
  return {
    id: text(value.id, 40, 'prompt version ID', true),
    at: text(value.at, 40, 'prompt version date', true),
    prompt: text(value.prompt, LIMITS.sessionPromptChars, 'prompt version text', true),
    promptHash: text(value.promptHash, 64, 'prompt hash', true),
    runId: value.runId == null ? null : text(value.runId, 64, 'prompt run ID'),
  };
}

function cleanSummary(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Invalid run summary.');
  return {
    id: text(value.id, 64, 'run ID', true),
    at: text(value.at, 40, 'run date', true),
    versionId: value.versionId == null ? null : text(value.versionId, 40, 'run version ID'),
    model: text(value.model ?? '', 200, 'run model'),
    caseCount: integer(value.caseCount, 0, LIMITS.cases, 'run case count') ?? 0,
    passCount: integer(value.passCount, 0, LIMITS.cases, 'run pass count') ?? 0,
    failCount: integer(value.failCount, 0, LIMITS.cases, 'run fail count') ?? 0,
  };
}

// Strict allow-list: a session can never carry a candidate name, resume, phone or the
// raw text of a deliverable. Only the hash and size are kept.
export function cleanSession(value, project, previous = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Invalid session.');
  if (!SESSION_ID.test(value.sessionId || '')) throw new ApiError(400, 'Invalid session ID.');
  // With an LLM review the flags are derived from it: nobody picks stances by hand.
  const review = cleanReview(value.review ?? null);
  const flags = normalizeFlags(review ? flagsFromReview(review) : value.flags);
  const code = buildVariantCode(flags);
  if (value.variantCode != null && value.variantCode !== code) throw new ApiError(400, 'The variant code does not match the open-point stances.');
  const handout = buildHandout(flags);
  const promptVersions = Array.isArray(value.promptVersions) ? value.promptVersions.map(cleanVersion) : [];
  if (promptVersions.length > LIMITS.sessionPromptVersions) throw new ApiError(400, `Keep at most ${LIMITS.sessionPromptVersions} prompt versions in a session.`);
  const runs = Array.isArray(value.runs) ? value.runs.map(cleanSummary) : [];
  if (runs.length > LIMITS.sessionRuns) throw new ApiError(400, `Keep at most ${LIMITS.sessionRuns} runs in a session.`);
  const deliverable = value.deliverable == null ? null : {
    sha256: text(value.deliverable.sha256, 64, 'deliverable hash', true),
    chars: integer(value.deliverable.chars, 0, 5000000, 'deliverable size') ?? 0,
    sourceName: value.deliverable.sourceName == null ? null : text(value.deliverable.sourceName, 255, 'deliverable name'),
  };
  if (deliverable && !SHA256.test(deliverable.sha256)) throw new ApiError(400, 'Invalid deliverable hash.');
  const createdAt = ISO(value.createdAt) ? value.createdAt : new Date().toISOString();
  const updatedAt = ISO(value.updatedAt) ? value.updatedAt : new Date().toISOString();
  const record = {
    version: 1,
    sessionId: value.sessionId,
    projectId: project.id,
    projectName: project.name,
    variantCode: code,
    flags,
    handout: {
      code: handout.code,
      instructions: handout.instructions.map(line => ({ op: line.op, state: line.state, text: line.text })),
      counts: handout.counts,
    },
    deliverable,
    review,
    promptVersions,
    runs,
    rubricVersion: text(value.rubricVersion ?? 'checks-v1', 40, 'rubric version'),
    createdAt, updatedAt,
  };
  assertSessionSize(record);
  if (previous && record.createdAt !== previous.createdAt) throw new ApiError(400, 'A session cannot change its creation date.');
  return record;
}

export function assertSessionSize(value) {
  if (utf8Bytes(JSON.stringify(value)) > LIMITS.sessionIndexBytes) throw new ApiError(413, 'The session record is too large. Start a new session or remove prompt versions.');
}
export function assertRunSize(value) {
  if (utf8Bytes(JSON.stringify(value)) > LIMITS.runBytes) throw new ApiError(413, 'This run is too large to store (3 MiB).');
}

export function createSessions({
  blob = { list, put, head },
  security = auth,
  fetchImpl = fetch,
  now = () => new Date().toISOString(),
  getToken = () => process.env.BLOB_READ_WRITE_TOKEN,
  getStoreId = () => process.env.BLOB_STORE_ID,
} = {}) {
  function configured() { return Boolean(getStoreId()?.trim() || getToken()?.trim()); }
  function authOptions() {
    const storeId = getStoreId()?.trim();
    if (storeId) return { storeId };
    const token = getToken()?.trim();
    if (token) return { token };
    throw new ApiError(503, 'Session storage is not configured. Connect a public Vercel Blob store.');
  }
  async function fetchJSON(url, maxBytes, signal) {
    const response = await fetchImpl(url, { redirect: 'error', cache: 'no-store', signal });
    if (!response.ok) throw new ApiError(502, 'A saved session could not be downloaded.');
    if (Number(response.headers.get('content-length')) > maxBytes) throw new ApiError(413, 'A saved session exceeds the size limit.');
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) throw new ApiError(413, 'A saved session exceeds the size limit.');
    return JSON.parse(new TextDecoder().decode(buffer));
  }
  async function scan(prefix, signal) {
    const items = []; let cursor; let pages = 0;
    do {
      if (++pages > 20) throw new ApiError(503, 'Session storage has too many listing pages. Archive old sessions.');
      const page = await blob.list({ prefix, ...authOptions(), limit: 1000, cursor, abortSignal: signal });
      items.push(...page.blobs);
      if (page.hasMore && (!page.cursor || page.cursor === cursor)) throw new Error('Invalid Blob pagination.');
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return items;
  }
  function newer(item, previous) {
    if (!previous) return true;
    const left = new Date(item.uploadedAt).getTime();
    const right = new Date(previous.uploadedAt).getTime();
    return left > right || left === right && item.pathname > previous.pathname;
  }
  async function latestIndexes(projectId, signal) {
    const deleted = new Set();
    for (const item of await scan(`${DELETED_ROOT}${projectId}/`, signal)) {
      const match = DELETED_PATH.exec(item.pathname);
      if (match && match[1] === projectId) deleted.add(match[2]);
    }
    const latest = new Map();
    for (const item of await scan(sessionPrefix(projectId), signal)) {
      const match = INDEX_PATH.exec(item.pathname);
      if (!match || match[1] !== projectId || deleted.has(match[2])) continue;
      if (!Number.isFinite(new Date(item.uploadedAt).getTime())) throw new Error('Invalid session upload date.');
      const current = latest.get(match[2]);
      if (newer(item, current)) latest.set(match[2], item);
    }
    if (latest.size > LIMITS.sessionsPerProject) throw new ApiError(503, 'Session storage exceeds the per-project limit. Archive old sessions.');
    return latest;
  }
  async function loadIndex(projectId, id, signal) {
    const latest = await latestIndexes(projectId, signal);
    const item = latest.get(id);
    if (!item) throw new ApiError(404, 'Session not found or deleted.');
    const raw = await fetchJSON(item.url, LIMITS.sessionIndexBytes, signal);
    return cleanSession(raw, { id: projectId, name: raw?.projectName }, null);
  }
  async function commitIndex(record, signal) {
    assertSessionSize(record);
    await blob.put(`${versionPath(record.projectId, record.sessionId)}${stamp()}-${randomUUID()}.json`, JSON.stringify(record), { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false, ...authOptions(), abortSignal: signal });
  }
  async function commitRun(run, signal) {
    assertRunSize(run);
    await blob.put(`${versionPath(run.projectId, run.sessionId)}runs/${stamp()}-${run.id}.json`, JSON.stringify(run), { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false, ...authOptions(), abortSignal: signal });
  }
  async function loadRun(projectId, id, runId, signal) {
    const prefix = `${versionPath(projectId, id)}runs/`;
    const item = (await scan(prefix, signal))
      .filter(entry => { const match = RUN_PATH.exec(entry.pathname); return match && match[3] === runId; })
      .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))[0];
    if (!item) throw new ApiError(404, 'Run not found.');
    const raw = await fetchJSON(item.url, LIMITS.runBytes, signal);
    if (raw?.id !== runId) throw new ApiError(502, 'The saved run does not match its storage path.');
    return raw;
  }

  async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'POST'].includes(req.method)) { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Use GET or POST.' }); }
    const signal = AbortSignal.timeout(55000);
    const url = new URL(req.url || '/', 'http://localhost');
    try {
      if (req.method === 'GET') {
        if (!configured()) return res.status(200).json({ configured: false, sessions: [], session: null });
        const projectId = url.searchParams.get('project');
        if (!PROJECT_ID.test(projectId || '')) throw new ApiError(400, 'Select a project to list its sessions.');
        const id = url.searchParams.get('session');
        if (id == null) {
          const sessions = [];
          const latest = await latestIndexes(projectId, signal);
          for (const [sessionIdValue, item] of latest) {
            const raw = await fetchJSON(item.url, LIMITS.sessionIndexBytes, signal).catch(() => null);
            if (!raw) continue;
            sessions.push({ sessionId: sessionIdValue, projectId, variantCode: raw.variantCode, createdAt: raw.createdAt, updatedAt: raw.updatedAt, runs: Array.isArray(raw.runs) ? raw.runs.length : 0 });
          }
          sessions.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
          return res.status(200).json({ configured: true, sessions });
        }
        if (!SESSION_ID.test(id)) throw new ApiError(400, 'Invalid session ID.');
        const record = await loadIndex(projectId, id, signal);
        const handout = buildHandout(record.flags);
        const runId = url.searchParams.get('run');
        let run = null;
        if (runId != null) {
          if (!RUN_ID.test(runId)) throw new ApiError(400, 'Invalid run ID.');
          run = await loadRun(projectId, id, runId, signal);
        }
        return res.status(200).json({ configured: true, session: record, handout, run });
      }

      security.mutation(req);
      security.requireAdmin(req);
      const body = jsonBody(req, LIMITS.runBytes + 1024 * 1024);
      if (!PROJECT_ID.test(body.projectId || '')) throw new ApiError(400, 'Select a valid project.');
      const project = { id: body.projectId, name: projectName(body.projectName ?? body.name) };
      const action = body.action;

      if (action === 'create') {
        if (!configured()) throw new ApiError(503, 'Session storage is not configured.');
        const review = cleanReview(body.review ?? null);
        const flags = normalizeFlags(review ? flagsFromReview(review) : body.flags ?? {});
        const basePrompt = text(body.basePrompt ?? '', LIMITS.sessionPromptChars, 'base prompt', true);
        const record = cleanSession({
          version: 1,
          sessionId: sessionId(),
          flags,
          review,
          variantCode: buildVariantCode(flags),
          promptVersions: [{ id: 'v0', at: now(), prompt: basePrompt, promptHash: hashPrompt(basePrompt), runId: null }],
          runs: [],
          rubricVersion: 'checks-v1',
          createdAt: now(), updatedAt: now(),
        }, project, null);
        await commitIndex(record, signal);
        return res.status(201).json({ session: record, handout: buildHandout(record.flags) });
      }

      if (!SESSION_ID.test(body.sessionId || '')) throw new ApiError(400, 'Select a valid session.');
      const previous = await loadIndex(project.id, body.sessionId, signal);

      if (action === 'delete') {
        if (body.confirm !== previous.sessionId) throw new ApiError(400, 'The session ID confirmation does not match.');
        await blob.put(`${DELETED_ROOT}${project.id}/${previous.sessionId}.json`, JSON.stringify({ version: 1, projectId: project.id, sessionId: previous.sessionId, deletedAt: now() }), { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false, ...authOptions(), abortSignal: signal });
        return res.status(200).json({ deleted: previous.sessionId });
      }

      if (action === 'save') {
        const record = cleanSession({
          ...previous,
          flags: body.flags ?? previous.flags,
          review: body.review === undefined ? previous.review : body.review,
          variantCode: body.variantCode ?? undefined,
          deliverable: body.deliverable === undefined ? previous.deliverable : body.deliverable,
          updatedAt: now(),
        }, project, previous);
        await commitIndex(record, signal);
        return res.status(200).json({ session: record, handout: buildHandout(record.flags) });
      }

      if (action === 'appendRun') {
        if (previous.runs.length >= LIMITS.sessionRuns) throw new ApiError(400, `This session already has ${LIMITS.sessionRuns} runs. Start a new session.`);
        const prompt = text(body.prompt ?? '', LIMITS.sessionPromptChars, 'prompt', true);
        const run = cleanRun(body, previous.sessionId, project, now());
        const hash = hashPrompt(prompt);
        let versions = previous.promptVersions.slice();
        let version = versions.find(item => item.promptHash === hash) ?? null;
        if (!version) {
          if (versions.length >= LIMITS.sessionPromptVersions) throw new ApiError(400, `Limit of ${LIMITS.sessionPromptVersions} prompt versions reached. Re-run an earlier version or start a new session.`);
          version = { id: `v${versions.length}`, at: now(), prompt, promptHash: hash, runId: run.id };
          versions = [...versions, version];
        } else {
          version = { ...version, runId: run.id, at: version.at };
          versions = versions.map(item => item.id === version.id ? version : item);
        }
        const record = cleanSession({
          ...previous,
          promptVersions: versions,
          runs: [...previous.runs, { id: run.id, at: run.at, versionId: version.id, model: run.model, caseCount: run.caseCount, passCount: run.passCount, failCount: run.failCount }],
          updatedAt: now(),
        }, project, previous);
        await commitRun(run, signal);
        await commitIndex(record, signal);
        return res.status(201).json({ session: record, run, handout: buildHandout(record.flags) });
      }

      throw new ApiError(400, 'Choose create, save, appendRun or delete.');
    } catch (error) {
      if (error instanceof SyntaxError) return apiFailure(res, new ApiError(502, 'A saved session is not valid JSON.'), 'Session storage returned an invalid record.');
      return apiFailure(res, error, 'The session request could not be completed.');
    }
  }

  return { handler, loadIndex, loadRun };
}
export const sessions = createSessions();
