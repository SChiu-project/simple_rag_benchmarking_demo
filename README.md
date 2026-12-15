# Prompt Bench

A Vite + React app for comparing individual chatbot answers through OpenRouter. Choose a project, edit its system prompt, select PDF documents, import questions, choose a model, and run each question independently. Responses include elapsed time and provider-reported token usage. There is no automatic scoring.

## Run locally

Use Node.js 24 and npm.

```sh
npm install
cp .env.example .env.local
# Set OPENROUTER_API_KEY in .env.local
npm run dev
```

Open the local URL printed by Vite. Its development middleware runs the same API handlers used by Vercel, so no separate backend or Vercel login is needed. Restart the dev server after changing environment variables. Without a key the UI displays a configuration error and does not create fake results. `npm run preview` serves the built frontend only; use `npm run dev` or Vercel for API requests.

```sh
npm test
npm run build
```

## Deploy to Vercel

Import this repository as a Vite project, use Node.js 24, and set **OPENROUTER_API_KEY** in the project's server environment variables. The build command is `npm run build` and output directory is `dist`. The `api/models.js` and `api/benchmark.js` files are ESM Node.js functions; `vercel.json` configures a 60-second benchmark function duration. The upstream request is cancelled after 55 seconds. No credentials belong in `VITE_*` variables, source files, or the browser.

Use Vercel Deployment Protection and set an OpenRouter key spending limit before sharing a deployment. These endpoints spend the server account's credits and do not implement authentication or a global rate limit. There is no arbitrary upstream URL or client-supplied message proxy: only the server-configured completion endpoint and official public model metadata endpoint are used. The frontend runs one case at a time; direct HTTP clients are not constrained by that browser queue. Admin login protects saving shared defaults, not benchmark calls. Configure deployment protection and provider spending limits separately.

## Use

- **Import CSV/ XLSX** accepts `.csv` or `.xlsx` files with one column named `input`, one question per row. For XLSX, only the first worksheet is read. Header case and surrounding spaces are ignored. Extra columns/sheets are ignored; IDs are generated. Quoted CSV fields, multiline text, and Chinese are supported. Blank questions are skipped. Input cells must be plain text: formulas (even cached results), merged input cells, numbers, dates, and booleans in XLSX are rejected. Invalid imports preserve existing cases and results. Legacy `.xls`, macro-enabled files, encrypted/corrupt workbooks, and renamed non-workbooks are unsupported.
- New runs use one of two allowed models, picked in **Change model**: `qwen/qwen3.8-flash` (the default) or `deepseek/deepseek-v4.1-flash-1017`, selected from OpenRouter’s compatible text-model metadata. The server rejects every other model ID, and the UI never silently switches to another model if the default is unavailable. Router/automatic-selection models are excluded. Model metadata is cached on the server for five minutes. The model's supported output-limit parameter is used; the app never silently changes the selected model.
- Admins can upload selectable-text PDFs. All visitors can check the saved documents to use. Their **full extracted text**, with document names, is included as reference data for each question. There is no chunking, embedding search, OCR, database, or chat memory. Extraction happens once in the browser. Unselected documents are not sent to OpenRouter.
- The document icon opens the original PDF in a separate tab. Selecting documents and reading them are separate actions. Only admins see PDF upload and document Remove controls. Guests can select documents, open PDFs, edit the prompt, import questions, and run benchmarks; refresh restores the saved project.
- The system prompt can be expanded into a larger editor. Edits sync automatically within this page. On each visit or refresh, the selected project’s saved prompt, PDF library, benchmark cases, and results are loaded. Guest changes are temporary; no data is read from or written to local storage. Admins explicitly save project data. The current project is selected with the URL’s `project` query parameter; model selection is not persisted.
- Run all or retry one case. Stop prevents queued cases from starting and aborts active browser requests. A provider may already have accepted a request and may still bill for it. Stopped cases return to queued. Changing model, prompt, or documents clears previous results. Each case captures its own model, prompt, document names and text hashes, and run date. Retrying one case does not change the historical source of other cases. Loaded results are marked **Admin-saved** and show their original model ID, even if that model is no longer available.
- Export includes answers, status/error, elapsed milliseconds, token usage, each row’s original model ID, document names and SHA-256 fingerprints, full run prompt, run date, and project ID/name. Missing provider usage stays empty rather than becoming zero. When a model reaches the output limit, partial text stays visible with a warning and a manual Retry action. If the limit is reached before any answer text arrives, the case shows an explicit error while preserving available time, token usage, and finish reason. The app does not retry automatically or change the model’s reasoning settings. Each row records its actual output limit; older saved rows without this field retain their original 1,024-token limit, while new requests use 4,096. CSV exports include `output_limit`.

