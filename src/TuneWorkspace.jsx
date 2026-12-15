import React, { useMemo, useState } from 'react';
import { lineDiff, diffStats } from '../lib/diff.js';

export default function TuneWorkspace({ session, prompt, onLoad, disabled = false }) {
  const versions = session?.promptVersions ?? [];
  const runs = session?.runs ?? [];
  const [compareId, setCompareId] = useState('');
  const compare = versions.find(item => item.id === compareId) ?? null;
  const ops = useMemo(() => lineDiff(compare?.prompt ?? '', prompt), [compare?.prompt, prompt]);
  const stats = diffStats(ops);
  const runFor = id => runs.filter(run => run.versionId === id).at(-1) ?? null;

  if (!session) return null;
  return <section className="panel tune-panel" aria-label="Prompt versions">
    <div className="panel-h">
      <span className="label">Prompt versions</span>
      <span className="meta">{versions.length} saved · {runs.length} runs</span>
    </div>
    <div className="tune-body">
      <p className="sub">Every run snapshots the prompt. Change one idea, run all nine, then explain which change fixed which question.</p>
      <ol className="version-list">
        {versions.slice().reverse().map(version => {
          const run = runFor(version.id);
          return <li key={version.id} className={compareId === version.id ? 'selected' : ''}>
            <button className="version-main" onClick={() => setCompareId(version.id === compareId ? '' : version.id)}>
              <b>{version.id}</b>
              <span className="meta">{new Date(version.at).toLocaleTimeString()}</span>
              {run && <span className={`chip ${run.failCount ? 'error' : run.passCount === run.caseCount ? 'done' : ''}`}>{run.passCount}/{run.caseCount} pass</span>}
              {version.runId && <span className="meta">run {version.runId.slice(0, 8)}</span>}
            </button>
            <button className="version-load" disabled={disabled} onClick={() => onLoad(version.prompt)}>Load</button>
          </li>;
        })}
      </ol>
      {compare && <div className="diff">
        <div className="panel-h"><span className="label">Differences · current vs {compare.id}</span><span className="meta">{stats.added} added · {stats.removed} removed</span></div>
        <pre className="diff-lines">{ops.map((op, index) => <span key={index} className={`diff-${op.type}`}>{op.type === 'add' ? '+ ' : op.type === 'remove' ? '− ' : '  '}{op.text}{'\n'}</span>)}</pre>
        {!stats.changed && <p className="sub">No change from {compare.id} yet.</p>}
      </div>}
    </div>
  </section>;
}
