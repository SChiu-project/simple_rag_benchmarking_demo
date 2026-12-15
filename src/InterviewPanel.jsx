import React from 'react';
import { OP_IDS, OP_META, PART3_OPS, INCIDENTS, EXTRA_OPEN_POINTS } from '../lib/variant-bank.js';

const STATE_LABEL = { clean: 'Clean rule', gap: 'Gap — no rule', conflict: 'Conflict — both lines', 'uat-only': 'UAT only' };

function FlagRow({ op, flag, part, onChange }) {
  const meta = OP_META[op];
  const set = patch => onChange({ ...flag, ...patch });
  return <tr className={part?.part3 ? '' : 'uat-only'}>
    <td className="op-cell"><b>{op}</b><span>{meta.name}</span></td>
    <td>
      <select aria-label={`${op} Part 1 stance`} value={flag.stance} onChange={event => set({ stance: event.target.value })}>
        <option value="X">Not raised</option>
        <option value="A">A</option>
        <option value="B">B</option>
        <option value="C">C</option>
      </select>
    </td>
    <td>
      <select aria-label={`${op} twist`} value={flag.twist ?? ''} onChange={event => set({ twist: event.target.value || null })}>
        <option value="">No twist</option>
        <option value="A">→ A</option>
        <option value="B">→ B</option>
        <option value="C">→ C</option>
      </select>
    </td>
    <td className="tick"><input type="checkbox" aria-label={`${op} clarified`} checked={flag.clarified} onChange={event => set({ clarified: event.target.checked })} /></td>
    <td className="tick"><input type="checkbox" aria-label={`${op} UAT covered`} checked={flag.covered} onChange={event => set({ covered: event.target.checked })} /></td>
    <td><span className={`chip state-${part?.state ?? 'uat-only'}`}>{STATE_LABEL[part?.state] ?? '—'}</span></td>
    <td className="incident">{INCIDENTS[op]}</td>
  </tr>;
}

export default function InterviewPanel({ session, flags, handout, onChange, onCreate, onSave, onDelete, onPrint, sessions = [], onSelect, saving = false, error = '', authenticated = false }) {
  const counts = handout?.counts ?? { clean: 0, gap: 0, conflict: 0 };
  return <section className="panel interview-panel" aria-label="Interview setup">
    <div className="panel-h">
      <span className="label">Interview session {session && <span className="chip on">{session.sessionId}</span>}</span>
      <div className="prompt-actions">
        {sessions.length > 0 && <select aria-label="Open session" value={session?.sessionId ?? ''} onChange={event => onSelect(event.target.value)}>
          <option value="">Open a session…</option>
          {sessions.map(item => <option key={item.sessionId} value={item.sessionId}>{item.sessionId} · {item.variantCode} · {new Date(item.updatedAt).toLocaleString()}</option>)}
        </select>}
        <button onClick={onPrint} disabled={!handout}>Print Part 3 handout</button>
      </div>
    </div>

    <div className="interview-body">
      <div className="interview-summary">
        <div><span className="meta">Variant code</span><strong className="variant-code">{handout?.code ?? '—'}</strong></div>
        <div className="bucket"><span className="chip state-clean">{counts.clean} clean</span><span className="chip state-gap">{counts.gap} gap</span><span className="chip state-conflict">{counts.conflict} conflict</span></div>
        <p className="sub">Set each stance during the presentation, tick Clarified after the one clarification round, and tick UAT covered when the thin plan has one sensible case with an honest basis. OP5, OP8 and OP9 never feed Part 3.</p>
      </div>

      <div className="tablewrap">
        <table className="flag-table">
          <thead><tr><th>Open point</th><th>Stance</th><th>Twist</th><th>Clarified</th><th>UAT covered</th><th>Part 3 state</th><th>Incident card (read if missed in Part 1 and UAT)</th></tr></thead>
          <tbody>
            {OP_IDS.map(op => <FlagRow key={op} op={op} flag={flags[op]} part={handout?.parts.find(item => item.op === op)} onChange={next => onChange(op, next)} />)}
          </tbody>
        </table>
      </div>

      <div className="handout">
        <div className="handout-h">
          <span className="label">Client instructions generated for this candidate</span>
          <span className="meta">{handout?.instructions.length ?? 0} lines</span>
        </div>
        <ol className="handout-lines">
          {(handout?.instructions ?? []).map((line, index) => <li key={index} className={`line-${line.state}`}>
            {line.op && <span className="meta">{line.op}</span>} {line.text}
          </li>)}
        </ol>
        {counts.gap > 0 && <p className="sub">Gaps appear as missing rules: nobody tested the point, so nobody wrote the rule down.</p>}
        {counts.conflict > 0 && <p className="sub">Conflict pairs are placed far apart on purpose — the candidate must spot them and pick the safer side (Legal / privacy wins).</p>}
      </div>

      <div className="interview-actions">
        {authenticated ? (session
          ? <><button className="primary" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save flags'}</button><button onClick={onDelete} disabled={saving}>Delete session</button></>
          : <button className="primary" onClick={onCreate} disabled={saving}>{saving ? 'Creating…' : 'Create session from MPFA project'}</button>)
          : <span className="sub">Interviewer login required to create or save a session. The candidate can still run the questions.</span>}
        {error && <span className="document-error" role="alert">{error}</span>}
      </div>

      <details className="other-points">
        <summary>Other open points raised in Part 1 (OP10–OP13)</summary>
        <ul>{EXTRA_OPEN_POINTS.map(point => <li key={point.id}><b>{point.id}</b> {point.name}</li>)}</ul>
        <p className="sub">These never enter the variant code; a strong Part 1 raises at least 4 of the 13 points.</p>
      </details>
    </div>
  </section>;
}

export { STATE_LABEL, PART3_OPS };
