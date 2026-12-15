import { judge } from '../lib/judge.js';
import { assertSameOrigin, apiFailure, jsonBody } from '../lib/auth.js';
import { ApiError } from '../lib/openrouter.js';
import { LIMITS } from '../lib/limits.js';

export const maxDuration = 60;

// One short grading call per case. Deliberately not a general chat proxy: the body is
// validated and the judge prompt is fixed server-side.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Use POST.' }); }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), 55000);
  const disconnect = () => { if (!res.writableEnded) controller.abort(); };
  res.on?.('close', disconnect);
  try {
    assertSameOrigin(req);
    const body = jsonBody(req, LIMITS.judgeRequestBytes);
    const result = await judge.evaluate(body, controller.signal);
    return res.status(200).json(result);
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return apiFailure(res, timedOut ? new ApiError(504, 'Grading timed out. Retry this case.') : error, 'The answer could not be graded.');
  } finally {
    clearTimeout(timer); res.off?.('close', disconnect);
  }
}