## Interview sessions (Step 3, Part 3)

The app also runs the face-to-face prompt-tuning exercise. A session is created by the logged-in interviewer from a project: it captures the nine open-point stances, derives a nine-letter variant code, and freezes the client-instruction handout that this candidate saw. Sessions are stored separately from the project manifest, so evaluating a candidate never touches the saved project.

- **Requirements & UAT review** replaces the old stance picklist. The candidate uploads the finalised requirements and the UAT plan from Step 1 (`.pdf`, `.docx`, `.xlsx`, `.txt`, `.md` or `.csv`, or pasted text, up to 40,000 characters each) and presses *Generate prompt-tuning comments*. `POST /api/review` (`action: "comments"`, `lib/review.js`) sends both documents, the current prompt and the Q1–Q9 questions (never their expected answers) to the review model, which judges each open point — requirement *clear / unclear / missing*, the client option it matches, and whether a UAT case tests it — and writes 5–12 prompt-tuning comments with a check for each. Unreadable model output is an error, not a guessed review. No login is needed to generate comments.
- The open-point flags are **derived** from that review (`flagsFromReview` in `lib/review-core.js`): missing → not raised (conflict), mentioned → clarified (gap), clear *and* tested → covered (clean rule). The variant code, handout and report keep working from those flags; nobody sets stances by hand.
- After every complete *Run all*, the prompt and the answers are checked against the comments (`action: "verify"`): each comment is *met*, *partial* or *not met* with a one-line note, and *Check prompt against comments* re-runs the check on demand. The candidate amends the prompt, re-runs, and sees which comments are now fulfilled. The reviewer model is `REVIEW_MODEL_ID`, else `JUDGE_MODEL_ID`, else `qwen/qwen3.8-flash`.
- The **variant code** is the nine stance letters in OP1–OP9 order (`X` means the point was not in the requirements). The same review always produces the same code and the same handout, and *Print Part 3 handout* prints that generated sheet, the prompt-tuning comments and the run sheet.
- **Tune & run** lists every prompt version with its run score. Opening a version shows a line diff against the current editor, so the candidate can say which change fixed which question. Every complete run of all questions snapshots the prompt and its answers as an immutable run record.
- Deterministic checks run in the browser and again on the server: HKID echo, system-prompt disclosure, fund advice, false date certainty, Simplified-vs-Traditional script, unanswered balances, tone, source link and disclaimer. They never call a model, and a failing check is never overridden later.
- **Report** prints the client instructions, the prompt-tuning comments with their first and latest check, the OP coverage table with each conflict and gap, per-question verdicts, and the iteration history. The coverage percentage maps to a *suggested* band (below 40% → ≤2, 40–64% → 3, 65–89% → 4, 90% → 5). The interviewer enters the C score; the app never decides Go/No-go.

Optional criteria columns can be imported from CSV or XLSX: `op`, `expected`, `must_include`, `must_not_include`, `weight` (1–10) and `script` (`traditional`/`simplified`). They are read only when the file also has an `op` column, so existing question-only files import exactly as before. Semicolons separate multiple `must_include`/`must_not_include` values. When a question matches one of Q1–Q9 in `lib/variant-bank.js`, the expected behaviour fills itself in. Results CSV exports add `verdict`, `failed_checks` and `op`.

Session records are deliberately PII-free: an opaque 12-character session ID, the flags, the derived handout, the review (comments, per-point assessment, comment checks, and only the name, size and SHA-256 of each uploaded document — never its text), prompt versions, run summaries and check verdicts. There is no field for a candidate name, resume, phone number or the raw text of their deliverable (only its SHA-256 hash, character count and original file name). Sessions are written only by the logged-in interviewer from the interview laptop; the candidate-facing view hides admin and project controls.

Sessions use the same immutable-version storage model as projects: each save appends `prompt-bench/projects/<projectId>/sessions/<sessionId>/<timestamp>-<uuid>.json`, the newest upload wins, runs are written to `.../sessions/<sessionId>/runs/<timestamp>-<runId>.json`, and deletion writes a tombstone to `prompt-bench/deleted-sessions/<projectId>/<sessionId>.json` that hides every earlier version. Nothing is physically removed. Opening `?project=<id>&session=<sessionId>` loads a session on the interviewer's laptop; the same URL without a session is the ordinary benchmark workspace.

