# Production modules release checklist

This is the verification map for the coordinated completion branch. A local build, a completed implementation row, or a baseline branch on GitHub is not a production release certificate. Record the exact candidate/merge SHA, CI results, Supabase migration versions, immutable deployment and production alias in the final PR/release record.

## User workflows and acceptance entry points

Run `scripts/verify-production-modules.mjs` against the approved staging Supabase project and an exact-commit, healthy, isolated Vercel deployment. It runs nine explicit groups covering 28 workflow helpers. Each group receives a fresh synthetic owner/company so pristine payroll, VAT and expense assertions remain valid. The parent requires every group, exact-source/deployment evidence and independently verified retirement; it does not treat one passing group as a complete release. The target guard must pass before fixture creation. Existing ignored staging credentials remain the environment source; no credentials or session secrets are persisted in evidence.

| Surface | Required behavior | Acceptance entry point |
| --- | --- | --- |
| Landing, authentication, locale | Existing sessions survive landing/legacy entry points; MFA/password requirements stay enforced; all 22 active business routes load in English and Arabic; language changes synchronize between tabs. | `verify-production-modules.mjs`, `verify-module-locales.mjs`, `e2e/locale-session.spec.ts` |
| Reports | Generate a real tenant-scoped CSV, retain its generation audit/private object, download through a bounded signed capability, reject expired/failed downloads with retry, and localize EN/AR controls. | `verify-reports-lifecycle.mjs`, report collector/downloader tests |
| Driver profile and operational records | Versioned profile/status/archive and attendance, violations, training/performance histories; paged reads, stale conflicts, audit rollback. | `verify-local-driver-profile-operations.mjs`, SQL132 |
| Driver evidence | Current versus retained documents; owned immutable Storage uploads; reviewed verification/overrides/cards/photos; source, derived compliance and audit commit together. | SQL144, `verify-driver-evidence-concurrency.mjs`; hosted evidence lifecycle must also pass |
| Driver card printing | Selected PVC/A4 format changes actual output; retained card layout, correct physical page/face sizes and no clipping. | `verify-driver-card-print.mjs` |
| Driver leave | Request/edit/cancel/restore/review, reviewed dates/versions, overlap/allowance controls, historical cancellation visibility, current-day status changes. | `verify-driver-leave-lifecycle.mjs`, SQL141 |
| Applications and approval inbox | Reviewed source versions, immutable final decisions, no fabricated approval or stale overwrite, complete paged queues. | `verify-application-reviews.mjs`, `verify-local-approvals.mjs`, SQL140 |
| Fleet, assignment and maintenance | Atomic create/correct/archive/restore and assignment/event lifecycle, coherent driver/vehicle summaries, retained history. | `verify-fleet-operations.mjs`, SQL133 |
| Orders and platforms | Natural-key protection, versioned correction/archive/restore, exact values, complete summaries and payment history. | `verify-local-orders-platforms.mjs`, SQL135 |
| Payroll | Prepared/reviewed inputs, period-specific basis, reservation integrity, immutable calculation revisions, guarded payment status; no guessed attendance or historical postings. | `verify-payroll-preparation.mjs`, SQL095–098, SQL079 |
| Expenses | Pending correction/cancel/restore, versioned approval/rejection, one payable/event/audit and rollback on failed audit. | `verify-expense-corrections.mjs`, `verify-local-expenses.mjs`, approval/rejection concurrency helpers, SQL086–087/139 |
| Accounting master data | Complete customer/supplier/account pages and global KPIs, visible read failure/retry, reviewed timestamp conflicts, idempotent atomic change/audit, protected canonical and posted accounts, complete bounded exports and partial imports, explicit opening balances. | `verify-accounting-master-crud.mjs`, SQL147–148 and master backend/parser tests |
| Accounting period correction | A closed period reopens with a reason and can close again after corrections; pending drafts, tenant binding, service-only execution and retained reason/actor remain protected. | `verify-period-reopen.mjs`, SQL153 |
| Accounting and payments | Complete paged journals, options, allocations, statements and exports; exact cents, sign-preserving balances, source-backed posting/reversal, no read failure disguised as zero. | `verify-accounting-pages.mjs`, `verify-financial-statements.mjs`, journal/bank/receivable helpers, SQL134/136 |
| Invoices | Replay-safe draft CRUD, complete filtered pages/global KPIs/exports and paged party choices, exact four-decimal unit prices with two-decimal totals, separate item names, optional printed due date, immutable posting/notes and retained clean PDFs with private licensed fonts. Historical post-VAT sample adjustments are not a new issuance feature. | `verify-local-invoices.mjs`, `verify-invoice-reference-and-pages.mjs`, SQL150–152, invoice contract/action tests and `verify-invoice-pdf-bundle.mjs` |
| VAT | Classification backed by processed expense source, audited adjustment journal, exact VAT recovery, immutable resolution, explicit rejection of ambiguous/imported sources. | `verify-vat-review-posting.mjs`, `verify-local-vat-position.mjs`, SQL142 |
| Users, roles and invitations | Versioned lifecycle, active-role and last-owner controls, synchronized assignments/membership, durable bound invitation identity, truthful delivery status. | `verify-user-role-management.mjs`, SQL138 |
| Platform administration | Global administrator authority is independently checked; global user operations preserve tenant management invariants, reviewed versions, owner access and atomic audit. | Platform-admin API/SQL146 tests and hosted UI acceptance; ordinary tenant permissions must not grant platform authority |
| Company/payroll/WPS settings | Versioned atomic settings, preserved omitted logo, exact reference values and bank identity validation; no full bank values in audit payloads. | `verify-settings-crud.mjs`, SQL137 |
| Audit | Caller-bound safe metadata, independent financial/export permissions, no personal directory/consent lookup, retained forensic source rows, visible failure/retry and safe CSV. | `verify-audit-privacy.mjs`, SQL062/143 and audit unit tests |
| Shared access controls | Active undeleted tenant, active/unlocked user, required MFA, same-tenant and actual role permissions at SQL and server boundaries; bootstrap MFA profile remains available. | SQL010/077/130/145 and authorization units |

