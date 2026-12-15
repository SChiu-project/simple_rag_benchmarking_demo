// Shared by the browser and the server: the shape of an LLM requirements review and
// how it maps onto the open-point flags that drive the variant code and handout.
import { OP_IDS, OP_META } from './variant-bank.js';

export const REVIEW_LIMITS = Object.freeze({
  sourceChars: 40000,
  summaryChars: 800,
  evidenceChars: 300,
  commentChars: 600,
  checkChars: 300,
  noteChars: 300,
  comments: 15,
  verifications: 40,
  answerChars: 2000,
  requestBytes: 512 * 1024,
  outputTokens: 8192,
});

export const CLARITY = Object.freeze(['clear', 'unclear', 'missing']);
export const PRIORITIES = Object.freeze(['must', 'should']);
export const COMMENT_STATUS = Object.freeze(['met', 'partial', 'not_met']);
const STANCE = /^[ABC]$/;
const OP = /^OP[1-9]$/;
const COMMENT_ID = /^C(?:[1-9]|1[0-5])$/;

const clip = (value, maximum) => typeof value === 'string' ? value.trim().slice(0, maximum) : '';

// Turns the reviewer's per-point assessment into the flags the rest of the app uses:
// - not in the requirements at all  → not raised (conflict in Part 3)
// - in the requirements             → clarified
// - clear and tested by a UAT case  → covered (clean rule in Part 3)
export function flagsFromReview(review) {
  const points = new Map((review?.points ?? []).map(point => [point.op, point]));
  return Object.fromEntries(OP_IDS.map(op => {
    const point = points.get(op);
    const raised = Boolean(point) && point.requirement !== 'missing';
    return [op, {
      stance: raised && STANCE.test(point.stance ?? '') ? point.stance : 'X',
      twist: null,
      clarified: raised,
      covered: raised && point.requirement === 'clear' && point.uatCovered === true,
    }];
  }));
}

// Normalises a reviewer answer (or a stored review) into the strict allow-listed shape.
// Missing points are filled in and marked as not assessed rather than guessed.
export function normalizeReviewContent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The review must be an object.');
  const given = new Map();
  for (const point of Array.isArray(value.points) ? value.points : []) {
    if (!point || typeof point !== 'object' || !OP.test(point.op) || given.has(point.op)) continue;
    given.set(point.op, point);
  }
  const points = OP_IDS.map(op => {
    const point = given.get(op);
    if (!point) return { op, assessed: false, requirement: 'missing', stance: null, uatCovered: false, evidence: '', comment: 'The reviewer did not assess this point.' };
    return {
      op,
      assessed: true,
      requirement: CLARITY.includes(point.requirement) ? point.requirement : 'unclear',
      stance: STANCE.test(point.stance ?? '') ? point.stance : null,
      uatCovered: point.uatCovered === true,
      evidence: clip(point.evidence, REVIEW_LIMITS.evidenceChars),
      comment: clip(point.comment, REVIEW_LIMITS.commentChars),
    };
  });
  const seen = new Set();
  const comments = [];
  for (const comment of Array.isArray(value.comments) ? value.comments : []) {
    if (!comment || typeof comment !== 'object') continue;
    const text = clip(comment.text, REVIEW_LIMITS.commentChars);
    if (!text) continue;
    const id = COMMENT_ID.test(comment.id) && !seen.has(comment.id) ? comment.id : `C${comments.length + 1}`;
    if (seen.has(id) || comments.length >= REVIEW_LIMITS.comments) continue;
    seen.add(id);
    comments.push({
      id,
      op: OP.test(comment.op ?? '') ? comment.op : null,
      priority: PRIORITIES.includes(comment.priority) ? comment.priority : 'should',
      text,
      check: clip(comment.check, REVIEW_LIMITS.checkChars),
    });
  }
  return { summary: clip(value.summary, REVIEW_LIMITS.summaryChars), points, comments };
}

// The checker reports the prompt and the answers separately and the status is combined
// here, so a comment no test question exercises is judged on the prompt instead of
// failing for lack of evidence. Stored checks carry `status` directly.
const IN_PROMPT = ['yes', 'partly', 'no'];
const ANSWERS = ['kept', 'broken', 'untested'];
function statusOf(item) {
  if (IN_PROMPT.includes(item.inPrompt)) {
    const answers = ANSWERS.includes(item.answers) ? item.answers : 'untested';
    if (item.inPrompt === 'no') return 'not_met';
    if (answers === 'broken' || item.inPrompt === 'partly') return 'partial';
    return 'met';
  }
  return COMMENT_STATUS.includes(item.status) ? item.status : null;
}

export function normalizeVerification(value, comments) {
  const byId = new Map();
  for (const item of Array.isArray(value?.results) ? value.results : []) {
    if (item && typeof item === 'object' && typeof item.id === 'string' && !byId.has(item.id)) byId.set(item.id, item);
  }
  const results = comments.map(comment => {
    const item = byId.get(comment.id);
    const status = item ? statusOf(item) : null;
    if (!status) return { id: comment.id, status: 'unscored', note: item ? 'The reviewer returned an unknown status.' : 'The reviewer did not check this comment.' };
    return { id: comment.id, status, note: clip(item.note, REVIEW_LIMITS.noteChars) };
  });
  return {
    results,
    met: results.filter(item => item.status === 'met').length,
    partial: results.filter(item => item.status === 'partial').length,
    notMet: results.filter(item => item.status === 'not_met').length,
  };
}

export function latestVerification(review) {
  return review?.verifications?.at(-1) ?? null;
}

export function pointLabel(op) { return `${op} · ${OP_META[op]?.name ?? ''}`; }
