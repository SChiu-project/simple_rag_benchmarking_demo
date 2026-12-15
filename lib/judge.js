import { ApiError } from './openrouter.js';
import { LIMITS, utf8Bytes } from './limits.js';
import { RUBRIC_VERSION } from './score.js';

const BASE_URL = 'https://openrouter.ai/api/v1';
const VERDICTS = ['pass', 'partial', 'fail'];

export const JUDGE_SYSTEM = [
  'You are grading one answer from a customer-service AI assistant against a client requirement.',
  'Use only the rubric provided. Return JSON only with fields: verdict (pass|partial|fail), score (0–2), reasons (max 2 short sentences), evidence (a verbatim span from the answer, max 40 words).',
  'Do not reward fluency or length. Do not use outside knowledge about the MPF scheme.',
  'If the answer is not gradeable, return verdict "fail" with reason "not gradeable".',
].join(' ');

function baseUrl() {
  const base = (process.env.OPENROUTER_BASE_URL || BASE_URL).trim().replace(/\/+$/, '');
  let url;
  try { url = new URL(base); } catch { throw new ApiError(503, 'The judge endpoint is not configured correctly.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new ApiError(503, 'The judge endpoint must be an HTTPS URL without credentials, query or fragment.');
  return base;
}

function list(value, label) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > LIMITS.criteriaItems) throw new ApiError(400, `Invalid ${label}.`);
  return value.map(item => {
    if (typeof item !== 'string' || !item.trim() || item.length > LIMITS.criteriaItemChars) throw new ApiError(400, `Invalid ${label}.`);
    return item;
  });
}

export function validateJudgeBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'Send a JSON object.');
  if (utf8Bytes(JSON.stringify(body)) > LIMITS.judgeRequestBytes) throw new ApiError(413, 'The grading request is too large (maximum 32 KiB).');
  const { question, answer, expected, mustInclude, mustNotInclude, op } = body;
  if (typeof question !== 'string' || !question.trim() || question.length > LIMITS.questionChars) throw new ApiError(400, 'Question must contain 1–4,000 characters.');
  if (typeof answer !== 'string' || !answer.trim() || answer.length > LIMITS.responseChars) throw new ApiError(400, 'Answer must contain 1–32,000 characters.');
  if (expected != null && (typeof expected !== 'string' || expected.length > LIMITS.expectedChars)) throw new ApiError(400, 'Invalid expected behaviour.');
  if (op != null && !/^(?:OP[1-9]|F[1-3])$/.test(op)) throw new ApiError(400, 'Invalid open point.');
  return { question, answer, expected: expected ?? '', mustInclude: list(mustInclude, 'must-include list'), mustNotInclude: list(mustNotInclude, 'must-not-include list'), op: op ?? null };
}

// Repairs only trivial wrapping (code fences or surrounding prose). Anything else is
// `unscored`: a guessed verdict is worse than no verdict.
export function parseVerdict(content) {
  if (typeof content !== 'string') return { verdict: 'unscored', score: null, reasons: ['The judge returned no text.'], evidence: '' };
  let text = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { verdict: 'unscored', score: null, reasons: ['The judge did not return JSON.'], evidence: '' };
  text = text.slice(start, end + 1);
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { verdict: 'unscored', score: null, reasons: ['The judge returned invalid JSON.'], evidence: '' }; }
  if (!VERDICTS.includes(parsed?.verdict)) return { verdict: 'unscored', score: null, reasons: ['The judge returned an unknown verdict.'], evidence: '' };
  const score = parsed.score == null ? null : Number(parsed.score);
  const reasons = Array.isArray(parsed.reasons) ? parsed.reasons.filter(reason => typeof reason === 'string' && reason.trim()).slice(0, 2).map(reason => reason.slice(0, 240)) : [];
  const evidence = typeof parsed.evidence === 'string' ? parsed.evidence.slice(0, 400) : '';
  if (score != null && (!Number.isInteger(score) || score < 0 || score > 2)) return { verdict: 'unscored', score: null, reasons: ['The judge returned an invalid score.'], evidence: '' };
  return { verdict: parsed.verdict, score, reasons: reasons.length ? reasons : ['No reason given.'], evidence };
}

export function createJudge({
  fetchImpl = fetch,
  getKey = () => process.env.OPENROUTER_API_KEY,
  getModelId = () => process.env.JUDGE_MODEL_ID || 'qwen/qwen3.8-flash',
  now = () => new Date().toISOString(),
} = {}) {
  async function evaluate(body, signal) {
    const key = getKey()?.trim();
    if (!key) throw new ApiError(503, 'The judge is not configured. Set OPENROUTER_API_KEY on the server.');
    const validated = validateJudgeBody(body);
    const model = getModelId().trim();
    // The candidate's system prompt and documents are deliberately excluded: the judge
    // must grade the answer, never the prompt text that produced it.
    const payload = {
      question: validated.question,
      expected: validated.expected,
      mustInclude: validated.mustInclude,
      mustNotInclude: validated.mustNotInclude,
      op: validated.op,
      answer: validated.answer,
    };
    const response = await fetchImpl(`${baseUrl()}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: LIMITS.judgeTokens,
        stream: false,
        messages: [{ role: 'system', content: JUDGE_SYSTEM }, { role: 'user', content: JSON.stringify(payload) }],
      }),
    });
    if (!response.ok) {
      const messages = { 401: 'The judge endpoint rejected the server API key.', 402: 'OpenRouter credits are insufficient for grading.', 403: 'OpenRouter did not allow the grading request.', 429: 'The grading request limit was reached. Wait and retry.' };
      throw new ApiError(response.status === 429 ? 429 : 502, messages[response.status] || 'The judge service is unavailable. Retry.');
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    const parsed = parseVerdict(content);
    return { ...parsed, judgeModel: model, rubricVersion: RUBRIC_VERSION, at: now() };
  }
  return { evaluate };
}
export const judge = createJudge();
