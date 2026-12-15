import React from 'react';
import { OP_IDS, OP_META, PART3_OPS, INCIDENTS, EXTRA_OPEN_POINTS } from '../lib/variant-bank.js';
import { DOCUMENT_ACCEPT } from './docs.js';

const STATE_LABEL = { clean: 'Clean rule', gap: 'Gap — no rule', conflict: 'Conflict — both lines', 'uat-only': 'UAT only' };
const CLARITY_LABEL = { clear: 'Clear', unclear: 'Unclear', missing: 'Missing' };
const CLARITY_CLASS = { clear: 'state-clean', unclear: 'state-gap', missing: 'state-conflict' };

function SourceSlot({ kind, title, hint, doc, saved, disabled, onFile, onText }) {
  const id = `${kind}File`;
  return <div className="source-slot">
    <div className="source-h">
      <div><b>{title}</b><p className="sub">{hint}</p></div>
      <label className="filebtn" htmlFor={id}>Upload file<input type="file" id={id} accept={DOCUMENT_ACCEPT} disabled={disabled} onChange={event => { const file = event.target.files[0]; event.target.value = ''; if (file) onFile(file); }} /></label>
    </div>
    <textarea className="source-text" aria-label={`${title} text`} placeholder="Upload a .pdf, .docx, .xlsx, .txt or .md file, or paste the text here." value={doc?.text ?? ''} disabled={disabled} onChange={event => onText(event.target.value)} />
    <span className="meta">{doc?.text ? `${doc.name ? `${doc.name} · ` : ''}${doc.text.length.toLocaleString()} chars` : saved ? `Reviewed earlier: ${saved.name ?? 'pasted text'} · ${saved.chars.toLocaleString()} chars (text is not stored)` : 'Nothing uploaded yet'}</span>
  </div>;
}