Retired template/demo routes are redirect checks; they must not be presented as implemented business CRUD modules. Report any active route outside this map before declaring complete coverage.

## Launch status on 2026-12-04

The hosted candidate for PR #128 is `ff78f80e780ae3cc77477ad7f637bb4c4e98aa5c`. CI, end-to-end tests, and pgTAP passed on that revision. The coordinated staging run passed three of nine groups and its fixture cleanup completed. The local candidate on `codex/release-acceptance-followup` includes the finance workspace updates and the changes below through `99810a7`. Its latest database migrations passed 5,062 assertions across 98 rollback-only SQL suites on a disposable local database. [Hosted staging run and artifacts](https://github.com/Mumohammad/Design_Landing_Dashboard_Elite_2026_DeepSeekV4Flash/actions/runs/46057812020)

| Failed group | Hosted evidence | Follow-up awaiting hosted verification |
| --- | --- | --- |
| Drivers | Timeout during driver creation | Navigate directly to the saved profile and check rendering before and after reload. Report the exact creation step on failure. |
| Access | A mobile overlay intercepted the application Archive control | Keep review notifications at the top on mobile and verify the control receives pointer input, the archive persists, and final review evidence is retained. |
| Expenses | An uncaught browser error occurred during MFA enrollment before the expense workflow ran | Surface rejected MFA form requests and clear busy states. Verify persisted enrollment and the expense workflow in staging. |
| Masters | Timeout while opening the accounting workspace during customer or supplier CRUD | Wait for visible controls after navigation and report the exact CRUD step on failure. |
| Audit administration | The stale-version probe failed at the request transport layer after a successful role change | Require the exact conflict response and re-read the user and audit state. Retry the already-stale request once on connection reset. |
| Finance | The core invoice browser flow passed, then the payments read-failure exercise timed out | Inject failure for a known payment search and require the exact row to return after Retry. |

