// Line diff for prompt versions. Deterministic and dependency-free.
// Falls back to a single replace block when the middle would be too expensive,
// so a long pasted prompt can never freeze the interview screen.
const MAX_CELLS = 250000;

export function lineDiff(before = '', after = '') {
  const left = String(before).split('\n');
  const right = String(after).split('\n');
  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start += 1;
  let endLeft = left.length;
  let endRight = right.length;
  while (endLeft > start && endRight > start && left[endLeft - 1] === right[endRight - 1]) { endLeft -= 1; endRight -= 1; }

  const ops = left.slice(0, start).map(text => ({ type: 'same', text }));
  const tail = left.slice(endLeft).map(text => ({ type: 'same', text }));
  const a = left.slice(start, endLeft);
  const b = right.slice(start, endRight);

  if (a.length * b.length > MAX_CELLS) {
    for (const text of a) ops.push({ type: 'remove', text });
    for (const text of b) ops.push({ type: 'add', text });
  } else {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const table = Array.from({ length: rows }, () => new Uint32Array(cols));
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = b.length - 1; j >= 0; j -= 1) {
        table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { ops.push({ type: 'same', text: a[i] }); i += 1; j += 1; }
      else if (table[i + 1][j] >= table[i][j + 1]) { ops.push({ type: 'remove', text: a[i] }); i += 1; }
      else { ops.push({ type: 'add', text: b[j] }); j += 1; }
    }
    while (i < a.length) { ops.push({ type: 'remove', text: a[i] }); i += 1; }
    while (j < b.length) { ops.push({ type: 'add', text: b[j] }); j += 1; }
  }
  return [...ops, ...tail];
}

export function diffStats(ops = []) {
  return {
    added: ops.filter(op => op.type === 'add').length,
    removed: ops.filter(op => op.type === 'remove').length,
    unchanged: ops.filter(op => op.type === 'same').length,
    changed: ops.some(op => op.type !== 'same'),
  };
}

export function promptHash(prompt) {
  // Small, stable, non-cryptographic fingerprint for UI comparison only.
  let hash = 2166136261;
  const value = String(prompt);
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