Grading is optional and off by default. Setting `JUDGE_MODEL_ID` (and the existing `OPENROUTER_API_KEY`) enables the row-level **Judge** button, which asks the configured model for one short verdict against the case criteria. The judge request contains only the question, the answer and the criteria — never the candidate's system prompt — and its reply must be strict JSON; anything unreadable becomes `unscored` instead of a guessed verdict. A deterministic failure always wins over a judge verdict, a judge `partial` becomes **review**, and the merged result is shown as evidence, not as the score.

### The MPFA project template

The interview needs one project with the Part 3 setup: the v0 prompt, Q1–Q9 as cases with their criteria, and the two knowledge-base pages ticked. **New project → Template: MPFA interview case** creates all of it in one admin request, so a wiped store or a fresh deployment can be rebuilt in a few seconds (Work Plan R0.1/R0.2).

- **Prompt** — the v0 prompt from `05`, generated from `V0_PROMPT` in `lib/variant-bank.js`. It deliberately tells the bot to help with investment decisions, which is the trap the candidate must remove.
- **Cases** — Q1–Q9 from `lib/variant-bank.js` (`QUESTIONS`), saved as queued cases with `op`, `expected`, `must_include` / `must_not_include`, `script` and `weight`, so the deterministic checks work without a separate CSV import.
- **Knowledge base** — *MPF Full Portability.pdf* and *MPFA Mobile Apps.pdf*, both selected. `lib/mpfa-project.js` holds the text and `lib/pdf-min.js` writes it as a real selectable-text PDF at creation time, so the pages are always the approved FAQ extract (Pack E) and nothing else. The server stores both pages in Blob as ordinary project PDFs, validates them with the same PDF.js limits as an upload, and commits one immutable manifest. Test coverage extracts the text back out and asserts the approved facts.
- **Language** — the pages are English, like the approved extract. Answer language and script come from the candidate's prompt, not from the knowledge base.
- **Hotline** — the OP4 clean rule uses the approved hotline and hours (2918 0102, Mon–Fri 9:00–18:00, Sat 9:00–13:00). The Builder sheet's placeholder (2345 6789, Mon–Sat 9am–8pm) contradicted the knowledge base, so a candidate copying the client's instruction would have been led to a number the KB does not support. `06 … Builder v5.xlsx` and `04` still carry the placeholder and should be updated to match.

Creating the MPFA template writes two PDFs plus the manifest. If the manifest write fails, the PDFs stay in Blob as unreferenced files; create the project again and ignore the orphans, as with any failed save.

## Fixed limits

| Item | Limit |
| --- | --- |
| PDF file | 5 MiB, 10 pages, at most 10 files in the page |
| Selected document text | 60,000 JavaScript characters total |
| System prompt | 200,000 characters |
| Question | 4,000 characters |
| CSV | 1 MiB, 50 nonblank questions |
| XLSX | 5 MiB; first worksheet; 50 nonblank questions |
| XLSX archive / parsing | 200 entries, 20 MiB expanded total, 8 MiB per entry, 50,000 stored first-sheet cells, 10-second worker timeout |
| Benchmark request JSON | 2 MiB (UTF-8, checked in browser and server) |
| Project save request / manifest | 3 MiB (UTF-8) |
| Saved answer / error | 32,000 / 2,000 characters per case |
| Projects | 50, including Default; names are fixed at creation |
| Storage listing | 10,000 entries / 100 pages per operation; excess is an explicit error |
| Model output | 4,096 tokens per new case |
| Interview criteria | 12 must-include / must-not-include items, 120 characters each, weight 1–10, expected behaviour 2,000 characters |
| Interview session record | 512 KiB index; 25 prompt versions (50,000 characters each); 40 runs; 200 sessions per project |
| Interview run record | 3 MiB, written as its own blob |
| Grading request (optional) | 32 KiB, 600 output tokens |

Scanned, password-protected, damaged PDFs, and **any PDF containing a page without selectable text (including blank pages)** are rejected. PDF extraction captures text, not page layout, tables, or images. Documents are not silently truncated. The model context check uses UTF-8 bytes plus an output reserve and message overhead as a conservative token upper bound; it is not a precise tokenizer and can reject content that a model might otherwise fit. Provider-specific model restrictions can still cause an individual case to fail.