The local application at `99810a7` passed all 3,078 unit tests across 208 files. A production-mode build using loopback settings passed TypeScript and generated 96 static pages. Packaged receipt PDF and QR parsing passed with zero network requests, and the invoice PDF bundle trace passed. The invoice trace verifies packaging, while the deployed Linux route and reference comparison remain separate gates.

A PostgreSQL custom archive of the disposable validation database restored into a fresh database in the same isolated cluster. All 166 table fingerprints matched across 885 rows in the public, Auth, Storage metadata, and migration schemas. The export, restore, and comparison took about 10 seconds on this fixture. The drill used the disposable cluster's administrative role to preserve object ownership. The fresh production backup, forward-migration comparison, and Storage object recovery still require their own evidence.

The current repository identity has read access. A maintainer with write access needs to publish the follow-up and attach it to PR #128 or a successor. The staging operator then needs to deploy that exact revision to the isolated Preview, apply its pending migrations to the approved staging database, and run all nine groups. Release engineering must record the group and cleanup results, finish the recovery and PDF gates below, and confirm the merged revision before any production promotion. Provider-backed features require the separate evidence listed below.

## Release gates, in order

1. Capture the exact source and migration hashes. Run the full unit suite, lint, TypeScript, production build, dependency audit, API/deployment guards, migration archive checks and secret/sensitive-file scan. Licensed fonts, credentials, backups and verification output stay out of Git.
2. Run every rollback-only SQL suite (including master data and platform schema convergence) on canonical synthetic fixtures, with before/after table fingerprints. Separately restore the approved production backup into a new isolated local database, apply all forward migrations from source, and compare every original business value. A schema-only test snapshot is not a fresh migration replay.
3. Review the accumulated diff and concrete high-risk changes. Fix findings and repeat affected checks; any final source change invalidates earlier exact-source evidence.
4. Configure branch-specific Vercel Preview variables for the approved staging database. Generic Preview settings in this project can inherit production configuration; the build-time preview guard must reject that combination. Disable external mail, ZATCA submission and shared production service dependencies during synthetic acceptance.
5. Provision the owner-supplied licensed Tahoma files into the clean private deployment package; verify both traced files and the actual Linux PDF route. Compare the sample geometry/typography, multipage item coverage, totals and visual output. A Windows-only comparison does not establish production identity.
6. Apply tested forward migrations to staging without replaying archived historical migrations, deploy the exact tested source to staging, and run the complete browser → API → database → UI acceptance. Verify deployment metadata, `/api/health.version` and CSP before fixtures.
7. Push the tested feature commits, open/attach the PR and inspect exact-head CI/review. Reconcile PRs67/68/77 through the tested forward implementation; close them as superseded only with that evidence. Do not merge stale trees or bypass branch protections.
8. Before production cutover, verify current production migration/configuration state and the scoped backup/rehearsal evidence. Do not repair historical examples or change live business records, permissions or secrets outside the owner's explicit scope.
9. Merge only with passing required checks and no unresolved launch blocker. Deploy the merged SHA to the intended production project with domain assignment held, verify it, then promote. Verify the production alias, exact commit and key flows after promotion. Publish the actual URL/results and any limitations.

## Claims that remain separate from CRUD release evidence

- The current invoice QR is generated by the application from invoice information. It is not evidence of official ZATCA Phase2 issuance, clearance or reporting. Keep transport/production gates closed until the application signer, genuine authorized onboarding/submission and authority acceptance are verified; see `../financial/ZATCA-ENV.md`.
- A valid WPS bank identity or generated export is not bank acceptance. Provider-specific acceptance and external webhook/payment behavior require their own verified evidence.
- Supabase leaked-password protection is unavailable on the retained organization plan. The owner chose to retain that plan; do not silently upgrade billing or claim that control is enabled.
- Historical confirmed test/imported finance examples stay retained. Do not invent original postings or change their accounting meaning to make a dashboard appear complete.