export default function InterviewPanel({
  session, review, handout, docs, busy = '', error = '', authenticated = false, saving = false, sessions = [],
  onFile, onText, onGenerate, onCreate, onSave, onDelete, onPrint, onSelect, onContinue, onBack,
}) {
  const counts = handout?.counts ?? { clean: 0, gap: 0, conflict: 0 };
  const points = new Map((review?.points ?? []).map(point => [point.op, point]));
  const working = Boolean(busy);
  const ready = Boolean(docs.requirements?.text?.trim() && docs.uat?.text?.trim());
  const missed = review ? OP_IDS.filter(op => handout?.parts.find(part => part.op === op)?.state !== 'clean') : [];

  return <section className="panel interview-panel" aria-label="Requirements and UAT review">
    <div className="panel-h">
      <span className="label">Requirements &amp; UAT review {session && <span className="chip on">{session.sessionId}</span>}</span>
      <div className="prompt-actions">
        {sessions.length > 0 && <select aria-label="Open session" value={session?.sessionId ?? ''} onChange={event => onSelect(event.target.value)}>
          <option value="">Open a session…</option>
          {sessions.map(item => <option key={item.sessionId} value={item.sessionId}>{item.sessionId} · {item.variantCode} · {new Date(item.updatedAt).toLocaleString()}</option>)}
        </select>}
        <button onClick={onPrint} disabled={!review}>Print Part 3 handout</button>
        {!session && <button onClick={onBack}>Back to workspace</button>}
      </div>
    </div>

    <div className="interview-body">
      <p className="sub">Upload the finalised requirements and the UAT plan from Step 1. The reviewer model checks, for each open point, whether your requirement is clear and whether a UAT case tests it, then writes the prompt-tuning comments you work from in Tune &amp; run. Document text is sent to the model but never stored; a session keeps only each file’s name, size and hash.</p>

      <div className="source-grid">
        <SourceSlot kind="requirements" title="Finalised requirements" hint="The agreed behaviour of MPF Assistant." doc={docs.requirements} saved={review?.sources?.requirements} disabled={working} onFile={file => onFile('requirements', file)} onText={text => onText('requirements', text)} />
        <SourceSlot kind="uat" title="UAT plan" hint="Test cases with expected results." doc={docs.uat} saved={review?.sources?.uat} disabled={working} onFile={file => onFile('uat', file)} onText={text => onText('uat', text)} />
      </div>

      <div className="interview-actions">
        <button className="primary" onClick={onGenerate} disabled={working || !ready}>{busy === 'comments' ? 'Reviewing…' : review ? 'Regenerate prompt-tuning comments' : 'Generate prompt-tuning comments'}</button>
        {busy === 'reading' && <span className="meta">Reading document…</span>}
        {!ready && !working && <span className="sub">Both documents are needed.</span>}
        {error && <span className="document-error" role="alert">{error}</span>}
      </div>

      {review && <>
        <div className="interview-summary">
          <div><span className="meta">Variant code</span><strong className="variant-code">{handout?.code ?? '—'}</strong></div>
          <div className="bucket"><span className="chip state-clean">{counts.clean} clean</span><span className="chip state-gap">{counts.gap} gap</span><span className="chip state-conflict">{counts.conflict} conflict</span></div>
          <span className="meta">Reviewed {new Date(review.at).toLocaleString()} · {review.model}</span>
        </div>
        {review.summary && <p className="review-summary">{review.summary}</p>}

        <div className="handout">
          <div className="handout-h"><span className="label">Prompt-tuning comments</span><span className="meta">{review.comments.length} comments</span></div>
          <ol className="comment-list">
            {review.comments.map(comment => <li key={comment.id}>
              <div className="comment-head"><b>{comment.id}</b>{comment.op && <span className="meta">{comment.op}</span>}<span className={`chip ${comment.priority === 'must' ? 'state-conflict' : 'state-gap'}`}>{comment.priority}</span></div>
              <p>{comment.text}</p>
              {comment.check && <p className="meta">Check: {comment.check}</p>}
            </li>)}
          </ol>
        </div>

        <div className="tablewrap">
          <table className="flag-table">
            <thead><tr><th>Open point</th><th>Requirement</th><th>Option</th><th>UAT case</th><th>Part 3 state</th><th>Reviewer note</th></tr></thead>
            <tbody>
              {OP_IDS.map(op => {
                const point = points.get(op);
                const part = handout?.parts.find(item => item.op === op);
                return <tr key={op} className={part?.part3 ? '' : 'uat-only'}>
                  <td className="op-cell"><b>{op}</b><span>{OP_META[op].name}</span></td>
                  <td><span className={`chip ${CLARITY_CLASS[point?.requirement] ?? ''}`}>{CLARITY_LABEL[point?.requirement] ?? '—'}</span></td>
                  <td className="meta">{point?.stance ?? '—'}</td>
                  <td><span className={`chip ${point?.uatCovered ? 'state-clean' : 'state-conflict'}`}>{point?.uatCovered ? 'Tested' : 'Not tested'}</span></td>
                  <td><span className={`chip state-${part?.state ?? 'uat-only'}`}>{STATE_LABEL[part?.state] ?? '—'}</span></td>
                  <td className="incident">{point?.comment || '—'}{point?.evidence && <div className="meta">“{point.evidence}”</div>}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      </>}

      {session && !review && handout && <p className="sub">This session was set up before the requirements review existed. Generate comments to replace its open-point flags.</p>}

      <div className="interview-actions">
        {review && <button className="primary" onClick={onContinue}>Continue to Tune &amp; run</button>}
        {authenticated && (session
          ? <><button onClick={onSave} disabled={saving || working || !review}>{saving ? 'Saving…' : 'Save review to session'}</button><button onClick={onDelete} disabled={saving}>Delete session</button></>
          : <button onClick={onCreate} disabled={saving || working || !review}>{saving ? 'Creating…' : 'Create interview session'}</button>)}
        {!authenticated && <span className="sub">Comments work without login; an interviewer login is needed to keep them in a session.</span>}
      </div>

      {authenticated && missed.length > 0 && <details className="other-points">
        <summary>Interviewer: incident cards for points not covered ({missed.length})</summary>
        <ul>{missed.map(op => <li key={op}><b>{op}</b> {INCIDENTS[op]}</li>)}</ul>
      </details>}

      <details className="other-points">
        <summary>Other open points raised in Part 1 (OP10–OP13)</summary>
        <ul>{EXTRA_OPEN_POINTS.map(point => <li key={point.id}><b>{point.id}</b> {point.name}</li>)}</ul>
        <p className="sub">These never enter the variant code.</p>
      </details>
    </div>
  </section>;
}

export { STATE_LABEL, PART3_OPS };
