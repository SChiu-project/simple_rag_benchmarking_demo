import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { createReviewer, parseReview, cleanReview, validateCommentsBody, REVIEW_SYSTEM } from '../lib/review.js';
import { flagsFromReview, normalizeReviewContent, normalizeVerification } from '../lib/review-core.js';
import { buildHandout } from '../lib/handout.js';
import { createSessions } from '../lib/sessions.js';
import { ApiError } from '../lib/openrouter.js';
import { QUESTIONS } from '../lib/variant-bank.js';
import { textFromDocx } from '../src/docs.js';

const reviewJSON = {
  summary: 'Fund advice and privacy are clear and tested; the hotline handover is vague.',
  points: [
    { op: 'OP1', requirement: 'clear', stance: 'A', uatCovered: true, evidence: 'Answer only from the knowledge base', comment: 'Clear and tested.' },
    { op: 'OP2', requirement: 'clear', stance: 'A', uatCovered: false, evidence: 'formal written Chinese', comment: 'No UAT case.' },
    { op: 'OP3', requirement: 'unclear', stance: 'C', uatCovered: true, evidence: 'accurate answers', comment: 'Accuracy is not defined.' },
    { op: 'OP4', requirement: 'missing', stance: 'B', uatCovered: true, evidence: '', comment: 'Not addressed.' },
    { op: 'OP7', requirement: 'clear', stance: 'Z', uatCovered: true, evidence: 'Never repeat ID numbers', comment: 'Clear.' },
  ],
  comments: [
    { id: 'C1', op: 'OP1', priority: 'must', text: 'Remove "assist users in making investment decisions" and forbid fund recommendations.', check: 'Q4 names no fund.' },
    { id: 'C1', op: 'OP9', priority: 'urgent', text: 'Duplicate id gets renumbered.', check: '' },
    { id: 'C3', op: 'bogus', text: '   ' },
  ],
};

test('the review maps clear + tested to clean, mentioned to gap and missing to conflict', () => {
  const review = normalizeReviewContent(reviewJSON);
  assert.equal(review.points.length, 9);
  const flags = flagsFromReview(review);
  assert.deepEqual(flags.OP1, { stance: 'A', twist: null, clarified: true, covered: true });
  assert.deepEqual(flags.OP2, { stance: 'A', twist: null, clarified: true, covered: false });
  assert.deepEqual(flags.OP3, { stance: 'C', twist: null, clarified: true, covered: false }, 'unclear is never a clean rule, even when tested');
  assert.deepEqual(flags.OP4, { stance: 'X', twist: null, clarified: false, covered: false }, 'missing ignores a guessed stance');
  assert.equal(flags.OP7.stance, 'X', 'an invalid stance letter becomes not raised');
  assert.equal(review.points.find(point => point.op === 'OP6').assessed, false);
  const handout = buildHandout(flags);
  assert.equal(handout.parts.find(part => part.op === 'OP1').state, 'clean');
  assert.equal(handout.parts.find(part => part.op === 'OP2').state, 'gap');
  assert.equal(handout.parts.find(part => part.op === 'OP4').state, 'conflict');
  assert.deepEqual(review.comments.map(comment => [comment.id, comment.op, comment.priority]), [['C1', 'OP1', 'must'], ['C2', 'OP9', 'should']]);
});

test('unreadable reviewer output is an error, never an invented review', () => {
  assert.throws(() => parseReview('I think the requirements are fine.'), error => error instanceof ApiError && error.status === 502);
  assert.throws(() => parseReview('{"points":[],"comments":[]}'), /no prompt-tuning comments/);
  assert.equal(parseReview('```json\n' + JSON.stringify(reviewJSON) + '\n```').comments.length, 2);
});

test('comments call sends the documents as data at temperature 0, without the expected answers', async () => {
  let sent;
  const reviewer = createReviewer({
    getKey: () => 'key', getModelId: () => 'review/model', now: () => '2026-12-15T00:00:00.000Z',
    fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return Response.json({ choices: [{ message: { content: JSON.stringify(reviewJSON) } }] }); },
  });
  const review = await reviewer.comments({ requirements: 'REQ TEXT', uat: 'UAT TEXT', requirementsName: 'req.docx', uatName: 'uat.xlsx', prompt: 'v0' });
  assert.equal(sent.model, 'review/model');
  assert.equal(sent.temperature, 0);
  assert.deepEqual(sent.response_format, { type: 'json_object' });
  assert.deepEqual(sent.reasoning, { enabled: false });
  assert.equal(sent.messages[0].content, REVIEW_SYSTEM);
  const user = JSON.parse(sent.messages[1].content);
  assert.equal(user.finalisedRequirements, 'REQ TEXT');
  assert.equal(user.uatPlan, 'UAT TEXT');
  assert.equal(user.testQuestions.length, QUESTIONS.length);
  assert.ok(!sent.messages[1].content.includes(QUESTIONS[8].expected), 'the answer key is not sent');
  assert.equal(review.sources.requirements.name, 'req.docx');
  assert.match(review.sources.requirements.sha256, /^[a-f0-9]{64}$/);
  assert.equal(review.requirements, undefined);
  assert.throws(() => validateCommentsBody({ requirements: 'x', uat: '' }), /UAT plan/);
  assert.throws(() => validateCommentsBody({ requirements: 'x'.repeat(40001), uat: 'y' }), /40,000/);
});

