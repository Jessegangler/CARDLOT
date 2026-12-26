# Work plan: backend and frontend

> **What to build next is not in this file any more.** It is on
> [issue #465, "START HERE"](https://github.com/Jessegangler/CARDLOT/issues/465), and the direction is in the
> [README](../README.md#where-this-is-going). This file stays for the list of endpoints and for how the engine was planned.

**Sections 1 and 2 are history:** how the first version was planned in December 2026. Who builds what, and who owns which
folders, no longer goes by this file: see "Who works here" in the [README](../README.md#who-works-here). Section 3 is
still in use.

The spec is Jesse's **CARDLOT Future Bookkeeping Flowchart v3** (pages B0 to B10). Page references below (B2 C,
B10 F and so on) point into that file, which isn't in this repo.

## 1. Backend (history)

**Main objective now: the whole bookkeeping engine**, so the Bookkeeping screens can drop their mock data. What
exists today: FastAPI skeleton, `money.py` (integer cents, proportional and even splits), the audit log, and
parsers for the eBay payout CSV and the bank CSV. No ledger tables yet.

The first five, in order. Each is one or more small PRs, and each ends with its endpoints listed in section 3.

1. **Ledger core** (B0, B9 A and B). Tables: accounts, journal entries and lines, cards (cost and status only, the
   fields bookkeeping needs), contacts, users and roles. Seed the chart of accounts from the Xero chart, plus 4111,
   6042, 6046 and Venmo. Rules: debits must equal credits or nothing posts; status Draft, Posted, Reconciled, Locked;
   a posted entry is never edited, only reversed; only Jesse (role `approver`) posts, reverses and locks, checked on
   the server; every change writes the audit log. One exception: any of the three owners books a whole card show at
   once, with the final OK after it (`services/show_booking.py`, #273).
2. **Event-to-entry rules** (B1, B4, B5, B6). One service function per event, each producing a balanced entry:
   purchase (single, bulk lot, show cash, trade-in, grading), direct and show sale with Michigan 6% tax, refund,
   return, cancel, write-off, expense by category, partner contribution and draw, mileage, transfers. COGS posts per
   card at the moment of sale. Unknown goes to 9000 Clearing, never guessed. Test cases B10 F 2, 3, 4, 5, 7 and 8
   are automatic tests.
3. **eBay payout import, end to end** (B2, B10 B and C). Upload, refuse duplicates and unknown files, sort every
   line type, match orders to cards (Custom Label, then Item ID, then title suggestion for review), build the payout
   entry and the COGS entry, run the four checks, post on its own when all pass, else Draft on the review list.
   Fee and label splits across cards in one order, cents rounding rule. Test cases B10 F 1 and 6. Whatnot uses the
   same pipeline once its real files arrive after the January 14 show.
4. **Bank, PayPal and Venmo feeds and reconcile** (B7). CSV import with duplicate drop, lines Unmatched until
   matched, match suggestions in the B7 B order (payout ID, same amount within 3 days, saved rule, transfer), one
   click confirm, create an event from a line, saved rules, split a line, reconcile summary per account.
5. **Month-end close and core reports** (B8 A and B, B9 C). Live close checks, lock and unlock (unlock needs a
   reason), Michigan sales tax quarter figures, and the money reports from posted lines on cash basis: Profit and
   Loss, Balance Sheet, Trial Balance, Account Transactions, with drill-down to entries and CSV export.

After these five: year-end package and profit split (B8 C), the remaining reports and PDF/xlsx export, the
nightly problems job, Xero history and opening-balance import (B10 D), and the Whatnot import.

**Whatnot payout import (#139): done, not tried with a real file yet.** Drop the Ledger and the weekly reports
together in Reconcile. The after-show results mark a sold card Sold on Whatnot before any money arrives; its cost
stays in 1290 until the payout books the sale and its cost of goods. The import finds such a card by the show, the
price and the title, and asks when that isn't certain. Until a show's payout is booked, the "unsold cost vs 1290"
checks (month-end `inventory_matches`, the go-live inventory check, the year-end unsold inventory) show a gap equal
to those cards' cost; that gap is expected, and the payout clears it. Tips and other lines without an account wait in
9000. Jesse checks the first real payout himself: the layouts come from Whatnot's help pages.

## 2. Frontend (history)

The starting list for the screens.

1. **Bookkeeping, wired to the real API (Jesse's Claude): done.** Dashboard (file drop, money accounts, what is
   waiting), Payouts, Reconcile (match, code, split), Journals (post, reverse, delete drafts), Month end, Reports
   with drill-down and CSV, Year end (sales tax, profit split, package) and Chart of accounts all load from the API.
   The mock view model and demo data are gone. Code: `features/bookkeeping/api.ts` (every call) and `screens/`.
   **Now (Jesse's Claude, 2026-12-21): reworking the bookkeeping screens to match Xero's layout.** Jesse wants to
   find everything where Xero puts it. In order, one PR each: (a) Xero's top menus with dropdowns (Home, Sales,
   Reporting, Accounting, Tax, later Purchases and Contacts) replace the row of sub-links; (b) the Chart of
   accounts like Xero's: YTD column, row checkboxes, archive, delete, change tax rate, add account, add bank
   account, print PDF, import and export, type tabs and search, with the backend endpoints for each; (c) a fuller
   dashboard.
2. **Entry screens the flowchart needs that the mockup lacks or only sketches:** New Purchase (single and bulk lot,
   B1 A and B), Grading Submission (B1 E), Trade (B1 D), New Sale with invoice (B4 A), Expense with receipt photo
   (B6 A), Contribution and Draw (B6 C).
3. **Show mode on a phone** (B1 C, B4 B): open a show, log each buy or sale fast, count the cash at close.
4. **Whatnot after-show results** (B3 A): mark each card Sold, No bids or Cancelled; times shown and bundle box.
5. **Inventory, finished and ready for the backend.** Jesse rates it at about 30 to 40% of how he wants it. Flesh
   out the card database (more search, filters, sorting and bulk actions), add and bulk add, card details, lot
   tracker, statuses including At grader, and the side tasks around the database. Settle every field and action so
   the backend can build the cards API from it.
6. **Home dashboard: two new boxes.** The page is too short. Add a middle row of two boxes under the top two boxes
   (recent sales, recent listings and so on) and above the sticky notes and to-do area. What they show is not
   decided yet: propose options to Jesse and Lucas.
7. **Performance, from rough draft to real.** Today it is a complete rough draft. Work with Jesse and Lucas to
   decide which metrics to track, then build the screen around that list so the backend knows exactly what
   `GET /api/performance/...` must return.
   - **Purchases summary** (decided: this replaces Xero's Purchases menu, which the app will not copy): money
     spent on cards and collections by period (month, quarter or year), by source (vendor) and by channel.
     Backend: `GET /api/performance/purchases` (table below). The New Purchase form should send the vendor and
     the channel where the cards were bought, or the purchase lands under "no vendor" and channel `none`.
8. **Mileage** (B6 B) in Operations: trips, saved routes, monthly totals per partner.
9. **Login and roles (Jesse's Claude):** sign-in is wired to `/api/auth`. Still to do: hide Approve, Post, Reverse
   and Lock from anyone who is not the approver (the server still enforces it).
10. **Everything else in the app:** calendar, notifications and history, Sabo, operations documents, and making
    every screen work on a phone.

## 3. How the two sides connect

- **The API is the contract.** All paths are under `/api/bookkeeping/...` (other areas get `/api/<area>/...`). JSON
  fields are `snake_case`; money is whole cents in fields ending `_cents`. Vite proxies `/api` to port 8000.
- **Add every new endpoint to the table below** (path, method, request and response fields) in the PR that builds it.
- **Errors** come back as `{"detail": "<plain-English reason>"}` with a 4xx status, so the screen can show the
  reason (for example a refused duplicate payout).
- **Roles** are checked on the server. The frontend hides buttons for comfort only.

The endpoints (fill in the fields as each lands; replaces the `BACKEND` notes in
[backend-notes.md](backend-notes.md)):

| Endpoint                                              | For screen                    | Backend item | Status  |
| ----------------------------------------------------- | ----------------------------- | ------------ | ------- |
| `POST /api/auth/sign-in` `{username, password}` -> `{user}`, and the session in a cookie; `POST /api/auth/sign-out`; `GET /api/auth/me` | Login (the browser sends the cookie by itself) | 1 | **live** |
| `GET /api/auth/sessions` -> `[{id, browser, address, started_at, this_one}]`; `POST /api/auth/sign-out-others` -> `{signed_out}` | Settings › Account: where you're signed in. Too many wrong passwords answer 429 with how long to wait | #438 | **live** |
| `POST /api/auth/forgot-password` `{email}` -> always `{asked}` (400 while no email service is set); `POST /api/auth/new-password` `{token, new_password}`; `GET` and `PUT /api/auth/email` `{email, current_password}` | Login: forgot your password. Settings › Account: your email address | #438 | **live** |
| `POST /api/auth/sign-in` `{username, password, code}` -> `{user, code_needed, second_step_missing}`; `GET /api/auth/second-step` -> `{on, required, codes_left}`; `POST …/start` `{current_password, code}` -> `{key, picture}`; `POST …/confirm` `{code}` -> `{recovery_codes}`; `POST …/recovery-codes` and `…/off` `{current_password, code}` | Login and Settings › Account: the second step. Online, who needs it and has none gets 403 everywhere else | #438 | **live** |
| `POST /api/auth/password-again` `{current_password}` -> `{typed}`, after any answer 428 | "Type your password again" before something risky. `lib/apiClient.ts` does it for every screen; the list is `ASKS_PASSWORD_AGAIN` in `deps.py` | #438 | **live** |
| `GET /api/people` -> `{people: [{…a login, switched_off, last_sign_in_at, open_todos}], invitations: [{id, name, email, role, business_role, works, works_until}]}`; `POST …/invitations` `{name, email, role or business_role_id}` and `POST …/invitations/:id/send-again` -> `{invitation, link}` (`link` only when it couldn't be emailed); `DELETE …/invitations/:id`; `POST …/:id/switch-off` `{todos_to}`, `…/switch-on`, `…/hand-over` | Settings › Users and roles, for who may add people | #581 | **live** |
| `POST /api/auth/invitation` `{token}` -> `{name, email, business, role}`; `POST /api/auth/accept-invitation` `{token, username, password}` -> `{username}` | The page behind an invitation's link | #581 | **live** |
| `GET /api/papers`, `GET /api/papers/{key}?version=` (no sign-in needed); `GET /api/papers/to-agree` -> `{to_agree, today}`; `POST /api/papers/agree` `{seen: {paper: version}}`; `GET /api/papers/agreements` | The links at the bottom of every page, "I agree" for the owner, Settings › My business. A new version is a new file, `backend/cardlot/papers/<paper>/<the day it counts from>.md`, and nothing else; without the DRAFT line, owners are asked to agree | #448 | **live** |
| `GET /api/bookkeeping/accounts` -> `[{id, code, name, kind, xero_type, description, tax_rate, bank_account_number, is_bank, active, ytd_cents, can_delete, used_by_posting_rules}]`; `GET .../accounts/options` -> `{account_types, tax_rates}` | Chart of accounts, dashboard | 1, Xero rework | **live** |
| `POST /api/bookkeeping/accounts` `{name, xero_type, code, description, tax_rate, bank_account_number}` (Add account; Add bank account with type `Bank`, code optional), `PUT .../accounts/:id` (same body), `POST .../accounts/archive`, `/restore`, `/delete` `{account_ids}`, `POST .../accounts/tax-rate` `{account_ids, tax_rate}` | Chart of accounts (Jesse only) | Xero rework | **live** |
| `GET /api/bookkeeping/accounts/export` (CSV, Xero columns + YTD), `/import-template` (CSV), `/pdf`; `POST .../accounts/import?apply=true` (multipart `file`) -> `{added, updated, unchanged, problems, applied}` (without `apply` it only previews) | Chart of accounts Import, Export, Print PDF | Xero rework | **live** |
| `GET /api/bookkeeping/starting-balances` -> `{balance_date, lines[{account, debit_cents, credit_cents}], why_not, cards_cost_cents, inventory_difference_cents, ...}`; `POST .../preview` (multipart `file`, a trial balance or a list of balances) -> `{file_name, as_of, warnings, rows}`, saves nothing; `POST` `{balance_date, lines[{debit_cents, credit_cents, account_id or new_name + new_type}], rest_to_owners}`; `POST .../undo` | Imports and exports, Start your books (issue 589): one entry, dated the day before the books start | Jesse's Claude | **live** |
| `GET /api/bookkeeping/accounts/posting-rule-check` -> `{missing: [labels]}`; `POST .../accounts/recommended` `{posting_rule_accounts_only}` -> `{added: [labels]}` (a new install's chart is empty) | Chart of accounts empty state and missing-accounts warning, Xero set-up | Xero rework | **live** |
| `GET /api/bookkeeping/entries?status&date_from&date_to`, `GET .../entries/:id` (with `lines`) | Journal, drill-down | 1 | **live** |
| `POST /api/bookkeeping/entries` (manual journal: draft, or posted at once with `post_now`), `PUT .../entries/:id` (edit; a posted one is voided and posted again, so the answer can be a new id), `POST .../entries/:id/post`, `POST .../entries/:id/reverse` `{reversal_date}`, `DELETE .../entries/:id` (draft only) | Review (post, reverse and manual: Jesse only) | 1 | **live** |
| `GET /api/bookkeeping/journals` -> `[{id, xero_journal_id, narration, entry_date, status, source, total_cents, files, lines}]`, `POST .../journals/bulk` `{action: post, delete or void, entry_ids}`, `GET .../journals/:id/history`, `POST .../journals/:id/notes` `{note}` | Manual journals (all drafts, COGS, write-offs and Xero's manual journals included) | Xero depth | **live** |
| `POST /api/bookkeeping/events/purchase` (takes `vendor_id` and `channel`: `ebay`, `whatnot`, `direct`, `in_person` or `none`, an optional `lot`, and `sport` and `assigned_to` per card), `/trade`, `/grading`, (cards come back with `POST /api/inventory/grading/received`) -> `{entry, cards, warnings}`. A trade takes `cash_paid_cents` or `cash_received_cents` (never both), `cash_method`, and `to_reseller` (a store that sells the cards on: no sales tax) | New Purchase, Trade, Grading Submission | 2 | **live** |
| `POST /api/bookkeeping/events/direct-sale` -> `{sale_id, tax_cents, entry, sale_item_ids}`, `/show-sales`, `/sales/:id/cancel`, `/sales/:id/refund`, `/sale-items/:id/return-received`, `/sale-pile-items/:id/returned`, `/write-off` | New Sale, show mode, sale Problem button, write-off | 2 | **live** |
| `GET /api/consignments` -> `{consignments: [{id, direction, contact_id, name, reach, start_date, due_date, fee_basis_points, fee_per_card_cents, notes, cards}], balances, payments}`. Someone else's cards we sell: `POST /in`; ours that someone else sells: `POST /out`. `PUT /:id` (new terms, for later sales), `POST /:id/back` `{card_ids, back_date}`, `/:id/lost`, `/:id/sold` (a seller sold ours) and `POST /payments` `{contact_id, direction, amount_cents, payment_method, paid_date, post_now}`. The fields are in `routes/consignments.py`. Undo a seller's sale, a lost card or a payment by reversing or deleting its entry | Inventory › Consignment (#294) | 2 | **live** |
| `GET /api/bookkeeping/sale-records?search&waiting` -> the newest 50 `[{id, channel, sale_date, reference, order_number, payment_method, shipping_cents, shipping_refunded_cents, tax_cents, can_refund, has_fees, items: [{id, card_id, serial, description, price_cents, refunded_cents, cost_cents, outcome, waiting}]}]` (`waiting=true`: every sale with a refunded card nobody has marked as back or gone; `can_refund` is false for eBay, whose refunds come in with the payout) | Inventory › Returns and lost cards | refunds and returns | **live** |
| `GET /api/documents?folder&search&deleted` -> `{folders, documents: [{id, name, folder, size, content_type, uploaded_by, uploaded_at, url, deleted_by, deleted_at, earlier_versions}]}`, `POST /api/documents` (multipart `file` and `folder`), `POST .../:id/versions` (multipart `file`), `GET .../:id/file` (always a download), `PATCH .../:id` `{name, folder}`, `DELETE .../:id` and `POST .../:id/restore`. The accountant only reads, in two folders | Operations › Documents (#151) | 2 | **live** |
| `POST /api/bookkeeping/events/expense`, `/mileage`, `/other-income`, `/contribution`, `/contributions` (cash from several partners; also `GET`, and `PUT` and `DELETE .../:entry_id` to change or undo), `/contribution-cards`, `/draw`, `/pay-back`, `/transfer` | Expense, Mileage, Partner money, Cash withdrawal and deposit | 2 | **live** |
| `GET /api/bookkeeping/expense-kinds` -> `[{key, name, account_code, account, hidden}]`, `POST` `{name, account_code}`, `PATCH .../:key` `{name, account_code, hidden}` (what is left out stays), `GET .../accounts` -> `[{code, label}]`, the accounts a kind may go to. The expense event's `category` is a kind's `key` | New expense, Settings › My business | #586 | **live** |
| `POST /api/bookkeeping/statements/preview` (multipart `file`, `account_id`; optional `columns`, `day_first`, `plus_is_out`) -> how a statement of any bank, credit card or app is read, or `has_own_importer`: then it goes to `/uploads`. `POST /api/bookkeeping/statements` (the same, plus `seen` and `bring_in_doubts`) -> `{added, already_in}` (#432) | Bank accounts, Imports and exports | 3, 4 | **live** |
| `POST /api/bookkeeping/quickbooks-history/preview` (multipart `file`) -> how many entries QuickBooks' Journal report has, their dates, and where each account would go. `POST /api/bookkeeping/quickbooks-history` (the same, plus `goes_to`) -> `{entries, first_day, last_day}` (#432) | Imports and exports | 3, 4 | **live** |
| `POST /api/bookkeeping/uploads` (multipart `files`; optional `expected_kind`, `date_from`, `date_to`, and `account_name`, the account a statement is for) -> `[{file_name, kind, payouts}]`. eBay payout CSV, bank CSV, Xero Journal Report (.xlsx, go-live history, Jesse only) and inventory sheet (.xlsx, once) -> each result has `kind` and `summary` | Dashboard drop zone, Xero import | 3, 4 | **live** |
| `GET /api/bookkeeping/payouts?status`, `GET .../payouts/:id` (lines with card, profit, review_reason, failed_checks) | Dashboard, payout review | 3 | **live** |
| `GET .../payouts/:id/lines/:line_id/suggestions`, `POST .../lines/:line_id/match` `{card_id}`, or a lot `{cards: [{card_id, count}]}`, or low-value cards `{pile: {pile_id, count}}`, `POST .../payouts/:id/approve` | Payout review (approve: Jesse only) | 3 | **live** |
| `POST /api/bookkeeping/payout-batch/review` (multipart `files`, saves nothing) -> `[{file_name, payout_ref, status, reason, entries, deposits, deposit_id}]`, `POST .../payout-batch/approve` (the same `files`, and `approved`: JSON `[{payout_ref, line_id}]`) -> `[{payout_ref, reconciled, payout_id, problem}]` | Reconcile: several eBay payout files at once (Jesse only) | Xero depth | **live** |
| `POST /api/bookkeeping/entries/:id/receipt` (multipart `file`: JPEG, PNG, WebP, HEIC or PDF, up to 15 MB), `GET .../entries/:id/receipts` -> `[{id, file_name, content_type, url}]`, `GET .../receipts/:id/file` (send the token; fetch as a blob to show it) | Expense and purchase screens: book first, then send the photo to the new entry id | 1 | **live** |
| `GET /api/bookkeeping/contacts?kind&search`, `POST .../contacts` `{name, kind, state, accepts_resale_certificate}`, `PUT .../contacts/:id` | Purchase, sale and expense forms (vendor / buyer picker) | 1 | **live** |
| `GET /api/bookkeeping/feed-lines?account_id&status` (each with `suggestion`; its `show_id` is a card show to wrap up first, and `create` is refused until then) | Reconcile | 4 | **live** |
| `POST .../feed-lines/:id/match` `{entry_ids}`, `POST .../feed-lines/:id/create` `{account_id, description, save_rule_pattern}`, `POST .../feed-lines/:id/create-split` `{splits: [{account_id, amount_cents, description}]}` (one bank line across several accounts; parts add up to the line), `POST .../feed-lines/approve-matched?account_id` | Reconcile (Jesse only) | 4 | **live** |
| `GET /api/bookkeeping/rules`, `POST .../rules` `{pattern, account_id, description}` | Reconcile | 4 | **live** |
| `GET /api/bookkeeping/accounts/:id/reconcile` -> statement and book balance, difference, unmatched lines | Reconcile, dashboard | 4 | **live** |
| `GET /api/bookkeeping/summary` -> `{payouts_waiting, feed_lines_unmatched}` | Tab badges | 3, 4 | **live** |
| `GET /api/bookkeeping/dashboard` -> `{cash_flow: [{month, money_in_cents, money_out_cents}], profit_this_month, profit_year_to_date, sales_by_channel, watchlist: [{account_id, code, name, month_cents, ytd_cents}]}` | Dashboard widgets | Xero rework | **live** |
| `GET /api/bookkeeping/setup` -> `{accounts, xero_history_entries, cards, statement_lines}` | Imports and exports (Accounting menu and business-name menu) | Xero rework | **live** |
| `GET /api/bookkeeping/bank-connections` -> `{environment, connections: [{id, account_id, institution_name, bank_account_mask, environment, start_date, last_synced_at, needs_account_choice, needs_sign_in, error}]}` (`environment` is empty until the Plaid keys are set) | Bank accounts | Live bank feed | **live** |
| `POST .../bank-connections/link` `{account_id, start_date?}` -> `{link_token, url}` (open `url`: the bank's sign-in page, also for signing in again), then `POST .../finish` `{account_id, link_token, start_date?}` every few seconds -> `{connection}` (null while the page is still open) | Bank accounts (Jesse only) | Live bank feed | **live** |
| `POST .../bank-connections/:id/sync`, `DELETE .../bank-connections/:id`; when `needs_account_choice`: `GET .../:id/bank-accounts` -> `[{plaid_account_id, name, mask}]`, `POST .../:id/bank-account` `{plaid_account_id}` | Bank accounts | Live bank feed | **live** |
| `GET /api/notifications` -> the latest 50 `[{id, created_at, title, body, screen, account_id, read}]` (`screen` is the bookkeeping screen to open: `reconcile` or `bank-accounts`; or `backups`, in Settings, with no `account_id`), `POST /api/notifications/read` `{notification_ids, read}` | Bell, notifications page | Live bank feed | **live** |
| `GET /api/backups` -> `{second_folder, second_folder_found, backups: [{name, made_at, size_bytes, passed_check, in_second_folder}]}` (`second_folder` is `null` when every backup is on this computer), `POST /api/backups` (back up now) -> the same plus `problems: [text]`, `GET /api/backups/:name/download` | Settings › Backups (Jesse only) | issue 138 | **live** |
| `POST /api/download-everything` (starts making the ZIP) and `GET /api/download-everything` -> `{making, problem, download: {name, made_at, deleted_at, size_bytes} or null}`, `GET /api/download-everything/:name` | Settings › Backups (the owner only) | issue 446 | **live** |
| `POST /api/person-data/find` `{name}` -> `{places: [{key, where, text, sure}], rename_by_hand: [text]}`, `POST /api/person-data/delete` `{name, keys}` -> `{changed, left}` (`left` as `find` answers) | Settings › Backups (the owner only) | issue 446 | **live** |
| `GET /api/bookkeeping/periods/:month/close-checks` -> `[{key, label, ok, detail, blocking}]` | Month end | 5 | **live** |
| `POST .../periods/:month/lock`, `POST .../periods/:month/unlock` `{reason}` | Month end (Jesse only) | 5 | **live** |
| `GET /api/bookkeeping/tax-quarters/:quarter` (e.g. `2026-Q4`), `POST .../tax-quarters/:quarter/payment` | Month end, sales tax | 5 | **live** |
| `GET /api/bookkeeping/reports/profit-and-loss?date_from&date_to`, `/balance-sheet?as_of`, `/trial-balance?as_of` (each takes `compare` = how many earlier periods, `by` = month, quarter or year) -> `{title, period, columns, rows}` in reading order; `/account-transactions?date_from&date_to&account_id` (repeat `account_id`, or leave it out for every account) -> each account with its balances and `rows`; `/journals?date_from&date_to` -> every booked entry with `lines`, `posted_by`; `/daily-balances?account_id&date_from&date_to` -> `[{day, balance_cents}]`. All take `format=pdf`, `xlsx` or `csv` | Reports, drill-down | 5, Xero depth | **live** |
| `POST /api/bookkeeping/year-end/:year/profit-split` | Year end (Jesse only) | after 5 | **live** |
| `GET /api/bookkeeping/year-end/:year/package` (zip: reports, general ledger, COGS by card, unsold inventory, sales tax by quarter, the year's uploads) | Year end, Reports (download button) | after 5 | **live** |
| `POST /api/whatnot/shows` `{name, show_date, giveaway_cards, cards: [{card_id, listed_cents}]}`, `GET /api/whatnot/shows?status=open`, `GET /api/whatnot/shows/:id`, `POST /api/whatnot/shows/:id/results` `{results: [{card_id, result: sold\|no_bids\|cancelled, sold_cents, bundle}], giveaway_cards, post_now}` (`giveaway_cards`: low-value cards given away), `POST .../:id/pile-sales` `{cards, sold_cents, lot}` (low-value cards sold by count) and `DELETE .../pile-sales/:card_id` | Whatnot after-show (B3 A) | issue 43 | **live** |
| `GET /api/inventory/cards?status&search&sport&lot&assigned_to&location&cost_min_cents&cost_max_cents&listed_price_min_cents&listed_price_max_cents&purchased_from&purchased_to&extra_field&extra_contains&sort&descending&limit&offset` (header `X-Total-Count`; the text filters can repeat, and an empty one means not filled in; every word of `search` must match; `sort` is a `CardOut` field or `days_in_stock`), `GET /api/inventory/cards/:id`, `GET /api/inventory/cards/by-serial/:serial` -> `CardOut` `{id, serial, description, status, cost_cents, group_count, lot, purchase_date, listed_price_cents, listed_date, sport, assigned_to, location, times_shown}`; `PUT /api/inventory/cards/:id` (any of `description, sport, lot, purchase_date, listed_price_cents, listed_date, assigned_to, location`; add `sport_for_player`, a name, to put the new sport on every card with that name in its title) -> `CardOut`; a lot never mixes purchase dates, so a `lot` or `purchase_date` that would is refused | Inventory database, card details, trade, grading, show mode, pick lists | issue 16, PR 47 | **live** |
| `POST /api/inventory/import-previews` (multipart `file`, CSV or .xlsx up to 25 MB; optional `sheets`, `corrections`, `day_first`, `leave_out`, `bring_in_doubts` and `bring_in_rows`, see `routes/import_previews.py`) -> `{file_name, already_in, fields, sheets, totals, again, seen, cards, more_cards, problems, more_problems, warnings}`. Reads any inventory sheet and saves nothing | Bring in a spreadsheet (#433) | part 1 | **live** |
| `POST /api/inventory/imports` (the same form, plus `cards`, `cost_cents` and `seen` of the preview: refused when anything changed since; Jesse only), `GET /api/inventory/imports` (the latest 10), `POST /api/inventory/imports/:id/undo` (only while nothing was done with its cards) -> `{id, created_at, created_by, file_name, cards, rows, cost_cents, sold_cards, rows_left_out, rows_already_in, undone_at, can_undo, why_not}`. Books nothing | Bring in a spreadsheet (#433) | part 2 | **live** |
| `POST /api/inventory/card-scans` (multipart `front` and optional `back`: JPEG, PNG, WebP or HEIC, up to 12 MB each) -> `{player, sport, year, manufacturer, set_name, card_number, insert_name, variation, team, print_run, is_rookie, is_autographed, is_relic, grader, grade, cert_number, unsure: [field names]}` (saves nothing; `null` until the image recognition program is connected in `backend/cardlot/card_reader.py`) | Add new inventory, Add bulk inventory | Card scanning | **live** |
| Card facts: those fields, `condition` and `notes` are also in every `CardOut`, in `PUT /api/inventory/cards/:id`, and in each card of `/events/purchase`, `/trade` and `/contribution-cards`, which also take `location`, `listed_price_cents` and `listed_date` (a listed date brings the card in as Listed) | Add inventory, Card details | Card scanning | **live** |
| `GET /api/inventory/cards/filter-choices` -> `{sports, lots, assigned_to, locations, extra_fields}` (values in use; `""` when some cards have none) | Inventory database filters | inventory live | **live** |
| `GET` and `PUT /api/inventory/cards/:id` -> a `CardOut` plus `sale: {sold_date, price_cents, net_cents, fees_known, profit_before_fees_cents, profit_cents}` (`null` when not sold). Every `CardOut` also has `purchase_fees_cents` (paid on top of `cost_cents`, `null` when not known), `is_color_match` and `is_number_match`. In `/api/performance/sales`, `cost_cents` includes those fees and `profit_before_fees_cents` is new | Card details | Jesse | **live** |
| `GET /api/inventory/contents` -> `{cards, sold_in_app}` (equal when the inventory sheet can come in as new) | Inventory database: the drop area when it is empty | inventory live | **live** |
| `POST /api/inventory/clear` -> `{removed, kept, backup}` (backs up, then empties the inventory; the books and cards sold in the app stay; refused when sign-in is on) | **For testing only**, removed before CARDLOT is used for real (issue 475) | inventory live | **live** |
| `GET /api/inventory/cards/title-suggestions?search&status&limit` -> `[{title, cards}]`, up to `limit` (8) card titles, best match first (`cards` is how many cards have that title) | Inventory database search box, card title and player boxes | Jaren | **live** |
| `GET /api/names/suggestions?kind=vendor\|buyer&search` -> `[{name, times_used}]`, up to 8 names from the contacts and earlier purchases, trades, expenses and sales, best match first | Vendor, store and buyer boxes | Jaren | **live** |
| `GET /api/inventory/low-value` -> `{cards, cost_cents, no_lot_cents, books: {inventory_account_cents, cards_cost_cents, difference_cents}, sold: [{month, cards, price_cents}], idle_since, old_binders, moves: [{id, kind: added\|binder\|card\|giveaway\|sold\|returned\|lost\|counted, move_date, cards, cost_cents, note, show_id, lot, binder_serial, binder_description, entry_status}]}`; `POST .../add` `{move_date, cards, cost_cents, note, lot, payment, post_now}` (`payment: null` when 1290 holds the cost already), `POST .../binders` `{move_date, cards, description, lot}`, `PUT .../lots` `{lot, cost_cents, cards}` (how much of the pile came from a lot; books nothing), `POST .../cards` `{move_date, card, lot, bought_on, sale: {price_cents, payment_method, buyer_state, reference, post_now} \| null}` (pull one card out, and sell it too), `POST .../giveaways` `{move_date, cards, note, post_now}`, `POST .../lost` (the same body), `GET .../count?on=` and `POST .../count` `{count_date, counted, are_gone, post_now}` (a recount), `PUT .../moves/:id` `{move_date, cards, cost_cents, note, lot, keep_payment, payment, post_now}` (correct added cards), `DELETE .../moves/:id` (undo) | Inventory › Low-value cards | low-value cards | **live** |
| `GET /api/inventory/lots/changes`, `POST .../split` `{lot, new_lot, card_ids, low_value_cost_cents, low_value_cards}`, `POST .../rename` `{lot, new_name}`, `POST .../join` `{lot, into}`, `DELETE .../changes/:id` (undo). None of them books anything | Inventory › Lot tracker | issue 293 | **live** |
| `POST /api/bookkeeping/events/write-off/several` `{card_ids, reason, entry_date, given_away, post_now}` -> `{entry, cards, cost_cents, left_out, listed}`; `from_pile: [{count, price_cents, description}]` on `.../direct-sale`; `pile_refunds: [{pile_item_id, amount_cents, cards_back}]` on `.../sales/:id/refund`; `pile_items` on `GET /api/bookkeeping/sale-records` | Card table, Sell cards, Returns and lost cards | issue 292 | **live** |
| `GET /api/inventory/summary` -> `{cards_in_stock, cost_in_stock_cents, low_value: {cards, cost_cents}, cards_listed, listed_value_cents, listed_without_price, sold_this_month: {cards, sales_cents, profit_cents}, sell_through_percent, average_days_to_sell, attention: {listed_too_long, hold_unassigned, at_grader, whatnot_awaiting_payout}, stock_by_age: [{label, cards}], stock_by_sport: [{sport, cost_cents}], recently_added: [{id, serial, description}], lot_returns: [{lot, return_percent}]}` (percents and days are `null` when there is nothing to work them out from) | Inventory dashboard | Jaren | **live** |
| `POST /api/bookkeeping/events/show-cash-count` `{entry_date, reference, expected_cash_cents, counted_cash_cents}` -> entry or `null` | Show cash: close a buying show | PR 15 ask | **live** |
| `GET /api/performance/purchases?date_from&date_to&period=month\|quarter\|year` -> `[{period, vendor_id, vendor, channel, purchases, cards, cards_cents, shipping_cents, sales_tax_cents, total_cents}]`, one row per period, vendor and channel (posted purchases only, reversed ones left out; `period` is `2026-12`, `2026-Q4` or `2026`) | Performance: purchases summary | item 7 | **live** |
| `GET /api/performance/sales?date_from&date_to` -> `[{card_id, serial, description, sport, lot, channel, sold_date, price_cents, net_cents, fees_known, cost_cents, profit_cents, days_to_sell}]` (sales kept, in the app or from the inventory sheet; `channel` is `unknown` when the sheet does not say) | Performance, Inventory › Sales, Home recent sales | item 7 | **live** |
| `GET /api/performance/expenses?date_from&date_to` -> `[{month, account_id, code, name, amount_cents}]` (booked, without the cost of cards sold) | Performance | item 7 | **live** |
| `GET /api/performance/data-check` -> `{cards, recorded_sales, sold_without_sale, booked_expenses, booked_purchases}` | Performance: what to import when a figure is empty | item 7 | **live** |
| `GET /api/performance/lots` -> `[{lot, bought_on, cards_sold, cards_lost, cards_in_stock, cost_cents, received_cents, in_stock_cost_cents, listed_value_cents, paid_back_on, sales_missing}]` | Performance › Lots, Inventory › Lot tracker | item 7 | **live** |
| `PUT /api/performance/sheet-channel` `{card_ids, channel}` -> `{changed}` (where sales from the inventory sheet happened) | Performance › Channels | item 7 | **live** |
| `GET /api/performance/goals`, `PUT .../goals` -> `{sales, profit, cards, days}` (a month; cents, cards sold, or the most days to sell; `null` is no goal; only the fields sent change) | Performance › Goals | item 7 | **live** |
| `GET /api/performance/outside-analytics/:source` (`ebay`, `whatnot` or `youtube`) -> `{state: not_connected\|ready\|error, error, figures, show_title, show_date}` (`figures`: eBay `impressions`, `impressions_before`, `impressions_90_days`, `click_through_percent`; Whatnot `viewers`, `impressions_last_show`, `impressions_show_before`, `impressions_90_days`; YouTube `views`, `subscribers`; kept 15 minutes) | Performance › Marketing, Home | Jaren | **live** |
| `POST /api/sabo/price-checks` `{card_ids}` (up to 50) -> `{sold_state, listed_state, error, checks: [{card_id, sold, listed, seen_sold_price_cents, basis: sold\|seen\|listed\|none, market_cents, paid_percent_less, sell, suggested_price_cents, title_too_vague, sold_search_url, photos}]}` (`sold` and `listed` are `{price_cents, title, url, sold_on}` or `null`; states are `ready`, `not_connected`, `not_approved` or `failed`); `PUT /api/sabo/cards/:id/seen-sold` `{price_cents}` | Sabo's eBay seller assistant | Sabo seller | **live** |
| `PUT /api/sabo/cards/:id/photos/:side` (`front` or `back`, multipart `file`: JPEG, PNG, WebP or HEIC, up to 12 MB; HEIC is kept as JPEG), `GET` the same path for the picture | Sabo's eBay seller assistant; card details can use it too | Sabo seller | **live** |
| `POST /api/sabo/listings` `{card_id, price_cents, condition}` -> `{listing_id, url, price_cents, is_test}` (puts the card on eBay now) | Sabo's eBay seller assistant | Sabo seller | **live** |
| `GET /api/sabo/ebay` -> `{environment, connected, ready_to_list}`, `POST .../ebay/sign-in` -> `{url}`, `POST .../ebay/finish` `{address}`, `GET .../ebay/listing-choices`, `PUT .../ebay/listing-settings` `{payment_policy_id, return_policy_id, shipping_policy_id, zip_code}` | Connecting eBay (Jesse only) | Sabo seller | **live** |
| `POST /api/sabo/ebay/matches` -> `{listings, matched, not_sure, not_in_cardlot, skipped, not_on_ebay}` (reads our own live listings and saves those whose Custom Label is a serial), `POST .../matches/confirm` `{picks: [{ebay_item_id, card_id}]}` -> the same lists, `PUT .../matches/skipped` `{ebay_item_id, skipped}` | Sabo › Operations: match your eBay listings | #474 | **live** |
| `GET /api/connections/ebay-notices` -> `{address, verification_token}` (approver only; 404 until the receiver is set up) | Connections: what to paste at eBay (#440) | #462 | **live** |
| `GET /api/events` (card shows and Whatnot streams), `POST /api/card-shows/plan`, `GET`, `PUT` and `DELETE /api/card-shows/:id` (the last two only while planned), `POST .../:id/start` `{start_cash_cents}` (left out: a shopping trip, with no cash box to count at `close`), `PUT .../:id/sales`, `buys` or `trades/:client_id` (the correct one takes its place in one save, also after the show), `GET .../:id/results` (the stats page, and the recap of #235; money that never came gives one notice, services/show_money.py; the show is in the books when its `state` is `done` and `waiting_entries` is 0), `GET .../:id/booking` -> `{entries: [{client_id, what, parts: [{label, cents}]}], totals, booked, version}` and `POST .../:id/book` `{version}` (the final OK: all of it goes into the books, or nothing), `GET .../to-wrap-up` (shows not in the books yet), `PUT .../:id/drafts/:client_id` `{kind, content, device_id, device, take_over}` and `DELETE` (what is half typed, on no books) | Events | 2 | **live** |
