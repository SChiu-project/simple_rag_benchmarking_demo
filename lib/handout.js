import {
  OP_IDS, OP_META, PART3_OPS, STANCES, CLEAN, CONFLICT, GAP, NEVER_RULES,
  CLEAN_RULES, CONFLICT_PAIRS, ANSWER_STANCE, effectiveStance, codeLetter, stateFor, buildVariantCode,
} from './variant-bank.js';

const isLetter = value => STANCES.includes(value);

function bool(value, label) {
  if (value === true || value === 1 || value === '1' || value === 'Y' || value === 'y') return true;
  if (value === false || value === 0 || value === '0' || value === 'N' || value === 'n' || value == null) return false;
  throw new Error(`${label} must be yes/no (1/0).`);
}

// Normalises the nine Builder rows. Unknown keys and extra fields are dropped, so a
// session blob can never carry free text beyond the allowed flags.
export function normalizeFlags(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Flags must be an object keyed by OP1–OP9.');
  const flags = {};
  for (const op of OP_IDS) {
    const flag = input[op] ?? {};
    if (!flag || typeof flag !== 'object' || Array.isArray(flag)) throw new Error(`Flags for ${op} are invalid.`);
    const stance = flag.stance == null ? 'X' : flag.stance;
    if (stance !== 'X' && !isLetter(stance)) throw new Error(`${op} stance must be A, B, C or X (not raised).`);
    const twist = flag.twist == null || flag.twist === '' ? null : flag.twist;
    if (twist != null && !isLetter(twist)) throw new Error(`${op} twist must be A, B, C or empty.`);
    flags[op] = { stance, twist, clarified: bool(flag.clarified, `${op} clarified`), covered: bool(flag.covered, `${op} UAT covered`) };
  }
  return flags;
}

function ruleFor(op, flag) {
  const stance = effectiveStance(op, flag);
  return CLEAN_RULES[op]?.[stance] ?? CLEAN_RULES[op]?.[ANSWER_STANCE[op]] ?? null;
}

// Builds the Part 3 handout deterministically: same flags always give the same lines.
// - clean  → the candidate's rule (their A/B/C, or the twist the client announced)
// - gap    → no rule at all (nobody tested it, so nobody wrote it down)
// - conflict → both stakeholder comments, placed far apart in the list
export function buildHandout(flagsInput) {
  const flags = normalizeFlags(flagsInput);
  const code = buildVariantCode(flags);
  const parts = OP_IDS.map(op => {
    const flag = flags[op];
    const state = stateFor(op, flag);
    const stance = effectiveStance(op, flag);
    const pair = CONFLICT_PAIRS[op] ?? null;
    return {
      op, name: OP_META[op].name, stance,
      letter: codeLetter(op, flag),
      part3: Boolean(OP_META[op].part3),
      state,
      rule: state === CLEAN ? ruleFor(op, flag) : null,
      conflict: state === CONFLICT && pair ? [...pair] : null,
      clarified: flag.clarified,
      covered: flag.covered,
    };
  });

  const primary = [];
  const secondary = [];
  for (const part of parts) {
    if (part.state === CLEAN && part.rule) primary.push({ op: part.op, state: CLEAN, text: part.rule });
    else if (part.state === CONFLICT && part.conflict) {
      primary.push({ op: part.op, state: CONFLICT, text: part.conflict[0] });
      secondary.push({ op: part.op, state: CONFLICT, text: part.conflict[1] });
    }
  }
  const instructions = [...primary, ...secondary, ...NEVER_RULES.map(text => ({ op: null, state: 'always', text }))];

  return {
    code,
    parts,
    instructions,
    always: [...NEVER_RULES],
    counts: {
      clean: parts.filter(part => part.state === CLEAN).length,
      gap: parts.filter(part => part.state === GAP).length,
      conflict: parts.filter(part => part.state === CONFLICT).length,
      uatOnly: parts.filter(part => !part.part3).length,
    },
  };
}

export function handoutText(handout) {
  const lines = [`Variant ${handout.code}`, '', 'Client instructions for MPF Assistant'];
  handout.instructions.forEach((line, index) => {
    lines.push(`R${index + 1}. ${line.op ? `[${line.op}] ` : ''}${line.text}`);
  });
  return lines.join('\n');
}

export function part3States(handout) {
  return Object.fromEntries(PART3_OPS.map(op => [op, handout.parts.find(part => part.op === op).state]));
}

export const HANDOUT_STATES = Object.freeze([CLEAN, GAP, CONFLICT]);
