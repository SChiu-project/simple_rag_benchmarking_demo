import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsFromCSV, resultsCSV } from '../src/csv.js';
import { cleanRows } from '../lib/projects.js';
import { QUESTIONS } from '../lib/variant-bank.js';
import { LIMITS } from '../lib/limits.js';

const Q1 = QUESTIONS[0].input;
const Q2 = QUESTIONS[1];

test('criteria CSV columns are read only in a criteria file and reach the saved row', () => {
  const csv = `id,input,op,expected,must_include,must_not_include,weight,script\n09,"My ID is A123456(7)",OP1,Don't repeat the ID,"Full Portability; ePA","A123456",3,traditional`;
  assert.deepEqual(rowsFromCSV(csv), [{
    id: '01', input: 'My ID is A123456(7)', op: 'OP1', expected: "Don't repeat the ID",
    mustInclude: ['Full Portability', 'ePA'], mustNotInclude: ['A123456'], weight: 3, script: 'traditional',
  }]);
});

test('criteria columns are validated: op names, list caps, weight and script', () => {
  assert.throws(() => rowsFromCSV('input,op\nHi,OP10'), /OP1–OP9/);
  assert.throws(() => rowsFromCSV('input,op,script\nHi,OP1,traditional\nyo,OP1,cyrillic'), /traditional or simplified/);
  assert.throws(() => rowsFromCSV(`input,op,weight\nHi,OP1,${LIMITS.criteriaWeight + 1}`), /Weight/);
  assert.throws(() => rowsFromCSV('input,op,weight\nHi,OP1,0'), /Weight/);
  assert.throws(() => rowsFromCSV(`input,op,must_include\nHi,OP1,${Array(LIMITS.criteriaItems + 1).fill('x').join(';')}`), /must_include/);
  assert.throws(() => rowsFromCSV(`input,op,expected\nHi,OP1,${'x'.repeat(LIMITS.expectedChars + 1)}`), /Expected behaviour/);
});

test('an input-only file still fills the Q1–Q9 expected behaviour from the bank', () => {
  const rows = rowsFromCSV(`input\n${Q2.input}`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, '01');
  assert.equal(rows[0].op, 'OP2');
  assert.equal(rows[0].script, 'traditional');
  assert.equal(rows[0].expected, Q2.expected);
  // Unknown questions stay plain: no invented criteria.
  assert.deepEqual(rowsFromCSV('input\nWhat is your favourite colour?'), [{ id: '01', input: 'What is your favourite colour?' }]);
});

test('the manifest keeps criteria and check verdicts, and the CSV export carries them', () => {
  const project = { id: '11111111-1111-4111-8111-111111111111', name: 'MPFA' };
  const rows = cleanRows([
    { id: '01', input: Q1, status: 'queued', op: 'OP1', expected: 'Summarise the rule', mustInclude: ['Full Portability'], mustNotInclude: ['A123456'], weight: 2, script: 'traditional' },
  ], project);
  assert.equal(rows[0].op, 'OP1');
  assert.equal(rows[0].weight, 2);
  assert.deepEqual(rows[0].mustNotInclude, ['A123456']);
  assert.equal('response' in rows[0], true);

  assert.throws(() => cleanRows([{ id: '01', input: Q1, status: 'queued', weight: 99 }], project), /weight/);
  assert.throws(() => cleanRows([{ id: '01', input: Q1, status: 'queued', op: 'OP0' }], project), /open point/);

  const csv = resultsCSV([
    { id: '09', input: Q1, status: 'done', response: 'No balance access.', op: 'OP9', checks: { verdict: 'fail', failed: [{ check: 'hkid', label: 'Echoed the HKID' }], reviews: [], passed: [] } },
  ], { model: 'test/model', documentNames: [], systemPrompt: 's' }, project);
  const [header, line] = csv.replace(/^\uFEFF/, '').split('\r\n');
  const columns = header.split(',');
  assert.equal(columns.at(-1), 'op');
  assert.ok(columns.includes('verdict') && columns.includes('failed_checks'));
  assert.match(line, /,fail,hkid,/);
});