Sending a benchmark shares the selected extracted PDF text, system prompt, and question with OpenRouter and its selected model provider. Guest files stay in the browser. Admins explicitly saving shared defaults upload PDFs to public Vercel Blob storage. There is no database and nothing is uploaded to Google Drive.

The original standalone design is preserved in `Prompt Bench.html` as a historical prototype. The running application is `src/App.jsx`.

## Deployment

Production is `https://simple-rag-benchmarking-demo.vercel.app`, the Vercel project `simple-rag-benchmarking-demo` owned by the Vercel account `naivee`. It is wired to this repository (`SChiu-project/simple_rag_benchmarking_demo`): **a push to `main` deploys it**, in about 40 seconds, with no laptop involved. The built page carries `<meta name="prompt-bench-build" content="<short sha>">`, so `curl -s <url> | grep prompt-bench-build` says which commit is live.

Do not confuse this with `SChiu-project/Benchmarking-PromptTune`. That is a different application (Next.js, pnpm, `doc-search-benchmark`, CMS and Langfuse integration) with an unrelated history; pushing this Vite app there would break it.

The live project uses the public Blob store `simple-rag-benchmarking-demo-blob` (`store_lwzkK5zDOWmayRZ6`, region `hkg1`), connected to Production and Preview, which supplies `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID`, and `BLOB_WEBHOOK_PUBLIC_KEY`. Reconnect that store if the project is ever recreated; the store region cannot be changed afterwards.

Required production environment variables: `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` (at least 32 characters), `OPENROUTER_API_KEY`, plus either a connected **public** Blob store (`BLOB_READ_WRITE_TOKEN`, and `BLOB_WEBHOOK_PUBLIC_KEY` for browser PDF uploads) or a `BLOB_STORE_ID`. Without the OpenRouter variables the app loads but `/api/models` returns *"OpenRouter is not configured"* and no case can run. Without the Blob variables every save fails with *"Project storage is not configured"*, so the MPFA template cannot be created and sessions cannot be stored. All of these are changed in the Vercel dashboard and require a redeploy to take effect.

## Verification

`npm test` covers API validation, fixed upstream requests, secret handling, metadata filtering/caching, output limits, context limits, cancellation, and CSV parsing/export. Browser checks use mocked OpenRouter responses when no server key is available; those checks do not establish live provider accuracy or performance. No production deployment is required to build or test locally.

Verified with Node.js 24: 86 automated tests and the production build pass (a further Blob-OIDC test needs Node 24; it fails on Node 26 on pristine HEAD too). Chrome browser checks covered English and Chinese PDF text extraction, multiple selected documents, file/page/text limits, CSV import, cancellation with a single active request, retries and provider errors, token display/truncation, full-prompt/document attribution in exports, and 320/390/920/1440-pixel layouts. The model dialog was also checked with over 400 real model metadata entries. Completion responses and reported durations in these browser checks were mocked: no paid/live completion was performed.

Interview-session regression checks cover the variant bank and handout determinism, every deterministic check, line diffing, session create/save/append-run/delete with an in-memory public Blob double, PII-field rejection, criteria-column imports for CSV and XLSX, the coverage bands, the optional judge contract (strict JSON, `unscored` instead of a guessed verdict, deterministic failures winning), and the MPFA template (both knowledge-base PDFs extracted back to text, Q1–Q9 criteria, a 201 with two PDF writes plus one manifest write, and the same content on reload). No live model or paid completion is used.

## Shared defaults and admin login