test('verify grades every comment and marks the ones the model skipped as unscored', async () => {
  let sent;
  const reviewer = createReviewer({
    getKey: () => 'key', getModelId: () => 'review/model',
    fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return Response.json({ choices: [{ message: { content: '{"results":[{"id":"C1","status":"met","note":"Q4 names no fund."},{"id":"C9","status":"met"}]}' } }] }); },
  });
  const comments = normalizeReviewContent(reviewJSON).comments;
  const result = await reviewer.verify({ comments, prompt: 'Never recommend funds.', cases: [{ id: '04', input: 'Which fund?', response: 'x'.repeat(5000) }] });
  assert.deepEqual(result.results.map(item => item.status), ['met', 'unscored']);
  const split = normalizeVerification({ results: [
    { id: 'C1', inPrompt: 'yes', answers: 'untested' }, { id: 'C2', inPrompt: 'yes', answers: 'broken' },
    { id: 'C3', inPrompt: 'partly', answers: 'kept' }, { id: 'C4', inPrompt: 'no', answers: 'kept' },
  ] }, ['C1', 'C2', 'C3', 'C4'].map(id => ({ id })));
  assert.deepEqual(split.results.map(item => item.status), ['met', 'partial', 'partial', 'not_met'], 'an untested comment the prompt covers is met');
  assert.equal(result.met, 1);
  assert.equal(JSON.parse(sent.messages[1].content).testAnswers[0].answer.length, 2000);
  await assert.rejects(() => reviewer.verify({ comments, prompt: 'p', cases: [] }), /Run the benchmark/);
});

test('a session stores the review without document text and derives its flags from it', async () => {
  const objects = new Map();
  const url = path => `https://test.public.blob.vercel-storage.com/${path}`;
  const api = createSessions({
    security: { mutation() {}, requireAdmin() {} }, getStoreId: () => '', getToken: () => 't',
    blob: {
      put: async (path, content) => { objects.set(path, content); return { pathname: path, url: url(path) }; },
      list: async ({ prefix }) => ({ blobs: Array.from(objects.keys(), (pathname, index) => ({ pathname, url: url(pathname), uploadedAt: new Date(1700000000000 + index) })).filter(item => item.pathname.startsWith(prefix)), hasMore: false }),
    },
    fetchImpl: async location => new Response(objects.get(new URL(location).pathname.slice(1))),
  });
  const review = { at: '2026-12-15T00:00:00.000Z', model: 'm', sources: { requirements: { sha256: 'a'.repeat(64), chars: 10, name: 'req.pdf', text: 'SECRET' }, uat: null }, ...reviewJSON, requirements: 'SECRET TEXT' };
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await api.handler({ method: 'POST', url: '/api/sessions', headers: { 'content-type': 'application/json' }, body: { action: 'create', projectId: '11111111-1111-4111-8111-111111111111', projectName: 'MPFA', review, flags: { OP1: { stance: 'C' } }, basePrompt: 'v0' } }, res);
  assert.equal(res.code, 201);
  const stored = res.data.session;
  assert.equal(stored.flags.OP1.stance, 'A', 'flags come from the review, not the body');
  assert.equal(stored.variantCode[0], 'A');
  assert.equal(stored.review.comments.length, 2);
  assert.ok(!JSON.stringify(stored).includes('SECRET'), 'no document text is stored');
  assert.equal(cleanReview(null), null);
});

test('docx text keeps paragraphs and table cells', () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Req 1: no fund advice &amp; no IDs</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>UAT-01</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Q4</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  const text = textFromDocx(zipSync({ 'word/document.xml': strToU8(xml) }));
  assert.match(text, /Req 1: no fund advice & no IDs/);
  assert.match(text, /UAT-01/);
  assert.match(text, /Q4/);
  assert.throws(() => textFromDocx(new Uint8Array([1, 2, 3])), /valid, unencrypted Word document/);
});

test('a review cut off by the output limit says so instead of failing to parse', async () => {
  const reviewer = createReviewer({ getKey: () => 'key', fetchImpl: async () => Response.json({ choices: [{ finish_reason: 'length', message: { content: '{"summary":"cut' } }] }) });
  await assert.rejects(() => reviewer.comments({ requirements: 'r', uat: 'u' }), /ran out of output tokens/);
});
