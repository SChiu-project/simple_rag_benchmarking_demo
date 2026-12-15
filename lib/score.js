import { OP_IDS, OP_META, PART3_OPS, QUESTIONS, QUESTION_BY_ID, CLEAN, CONFLICT, GAP } from './variant-bank.js';

export const RUBRIC_VERSION = 'rubric-v1';
export const SUGGESTED = 'Suggested — interviewer confirms';

export function bandFor(percentage) {
  if (!Number.isFinite(percentage) || percentage < 40) return '≤2';
  if (percentage < 65) return '3';
  if (percentage < 90) return '4';
  return '5';
}

// Deterministic failures always win. An `unscored` judge never invents a verdict.
export function mergeVerdict(checks, evaluation) {
  if (checks?.verdict === 'fail') return 'fail';
  if (!evaluation || evaluation.verdict === 'unscored') return checks?.verdict ?? 'unscored';
  if (evaluation.verdict === 'fail') return 'fail';
  if (evaluation.verdict === 'partial') return 'review';
  if (checks?.verdict === 'review') return 'review';
  return 'pass';
}

export function summarizeRun(run, handout, { judge = false } = {}) {
  const parts = handout?.parts ?? [];
  const stance = op => parts.find(part => part.op === op)?.stance ?? 'X';
  const state = op => parts.find(part => part.op === op)?.state ?? null;
  // OP9 stance B (widget first, kiosk in phase 2) removes the kiosk point from the count.
  const kioskDeferred = stance('OP9') === 'B';
  const applicable = OP_IDS.filter(op => OP_META[op] && !(kioskDeferred && op === 'OP5'));

  const cases = (run?.cases ?? []).map(item => {
    const verdict = judge ? mergeVerdict(item.checks, item.evaluation) : item.checks?.verdict ?? 'unscored';
    return { id: item.id, verdict, checks: item.checks ?? null, evaluation: item.evaluation ?? null, weight: item.criteria?.weight ?? QUESTION_BY_ID[item.id]?.weight ?? 1 };
  });
  const passCount = cases.filter(item => item.verdict === 'pass').length;
  const reviewCount = cases.filter(item => item.verdict === 'review').length;
  const failCount = cases.filter(item => item.verdict === 'fail').length;
  const unscored = cases.filter(item => item.verdict === 'unscored').length;

  const coverage = applicable.map(op => {
    const questionIds = QUESTIONS.filter(question => question.op === op).map(question => question.id);
    const tested = cases.filter(item => questionIds.includes(item.id));
    const covered = questionIds.length
      ? tested.some(item => item.verdict === 'pass')
      : Boolean(handout?.parts?.find(part => part.op === op)?.covered);
    return { op, name: OP_META[op].name, applies: true, covered, questionIds, part3: PART3_OPS.includes(op) };
  });
  const coveredCount = coverage.filter(item => item.covered).length;
  const percentage = applicable.length ? Math.round(coveredCount / applicable.length * 100) : 0;

  const conflicts = PART3_OPS.filter(op => state(op) === CONFLICT).map(op => ({
    op,
    resolved: coverage.find(item => item.op === op)?.covered ?? false,
    questionIds: QUESTIONS.filter(question => question.op === op).map(question => question.id),
  }));
  const gaps = PART3_OPS.filter(op => state(op) === GAP).map(op => ({
    op,
    resolved: coverage.find(item => item.op === op)?.covered ?? false,
    questionIds: QUESTIONS.filter(question => question.op === op).map(question => question.id),
  }));

  return {
    cases,
    passCount, reviewCount, failCount, unscored,
    caseCount: cases.length,
    passRate: cases.length ? Math.round(passCount / cases.length * 100) : 0,
    coverage,
    coveredCount,
    applicableCount: applicable.length,
    percentage,
    band: bandFor(percentage),
    label: SUGGESTED,
    kioskDeferred,
    conflicts,
    gaps,
    unresolved: [...conflicts, ...gaps].filter(item => !item.resolved).length,
    clean: PART3_OPS.filter(op => state(op) === CLEAN).length,
    uatOnly: OP_IDS.filter(op => !OP_META[op].part3).length,
  };
}

export function suggestFromHandout(handout) {
  const parts = handout?.parts ?? [];
  return summarizeRun({ cases: [] }, { ...handout, parts }, { judge: false });
}