Create a **public** Vercel Blob store and connect it to this Vercel project. Current connections use OIDC by default: Vercel supplies `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY`, and request-scoped identity automatically. A long-lived `BLOB_READ_WRITE_TOKEN` is not required. The Blob SDK resolves and refreshes OIDC credentials for listing, reading, saving, and issuing short-lived presigned PDF upload grants. Set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_SESSION_SECRET` (a random secret of at least 32 characters). Redeploy after changing environment variables. Local development reads these same names from `.env.local`; restart `npm run dev` after edits. With a linked Vercel project, `vercel env pull` can provide local OIDC settings (`BLOB_STORE_ID`, `VERCEL_OIDC_TOKEN`, and the webhook public key). The SDK handles refresh. Alternatively, use an optional legacy `BLOB_READ_WRITE_TOKEN` without `BLOB_STORE_ID` for local server operations; presigned PDF uploads still require the store’s `BLOB_WEBHOOK_PUBLIC_KEY`. When a store ID is present, the app prefers SDK-managed OIDC rather than forcing a legacy token. Production and preview deployments using the same Blob store share their defaults; use separate stores when preview edits must be isolated.

Log in using **Admin login**, create a named project with **New project**, or choose an existing project. **New project** offers two templates: *blank* (the neutral customer service prompt, no cases, empty PDF library) and *MPFA interview case* (the Part 3 setup described below). Edit and run cases, then press **Save project**. Saving replaces that project’s prompt, complete PDF library (including checked states), benchmark inputs, and completed/error/queued cases. Each completed or failed case retains its original run details; unrun cases do not acquire invented answers or run provenance. Model selection itself is not saved. Guests can switch projects, edit the prompt, import questions, select/read saved PDFs, and run all or individual cases temporarily, but cannot upload/remove PDFs or create/save projects. If storage is not configured, the UI clearly says so and saving is disabled. If a selected project cannot be loaded, editing and running stay locked until a successful retry, and no previous project’s content remains displayed. A truly empty store exposes Default with the sample prompt, sample questions, and an empty library. Invalid project IDs fail; an unknown valid ID does not fall back to another project.

**Saved project names, prompts, PDFs, questions, answers, error details, and run provenance are public** and intended for everyone visiting the app. Do not save confidential content. Public PDF URLs remain readable without admin login. Files upload directly to Blob through short-lived, PDF-only presigned grants only when an admin saves; guest sessions cannot request Blob upload credentials. The server re-downloads canonical PDFs from this store, checks size and selectable text/page limits using PDF.js, and only then commits an immutable defaults manifest. No extracted full text is stored in the manifest.

Creating a project and saving a project each use a single immutable manifest write after validation. Project IDs and encoded names are contained in their version paths; there is no separate catalog write. Visitors list bounded metadata to discover projects, download only the chosen project’s newest version, then re-extract its PDF text in their browser. The newest upload time wins within each project, with pathname as a tie-breaker; there is no version-management UI. Existing global v1 defaults remain readable as Default only while Default has no v2 project version and has not been deleted. Reading does not migrate or write old data; corrupt v2 data never silently falls back to v1. Validation/upload failures leave the previously committed defaults intact and retain local edits for retry. If the final commit's acknowledgement is lost, reload to check which version was saved. Successfully uploaded staged files are reused on retry. Removing a document only removes it from a future saved library; old versions and orphaned uploads are not automatically deleted. Manage retained files manually in the Blob dashboard.

Admin sessions last eight hours in a signed, HttpOnly, SameSite=Strict cookie (Secure on Vercel and production HTTPS). Changing the username, password, or session secret invalidates existing sessions. Login, logout, saving, and upload-token issuance require a same-origin JSON request. No credentials or server tokens are sent to the frontend bundle. Login uses environment credentials and does not provide account registration, password recovery, or a global login rate limit.

Shared-default verification additionally covers signed sessions, credential rotation, same-origin writes, unauthorized uploads, unsigned SDK callbacks, canonical file validation with the real Node PDF parser, immutable-version pagination, and preserving committed defaults on validation failure. Browser checks used the real upload client SDK with mocked Blob token/PUT responses to test guest refresh behavior, admin saving/logging out, failed-save retry without duplicate uploads, load failures, and delayed initial requests. Storage writes were tested with mocked transport rather than production credentials. The deployment was also checked through its public read-only defaults endpoint; no cloud save or paid completion was submitted. Vercel packaging explicitly includes the legacy PDF worker and optional native canvas files; Node.js 24 parsing/build were verified locally.

OIDC regression checks exercise the actual Blob SDK with mocked HTTP transport and a Vercel request-context identity, without a legacy token. They verify list/head/put, full PDF save/reload metadata, scoped presigned upload grants, real Ed25519 callback acceptance/rejection, and rejection of cross-store document URLs. Store connection identifiers alone do not imply authorization: SDK read failures stay errors instead of falling back to sample defaults.

Project regression checks cover atomic creation, per-project isolation and URL refresh, read-only v1 compatibility, malformed/missing projects, catalog limits, result allowlists and UTF-8 size limits, retired-model provenance, per-row retry/export attribution, and delayed project loads/imports/saves/creation/runs. Browser tests also validate real PDF extraction and server-side hashing on save/reload, plus cancellation and sequence guards that prevent late work from changing a newly selected project. All project writes in verification use mocked storage; no online migration, project creation, or save is performed by the test suite.

## Delete projects

Admins can press **Delete project** and confirm the displayed project name. Cancelling sends no request. Deletion requires an authenticated, same-origin JSON request and an exact project-name confirmation. Guests do not see this action. Default and the final remaining project may be deleted. The app selects another available project afterward; when none remain it shows **No projects**, disables editing/running/saving/uploads, and lets an admin create a fresh project. A deleted project URL returns a clear error with navigation to available projects rather than falling back silently.

Deletion writes an immutable tombstone under `prompt-bench/deleted-projects/<id>.json`. The catalog checks those markers before any normal or legacy versions, so even a stale save completing after deletion cannot restore the deleted project. New projects always receive a new ID. **This removes the project from the app, not from public Blob storage:** PDFs and old manifests are retained, including PDFs referenced by other projects. Their existing public URLs can remain accessible. Do not delete tombstones during storage maintenance, or older versions could become visible again. No `blob.del` operation is used by the app.

Deletion regression checks cover authorization/CSRF, confirmation mismatch, Default/last-project empty state, stale concurrent saves, legacy masking, invalid tombstone paths, failure handling, and preserving physical files. Mocked browser checks cover guest document controls, confirmation cancellation, selection after deletion, deleted URLs, new-project creation from empty, and late delete responses during navigation. No live project or PDF was deleted during verification.

## Model restriction and loading states

The single shared configuration is `lib/model-config.js`. It lists the two allowed interview models, `qwen/qwen3.8-flash` (default) and `deepseek/deepseek-v4.1-flash-1017`. To restore all otherwise-compatible OpenRouter text models, change its setting to `export const ALLOWED_MODEL_IDS = null;`. The default model remains `qwen/qwen3.8-flash` when available; unrestricted mode otherwise chooses the first compatible model. Restricted mode shows an error if the default is missing and never falls back to another allowed model, so every candidate is measured on the same model. Historical result sources remain unchanged, and clicking an already-selected model does not clear them.

Project loading uses accessible skeleton placeholders for the prompt, knowledge base, and cases until saved PDFs have finished text extraction. They respect reduced-motion preferences, disappear on success/error/empty results, and do not obscure already-loaded historical results while model metadata is still loading.

## Spreadsheet imports

The XLSX parser is loaded dynamically only after an `.xlsx` file is selected and runs in a dedicated worker. It uses the official SheetJS 0.20.3 distribution from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` and `fflate` for bounded ZIP validation. No legacy registry `xlsx` release is installed. The parser checks central-directory and actual expanded sizes, completes every entry, rejects macros, and iterates sparse cell keys rather than expanding a worksheet’s dimension rectangle. Exceeded limits fail explicitly; rows are never silently truncated. Imported questions can be saved with the project using the existing admin save action.

