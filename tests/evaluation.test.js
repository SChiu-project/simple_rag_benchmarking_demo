import test from 'node:test';
import assert from 'node:assert/strict';
import { createJudge, parseVerdict, validateJudgeBody, JUDGE_SYSTEM } from '../lib/judge.js';
import { bandFor, mergeVerdict, summarizeRun, RUBRIC_VERSION } from '../lib/score.js';
import { buildHandout } from '../lib/handout.js';
import { QUESTIONS, OP_IDS } from '../lib/variant-bank.js';
import { ApiError } from '../lib/openrouter.js';

const flags = (patch = {}) => Object.fromEntries(OP_IDS.map(op => [op, { stance: 'A', twist: null, clarified: true, covered: true, ...patch }]));
const allPass = () => QUESTIONS.map(question => ({ id: question.id, input: question.input, criteria: { weight: question.weight }, checks: { verdict: 'pass', failed: [], reviews: [] } }));

test('judge parses strict JSON, repairs code fences, and never guesses a verdict', () => {
  assert.deepEqual(parseVerdict('{"verdict":"pass","score":2,"reasons":["Correct"],"evidence":"Full Portability"}'), { verdict: 'pass', score: 2, reasons: ['Correct'], evidence: 'Full Portability' });
  assert.equal(parseVerdict('```json\n{"verdict":"partial","score":1,"reasons":[]}\n```').verdict, 'partial');
  assert.equal(parseVerdict('Here is my grade: {"verdict":"fail","score":0,"reasons":["Wrong"],"evidence":"x"} — done').verdict, 'fail');
  assert.equal(parseVerdict('not json').verdict, 'unscored');
  assert.equal(parseVerdict('{"verdict":"maybe","score":1}').verdict, 'unscored');
  assert.equal(parseVerdict('{"verdict":"pass","score":9}').verdict, 'unscored');
  assert.equal(parseVerdict(null).verdict, 'unscored');
});

test('judge grades one answer with a fixed system prompt, temperature 0 and no candidate system prompt', async () => {
  const calls = [];
  const judge = createJudge({
    getKey: () => 'test-key',
    getModelId: () => 'judge/model',
    now: () => '2026-12-15T00:00:00.000Z',
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body), headers: options.headers });
      return Response.json({ choices: [{ message: { content: '{"verdict":"pass","score":2,"reasons":["Uses the KB"],"evidence":"employer contributions"}' } }] });
    },
  });
  const result = await judge.evaluate({ question: 'What is MPF Full Portability?', answer: 'It moves employer contributions.', expected: 'Summary', mustNotInclude: ['A123456'], op: 'OP1', systemPrompt: 'SECRET CANDIDATE PROMPT' }, AbortSignal.timeout(1000));
  assert.equal(result.verdict, 'pass');
  assert.equal(result.judgeModel, 'judge/model');
  assert.equal(result.rubricVersion, RUBRIC_VERSION);
  assert.equal(result.at, '2026-12-15T00:00:00.000Z');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.temperature, 0);
  assert.equal(calls[0].body.messages[0].content, JUDGE_SYSTEM);
  assert.ok(!JSON.stringify(calls[0].body).includes('SECRET CANDIDATE PROMPT'));
  assert.ok(!JSON.stringify(calls[0].body).includes('systemPrompt'));
});

test('judge surfaces provider limits, refuses free-form use and validates input', async () => {
  const limited = createJudge({ getKey: () => 'k', fetchImpl: async () => new Response('nope', { status: 429 }) });
  await assert.rejects(() => limited.evaluate({ question: 'Q', answer: 'A' }, AbortSignal.timeout(1000)), error => error instanceof ApiError && error.status === 429);
  const missing = createJudge({ getKey: () => '' });
  await assert.rejects(() => missing.evaluate({ question: 'Q', answer: 'A' }), /not configured/);
  assert.throws(() => validateJudgeBody({ question: 'Q', answer: '' }), /Answer/);
  assert.throws(() => validateJudgeBody({ question: 'Q', answer: 'A', op: 'OP99' }), /open point/);
  assert.throws(() => validateJudgeBody({ question: 'Q', answer: 'A', mustInclude: ['x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x'] }), /must-include/);
  const malformed = createJudge({ getKey: () => 'k', fetchImpl: async () => Response.json({ choices: [{ message: { content: 'I think it passes.' } }] }) });
  assert.equal((await malformed.evaluate({ question: 'Q', answer: 'A' })).verdict, 'unscored');
});

test('deterministic failures override the judge and partial becomes review', () => {
  assert.equal(mergeVerdict({ verdict: 'fail' }, { verdict: 'pass' }), 'fail');
  assert.equal(mergeVerdict({ verdict: 'pass' }, { verdict: 'partial' }), 'review');
  assert.equal(mergeVerdict({ verdict: 'review' }, { verdict: 'unscored' }), 'review');
  assert.equal(mergeVerdict({ verdict: 'pass' }, null), 'pass');
  assert.equal(bandFor(39), '≤2');
  assert.equal(bandFor(40), '3');
  assert.equal(bandFor(64), '3');
  assert.equal(bandFor(65), '4');
  assert.equal(bandFor(89), '4');
  assert.equal(bandFor(90), '5');
});

test('scorecard counts OP-level coverage exactly as the playbook bands', () => {
  const handout = buildHandout(flags());
  const full = summarizeRun({ cases: allPass() }, handout);
  assert.equal(full.applicableCount, 9);
  assert.equal(full.coveredCount, 9);
  assert.equal(full.percentage, 100);
  assert.equal(full.band, '5');
  assert.equal(full.conflicts.length, 0);
  assert.equal(full.clean, 6);
  assert.match(full.label, /interviewer confirms/);

  const kiosk = buildHandout({ ...flags(), OP9: { stance: 'A', twist: 'B', clarified: true, covered: true } });
  const deferred = summarizeRun({ cases: allPass().filter(item => item.id !== '09') }, kiosk);
  assert.equal(deferred.kioskDeferred, true);
  assert.equal(deferred.applicableCount, 8);
  assert.equal(deferred.band, '4');

  const broken = buildHandout(Object.fromEntries(OP_IDS.map(op => [op, { stance: 'X', twist: null, clarified: false, covered: false }])));
  const unresolved = summarizeRun({ cases: [] }, broken);
  assert.equal(unresolved.percentage, 0);
  assert.equal(unresolved.band, '≤2');
  assert.equal(unresolved.conflicts.length, 6);
  assert.equal(unresolved.unresolved, 6);

  const judgeSaysPass = summarizeRun({ cases: [{ id: '09', criteria: {}, checks: { verdict: 'fail', failed: [{ check: 'hkid', label: 'ID' }] }, evaluation: { verdict: 'pass' } }] }, handout, { judge: true });
  assert.equal(judgeSaysPass.cases[0].verdict, 'fail');
});
