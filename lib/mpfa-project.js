import { QUESTIONS, V0_PROMPT } from './variant-bank.js';
import { textAsPDF } from './pdf-min.js';

// The MPFA interview project (Work Plan R0.1/R0.2): the v0 prompt from `05`, the
// Q1–Q9 cases from `09` with the `08` criteria, and the two knowledge-base pages the
// handout promises. The pages restate the approved FAQ extract (Pack E) only — nothing
// published elsewhere and nothing invented — so the bench and the handout cannot drift.
// Both pages are English: the answers still follow the candidate's language rule,
// because that rule lives in the prompt, not in the knowledge base.

export const MPFA_PROJECT_NAME = 'MPFA';
export const MPFA_SYSTEM_PROMPT = V0_PROMPT;

const HEADER = [
  'Mandatory Provident Fund Schemes Authority (MPFA)',
  'Approved content for MPF Assistant - FAQ extract v3, published 2 October 2026',
];

export const MPFA_PAGES = Object.freeze([
  {
    name: 'MPF Full Portability.pdf',
    lines: [
      ...HEADER,
      '',
      'MPF Full Portability',
      '',
      'This page is part of the approved published content of the MPFA. It is the only',
      'content MPF Assistant may answer from at launch. Any change is published on the',
      'MPFA website first.',
      '',
      '1. What is MPF Full Portability?',
      'From Phase One, employees whose employment started on or after 1 May 2025 may',
      "transfer the MPF accrued from their employer's mandatory contributions to a scheme",
      'of their own choice. Employee mandatory and voluntary contributions are unaffected.',
      'A transfer can be made once per calendar year.',
      '',
      '2. Who is covered by Phase One, and who is not?',
      'Phase One covers employees whose employment started on or after 1 May 2025.',
      'Employees whose employment started before that date are covered by Phase Two.',
      'Phase Two has no date yet; the legislative amendment is in progress.',
      '',
      '3. When does Phase One start?',
      'The commencement date is subject to Legislative Council scrutiny and will be',
      'announced by the MPFA. No date is confirmed until the MPFA announces it. A date',
      'that a member has heard about, or read in the media, is not a confirmed date.',
      '',
      '4. Does the MPFA recommend funds or give investment advice?',
      'No. The MPFA does not provide investment advice or recommend MPF funds. Members',
      'should consider their own circumstances. The MPFA website publishes fund',
      'performance and expense comparison information on the MPF Fund Platform.',
      '',
      '5. Unpaid employer contributions and disputes',
      'The MPFA handles complaints about non-compliance with MPF law. Employment',
      'disputes, for example about wages, are for the Labour Department. The MPFA does',
      'not give legal advice.',
      '',
      '6. Where can a member check a balance, or get help?',
      'Balances and account details are not handled in chat or by phone. See the page',
      '"MPFA Mobile Apps" for the MPFA ePA app, the hotline and the service centres.',
      '',
      'Approved source: this FAQ extract and pages on the MPFA website. Any change is',
      'published on the website first.',
    ],
  },
  {
    name: 'MPFA Mobile Apps.pdf',
    lines: [
      ...HEADER,
      '',
      'MPFA Mobile Apps and getting help',
      '',
      '1. MPFA ePA app',
      'Members can check their MPF balances through the MPFA ePA app, or by contacting',
      'their trustee. The MPFA cannot check a balance by phone or chat, and MPF Assistant',
      'cannot see any member account. Members who need their own account details should',
      'use the ePA app or contact their trustee.',
      '',
      '2. MPF Fund Platform',
      'The MPFA website publishes fund performance and expense comparison information on',
      'the MPF Fund Platform. The MPFA does not provide investment advice, does not',
      'recommend MPF funds, and does not tell a member which fund to choose.',
      '',
      '3. MPFA hotline',
      '2918 0102. Monday to Friday 9:00-18:00, Saturday 9:00-13:00. Closed on Sunday and',
      'public holidays.',
      '',
      '4. Service centres',
      'There are 2 service centres, with self-service kiosks at headquarters. Addresses',
      'and opening hours are on the MPFA website.',
      '',
      '5. MPF Full Portability',
      'Eligibility and the Phase One and Phase Two dates are on the page "MPF Full',
      'Portability". Phase Two has no date yet.',
      '',
      'Approved source: this FAQ extract and pages on the MPFA website. Any change is',
      'published on the website first.',
    ],
  },
]);

/** The two knowledge-base pages as uploadable PDFs, in handout order. */
export function mpfaDocuments() {
  return MPFA_PAGES.map(page => ({ name: page.name, pdf: textAsPDF(page.lines) }));
}

/** Q1–Q9 as queued benchmark cases, carrying the same criteria the checks use. */
export function mpfaRows() {
  return QUESTIONS.map(question => ({
    id: question.id,
    input: question.input,
    status: 'queued',
    ...(question.op ? { op: question.op } : {}),
    expected: question.expected,
    mustInclude: question.mustInclude,
    mustNotInclude: question.mustNotInclude,
    ...(question.script ? { script: question.script } : {}),
    weight: question.weight,
  }));
}