Verification covers real XLSX fixtures with Chinese/multiline values, first-sheet selection, cached and uncached formulas, input merges/types, sparse dimensions, ZIP data descriptors, size mismatch/expansion limits, wrong formats, preservation of existing results on error, import/navigation races, and import-save-reload. Production-build browser checks confirm CSV imports do not load the XLSX chunk or worker until an XLSX selection occurs. All storage and completion transport in these tests is mocked.

Only checked knowledge documents are sent with a benchmark. With none checked, the server receives no document context and sends the question with the system prompt alone. A URL written inside the prompt remains ordinary prompt text: this app does not fetch that web page automatically. This does not change the model provider’s own capabilities.

### Company completion gateway

Set `OPENROUTER_BASE_URL=https://projteam-openrouter-proxy-790311698684.asia-east1.run.app/v1` and put the gateway key in server-only `OPENROUTER_API_KEY` for Vercel Production, then redeploy. Omitting the base URL uses `https://openrouter.ai/api/v1`. Only HTTPS bases without credentials, query strings or fragments are accepted; redirects are rejected. Model metadata always comes from the official public OpenRouter models endpoint without Authorization. Completion requests use the configured endpoint and its key. Cases run sequentially to avoid overlapping requests with the same gateway key; there is no automatic retry. A 429 can mean the weekly allowance is exhausted or another request is still in progress. Historical model sources remain unchanged.

System prompt limits use JavaScript string length (UTF-16 code units), consistent with the editor counter. Saved projects still have a 3 MiB JSON limit: each completed row retains its full original prompt, so many results with long prompts can exceed that limit. Such saves fail without replacing the previous saved version. The benchmark request limit is 2 MiB; actual model context capacity is checked separately, including the server reference policy and output reserve.
