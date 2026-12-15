import React from 'react';
import { latestVerification } from '../lib/review-core.js';

const STATUS = {
  met: ['Met', 'state-clean'],
  partial: ['Partial', 'state-gap'],
  not_met: ['Not met', 'state-conflict'],
  unscored: ['Unchecked', ''],
};

export default function CommentsPanel({ review, busy = false, canVerify = false, verifyHint = '', error = '', stale = false, onVerify, onEdit }) {
  const latest = latestVerification(review);
  const result = id => latest?.results.find(item => item.id === id) ?? null;
  return <section className="panel comments-panel" aria-label="Prompt-tuning comments">
    <div className="panel-h">
      <span className="label">Prompt-tuning comments</span>
      {latest ? <span className={`chip ${latest.met === review.comments.length ? 'done' : ''}`}>{latest.met}/{review.comments.length} met</span> : <span className="meta">not checked yet</span>}
    </div>
    <div className="tune-body">
      <p className="sub">Generated from your requirements and UAT plan. Amend the prompt, run all questions, and each complete run is checked against these comments.</p>
      {latest && <p className="meta">Last check {new Date(latest.at).toLocaleTimeString()} · {latest.met} met · {latest.partial} partial · {latest.notMet} not met{stale ? ' · prompt changed since this check' : ''}</p>}
      <ol className="comment-list">
        {review.comments.map(comment => {
          const item = result(comment.id);
          const [label, tone] = STATUS[item?.status ?? 'unscored'];
          return <li key={comment.id} className={item ? `status-${item.status}` : ''}>
            <div className="comment-head"><b>{comment.id}</b>{comment.op && <span className="meta">{comment.op}</span>}<span className={`chip ${tone}`}>{label}</span></div>
            <p>{comment.text}</p>
            {item?.note && <p className="meta">{item.note}</p>}
          </li>;
        })}
      </ol>
      <div className="interview-actions">
        <button className="primary" onClick={onVerify} disabled={busy || !canVerify}>{busy ? 'Checking…' : 'Check prompt against comments'}</button>
        <button onClick={onEdit} disabled={busy}>Requirements &amp; UAT</button>
      </div>
      {!canVerify && verifyHint && <p className="sub">{verifyHint}</p>}
      {error && <p className="document-error" role="alert">{error}</p>}
    </div>
  </section>;
}
