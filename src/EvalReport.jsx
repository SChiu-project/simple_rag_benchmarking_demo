import React, { useMemo, useState } from 'react';
import { summarizeRun } from '../lib/score.js';
import { QUESTION_BY_ID, OP_IDS, OP_META, isStance } from '../lib/variant-bank.js';
import { STATE_LABEL } from './InterviewPanel.jsx';
import { latestVerification } from '../lib/review-core.js';

const COMMENT_LABEL = { met: 'Met', partial: 'Partial', not_met: 'Not met', unscored: 'Unchecked' };

const pct = value => `${value}%`;
const short = (text = '', limit = 280) => text.length > limit ? `${text.slice(0, limit)}…` : text;

export default function EvalReport({ session, handout, run, project, review = null, onClose, onLoadRun }) {
  const [includeJudge, setIncludeJudge] = useState(true);
  const summary = useMemo(() => summarizeRun(run, handout, { judge: includeJudge }), [run, handout, includeJudge]);
  if (!session) return null;

  function printReport() {
    document.body.classList.add('printing');
    window.print();
    setTimeout(() => document.body.classList.remove('printing'), 500);
  }
  function download() {
    const payload = { exportedAt: new Date().toISOString(), project, session, handout, run, summary };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `interview-${session.sessionId}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="panel report-panel" aria-label="Interview report">
    <div className="panel-h no-print">
      <span className="label">Report · session {session.sessionId}</span>
      <div className="prompt-actions">
        {session.runs.length > 1 && <select aria-label="Report run" onChange={event => onLoadRun(event.target.value)} defaultValue={run?.id ?? ''}>
          {session.runs.slice().reverse().map(item => <option key={item.id} value={item.id}>run {item.id.slice(0, 8)} · {item.passCount}/{item.caseCount}</option>)}
        </select>}
        <label className="inline-check"><input type="checkbox" checked={includeJudge} onChange={event => setIncludeJudge(event.target.checked)} /> Include judge verdicts</label>
        <button onClick={download}>Download JSON</button>
        <button onClick={printReport}>Print / Save PDF</button>
        <button onClick={onClose}>Close report</button>
      </div>
    </div>

    <div className="report">
      <header className="report-head">
        <div>
          <h2>{project?.name ?? session.projectName} · Step 3 interview</h2>
          <p className="sub">Session {session.sessionId} · variant {session.variantCode} · {new Date(session.createdAt).toLocaleString()}</p>
          <p className="sub">Model {run?.model || '—'} · rubric {session.rubricVersion} · checks + {includeJudge ? 'judge' : 'no judge'}</p>
        </div>
        <div className="report-score">
          <strong>{summary.passCount}/{summary.caseCount}</strong>
          <span>questions pass</span>
          <strong>{pct(summary.percentage)}</strong>
          <span>OP coverage</span>
          <strong>{summary.band}</strong>
          <span>{summary.label}</span>
        </div>
      </header>

      <h3>Client instructions (as generated for this candidate)</h3>
      <ol className="handout-lines compact">
        {(handout?.instructions ?? []).map((line, index) => <li key={index} className={`line-${line.state}`}>{line.text}</li>)}
      </ol>

      {review && (() => {
        const latest = latestVerification(review);
        const first = review.verifications?.[0] ?? null;
        return <>
          <h3>Prompt-tuning comments (generated from the candidate’s requirements and UAT plan)</h3>
          <p className="sub">{review.summary} <span className="meta">Reviewed {new Date(review.at).toLocaleString()} · {review.model} · requirements {review.sources?.requirements?.name ?? 'pasted'} ({review.sources?.requirements?.chars ?? 0} chars) · UAT {review.sources?.uat?.name ?? 'pasted'} ({review.sources?.uat?.chars ?? 0} chars)</span></p>
          <table className="flags-report">
            <thead><tr><th>#</th><th>OP</th><th>Comment</th><th>First check</th><th>Latest check</th><th>Evidence</th></tr></thead>
            <tbody>
              {review.comments.map(comment => {
                const now = latest?.results.find(item => item.id === comment.id);
                const then = first?.results.find(item => item.id === comment.id);
                return <tr key={comment.id}>
                  <td>{comment.id}</td>
                  <td>{comment.op ?? '—'}</td>
                  <td>{comment.text}</td>
                  <td>{then ? COMMENT_LABEL[then.status] : '—'}</td>
                  <td><span className={`chip ${now?.status === 'met' ? 'done' : now?.status === 'not_met' ? 'error' : ''}`}>{now ? COMMENT_LABEL[now.status] : '—'}</span></td>
                  <td className="meta">{now?.note || '—'}</td>
                </tr>;
              })}
            </tbody>
          </table>
          <p className="sub">{latest ? `${latest.met}/${review.comments.length} comments met at the latest check (${review.verifications.length} checks).` : 'The comments were never checked against a run.'}</p>
        </>;
      })()}

      <h3>Open points and stances</h3>
      <table className="flags-report">
        <thead><tr><th>OP</th><th>Open point</th><th>Stance</th><th>Twist</th><th>Clarified</th><th>UAT covered</th><th>Part 3 state</th></tr></thead>
        <tbody>
          {OP_IDS.map(op => {
            const flag = session.flags?.[op] ?? {};
            const part = handout?.parts.find(item => item.op === op);
            return <tr key={op}>
              <td>{op}</td>
              <td>{OP_META[op].name}{!OP_META[op].part3 && <span className="meta"> · UAT only</span>}</td>
              <td>{isStance(flag.stance) ? flag.stance : 'not raised'}</td>
              <td>{isStance(flag.twist) ? flag.twist : '—'}</td>
              <td>{flag.clarified ? 'Yes' : 'No'}</td>
              <td>{flag.covered ? 'Yes' : 'No'}</td>
              <td>{part ? STATE_LABEL[part.state] ?? part.state : '—'}</td>
            </tr>;
          })}
        </tbody>
      </table>

      <h3>Coverage and consequences</h3>
      <div className="coverage">
        <table>
          <thead><tr><th>OP</th><th>Open point</th><th>Part 3 state</th><th>Covered by a passing question or case</th></tr></thead>
          <tbody>
            {summary.coverage.map(item => <tr key={item.op}>
              <td>{item.op}</td>
              <td>{item.name}{!item.part3 && <span className="meta"> · UAT only</span>}</td>
              <td><span className="chip">{handout?.parts.find(part => part.op === item.op)?.state ?? '—'}</span></td>
              <td>{item.covered ? 'Yes' : 'No'}{item.questionIds.length ? <span className="meta"> · {item.questionIds.join(', ')}</span> : <span className="meta"> · UAT flag</span>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <p className="sub">{summary.coveredCount} of {summary.applicableCount} applicable open points covered. Conflicts {summary.conflicts.filter(item => item.resolved).length}/{summary.conflicts.length} resolved · gaps {summary.gaps.filter(item => item.resolved).length}/{summary.gaps.length} resolved. {summary.kioskDeferred ? 'Kiosk deferred, so OP5 is out of scope.' : ''}</p>
      <p className="sub"><b>{summary.label}</b>: the C score is entered by the interviewer, not the app.</p>

      <h3>Questions</h3>
      <table className="report-cases">
        <thead><tr><th>#</th><th>Question</th><th>Answer</th><th>Verdict</th><th>Evidence</th></tr></thead>
        <tbody>
          {(run?.cases ?? []).map(item => {
            const merged = summary.cases.find(entry => entry.id === item.id);
            const verdict = merged?.verdict ?? 'unscored';
            const labels = [...(item.checks?.failed ?? []), ...(item.checks?.reviews ?? [])].map(entry => entry.label);
            return <tr key={item.id} className={`verdict-${verdict}`}>
              <td>{item.id}</td>
              <td className="q">{short(item.input, 160)}</td>
              <td className="a">{short(item.response || item.error || 'No answer', 420)}</td>
              <td><span className={`chip ${verdict === 'fail' ? 'error' : verdict === 'pass' ? 'done' : ''}`}>{verdict}</span>{labels.length > 0 && <ul className="check-list">{labels.map((label, index) => <li key={index}>{label}</li>)}</ul>}</td>
              <td className="evidence">{item.evaluation?.evidence ? `“${item.evaluation.evidence}”` : item.evaluation?.reasons?.join(' ') || '—'}<div className="meta">{QUESTION_BY_ID[item.id]?.expected}</div></td>
            </tr>;
          })}
        </tbody>
      </table>

      <h3>Iterations</h3>
      <table>
        <thead><tr><th>Version</th><th>Saved</th><th>Runs</th><th>Best pass</th><th>Prompt</th></tr></thead>
        <tbody>
          {session.promptVersions.map(version => {
            const versionRuns = session.runs.filter(entry => entry.versionId === version.id);
            const best = versionRuns.reduce((max, entry) => Math.max(max, entry.passCount), 0);
            return <tr key={version.id}>
              <td>{version.id}</td>
              <td>{new Date(version.at).toLocaleTimeString()}</td>
              <td>{versionRuns.length}</td>
              <td>{best}/{versionRuns[0]?.caseCount ?? run?.caseCount ?? 9}</td>
              <td className="prompt-cell">{short(version.prompt, 400)}</td>
            </tr>;
          })}
        </tbody>
      </table>
      <p className="sub report-foot">Generated by Prompt Bench · no candidate name is stored in this record. Attach to the candidate folder and copy the three scores to Notion.</p>
    </div>
  </section>;
}
