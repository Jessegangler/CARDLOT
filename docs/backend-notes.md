# Backend notes

Every screen in the mockup carried a BACKEND note saying what the real server must provide.
They live as comments next to the view they describe. This page indexes them by feature so the API
can be planned in one place. Regenerate with `python3 scripts/backend_notes.py` after editing a note.

## app

- `src/app/AppHeader.tsx`: BACKEND (bell): GET /notifications?user=me -> latest, unread count. Open = PATCH /notifications/:id {read:true} + navigate to link. Mark all = POST /notifications/read-all (needs the confirm step). Every action also writes audit_log (shown in History).
- `src/app/AppHeader.tsx`: BACKEND (waffle): theme = PATCH /users/me {theme}; loaded at sign-in so each partner gets their own theme. Settings pages are not designed yet.
- `src/app/AppView.tsx`: BACKEND (Home): signed-in user from session. Highlights = GET /insights/highlights (computed from sales + marketing metrics, see Performance). Rolling calendar = GET /events?from=today&days=14.
- `src/app/AppView.tsx`: BACKEND (Calendar): table events {id, title, type, start, end, repeat rule, weekdays, ends, notes, reminders[]}. GET /events?month=; POST/PATCH /events. Repeats expanded server-side. Reminders create notifications.
- `src/app/AppView.tsx`: BACKEND (Login): username per partner + second step code (B11 B). Session sets 'me' and role (Jesse = bookkeeping approver).
- `src/app/AppView.tsx`: BACKEND (Notifications page): Inbox = GET /notifications?type&unread. History = GET /audit-log?q&from&to&type (append-only, never edited or deleted; every create/approve/move/cross-off/read writes one row).
- `src/app/AppView.tsx`: BACKEND (Performance): all numbers come from posted sales + journal_lines + cards (cost) for the period. Filters (lot, channel, sport) are query params on GET /analytics/summary?from&to&lot&channel&sport. Replace perfData() with that API. Calculations noted next to each block.
- `src/app/AppView.tsx`: BACKEND (Inventory, flowchart page 7): table cards (serial CL-000000, details, sport, status Hold/Listed/Sold, location, cost = price paid + grading, lot, listed price/date, photos). Status changes write audit_log.
- `src/app/AppView.tsx`: BACKEND (bulk add, 7c): draft batch saved as purchases {status: draft} + rows. Publish = POST /purchases/:id/publish: assigns next serials, status Hold, creates ONE purchase event for Bookkeeping (B1 A: cards to 1290, shipping 5300, tax 6391). Check: sum of row prices = total paid.
- `src/app/AppView.tsx`: BACKEND (card details): GET /cards/:serial. Edit (unlock) = PATCH /cards/:serial, writes audit_log; sport picker updates cards.sport.
- `src/app/AppView.tsx`: BACKEND (add one card, 7c): same as bulk add with one row.

## bookkeeping

- `src/features/bookkeeping/BookkeepingView.tsx`: BACKEND: tab badges = GET /books/summary -> { payoutsWaiting, feedLinesUnmatched }
- `src/features/bookkeeping/BooksDashboard.tsx`: BACKEND: GET /accounts?type=bank -> per account: last statement balance + date, book balance, count of unreconciled feed_lines (B7)
- `src/features/bookkeeping/BooksDashboard.tsx`: BACKEND: live bank feed status + Connect flow. See "Live bank feed" notes in booksVals().
- `src/features/bookkeeping/BooksDashboard.tsx`: BACKEND (B11 A, click 1): POST /books/upload (multipart, one or many files). Server detects the file from its header row (B10 C column maps), refuses duplicates (same payout ID / same feed line) and unknown files with a reason, never half-imports. For a payout file: sort lines (B2 D / B3), match orders to cards (Custom Label = serial, then eBay Item ID, then title suggestion), read each card's cost (price + grading), build DRAFT payout entry + DRAFT COGS entry, look for the bank deposit in feed_lines. Streams the steps below, then opens the payout.
- `src/features/bookkeeping/BooksDashboard.tsx`: BACKEND: GET /payouts?status=Draft
- `src/features/bookkeeping/BooksDashboard.tsx`: BACKEND: account watchlist = sum of posted journal_lines per account for this month and year to date
- `src/features/bookkeeping/BooksDashboard.tsx`: BACKEND: GET /books/review-list + GET /books/problems (nightly job: payout with no deposit, card sold twice, hold not released, payout not requested, recurring charge changed) (B0, B11 B)
- `src/features/bookkeeping/ChartOfAccountsView.tsx`: BACKEND: see the chart-of-accounts notes in booksVals(). 124 rows and YTD come from the real Xero export and Journal Report.
- `src/features/bookkeeping/MonthEndView.tsx`: BACKEND: GET /periods/2026-12/close-checks -> each check computed live (B8 A). POST /periods/2026-12/lock (role=Jesse, all checks green). Unlock needs a reason in audit_log.
- `src/features/bookkeeping/MonthEndView.tsx`: BACKEND: GET /tax/quarters/2026-Q4 -> sales where channel in (direct, in person) and buyer_state=MI (B8 B). eBay and Whatnot excluded (marketplace collects).
- `src/features/bookkeeping/PayoutReview.tsx`: BACKEND: GET /payouts/:id -> header, payout_lines joined to sales + cards, matched feed_line, attached file, two DRAFT journal entries
- `src/features/bookkeeping/PayoutReview.tsx`: BACKEND (Sabo in Bookkeeping): every field Sabo filled carries source + rule in the draft (payout_lines.match_method = item_code | title_pick | manual). Purple = filled by Sabo. Approve stays disabled until the reviewer ticks "I reviewed what Sabo filled" (stored as reviewed_by / reviewed_at on the draft, written to audit_log).
- `src/features/bookkeeping/PayoutReview.tsx`: BACKEND: sold-after-fees = price + shipping − order fees − order labels; profit = that − card.cost (B2 C). Yellow row = no Custom Label / Item ID match: show title suggestions, never guess.
- `src/features/bookkeeping/PayoutReview.tsx`: BACKEND: two DRAFT journal entries: 'eBay Payout [ID]' and 'COGS - eBay payout [ID]'. Debits = credits. POST /payouts/:id/approve posts both, sets cards Sold, reconciles the feed_line, attaches the CSV. Never posted apart (B11 A).
- `src/features/bookkeeping/PayoutReview.tsx`: BACKEND: checks computed server-side on every draft (B2 C). Any failed check keeps it Draft and disables Approve.
- `src/features/bookkeeping/ReconcileView.tsx`: BACKEND: GET /accounts/:id/reconcile -> statement balance, book balance, unmatched feed_lines (B7 C). Difference must be 0 to close the month.
- `src/features/bookkeeping/ReconcileView.tsx`: BACKEND: POST /feed-lines/approve-matched
- `src/features/bookkeeping/ReconcileView.tsx`: BACKEND: GET /feed-lines?account=bank&status!=Reconciled. Bank CSV columns: Date, Description, Amount (B7 D). Duplicates = same date+description+amount+balance.
- `src/features/bookkeeping/ReconcileView.tsx`: BACKEND ("What is this?", B11 A2): fixed list of CARDLOT's own events. Picking one opens that event's form prefilled from the line (date, amount, account, payout ID / order number parsed from text). OK = POST /events/:type (+COGS if cards sold) and reconcile the line. "Remember" = POST /rules { match pattern, event, detail } used as a suggestion next time. Manual journal is role=Jesse only.
- `src/features/bookkeeping/ReconcileView.tsx`: BACKEND: GET /rules (saved matching rules, B7 B)
- `src/features/bookkeeping/ReportsView.tsx`: BACKEND: GET /reports/:key?from&to&compare=prev -> rows from posted journal_lines (cash basis, B10 A). Each account row links to GET /reports/:key/drill?account&from&to. Export: GET /reports/:key.xlsx|.pdf|.csv in Xero's titles and columns (B11 B). All 14 reports: B9 C.
- `src/features/bookkeeping/XeroImportView.tsx`: BACKEND: see the parser notes in booksVals() ("Import from Xero"). Upload -> parse -> map accounts -> checks -> commit as locked journals, all or nothing.
- `src/features/bookkeeping/YearEndView.tsx`: BACKEND: POST /year-end/2026/build (role=Jesse; the real build requires December locked). Every report from locked books, xlsx + pdf, Xero layouts, zipped as 'CARDLOT Year-End 2026.zip' with the 6 folders below (B11 D). Accountant login = read-only role for Schultz Tax.

## home

- `src/features/home/HomeView.tsx`: BACKEND (to-do + sticky notes): tables tasks {id, owner, text, due, done, from_note} and notes {id, to, from, text, x, y, z}. Drag note into own to-do = POST /tasks (from_note) + DELETE note. Only the owner may move a note into their to-do (server checks). Overdue job: nightly, notifies the other two partners. Every change writes audit_log.

## inventory

- `src/features/inventory/InventoryView.tsx`: BACKEND (inventory dashboard): GET /inventory/summary -> counts by status, value at cost (must equal 1290), aging, needs-review count from the importer (7b).
- `src/features/inventory/InventoryView.tsx`: BACKEND (database table): GET /cards?q&status&sort&page. Hover preview = cards.photo_front (landscape flag rotates). Row click = GET /cards/:serial.
- `src/features/inventory/InventoryView.tsx`: BACKEND (inventory analytics, 7d): GET /analytics/inventory -> value by sport/lot/status, aging buckets, sell-through.
- `src/features/inventory/InventoryView.tsx`: BACKEND (lot tracker, 7e): table lots {name, date, cost, cards}. Payback % = sum(profit of sold cards in lot) / lot cost; curve = cumulative by week.
- `src/features/inventory/InventoryView.tsx`: BACKEND (sales tab): GET /sales?from&to&channel joined to cards and payouts (Bookkeeping B2/B3).
- `src/features/inventory/InventoryView.tsx`: BACKEND (seller tools): listing helpers. eBay Custom Label must be the card serial (B2 A).

## operations

- `src/features/operations/MileageTab.tsx`: BACKEND (Log a leg): POST /mileage-legs. Miles blank -> saved_routes lookup either direction. "Fill from today's show" = Sabo's draft from the calendar event. After saving, the return leg is pre-filled.

## performance

- `src/features/performance/PerformanceView.tsx`: BACKEND (KPI tiles): sales = sum(sale.price+shipping); profit = sales − COGS − fees − labels − expenses; tx = count(sales); avg = sales/tx; margin = profit/sales; days = avg(sold_date − listed_date); fees = sum(fee lines). Delta = same metric for the previous equal period.
- `src/features/performance/PerformanceView.tsx`: BACKEND (insight bar): GET /insights/top -> rule-based first (biggest change vs last period, quota gap); later an AI summary (S.A.B.O.).
- `src/features/performance/PerformanceView.tsx`: BACKEND (monthly bars): GET /analytics/by-month?metric -> [{month, value}]. Click a bar = GET /sales?month to list the sales inside it; hovering a sale highlights its share (value/bar total).
- `src/features/performance/PerformanceView.tsx`: BACKEND (donut): GET /analytics/breakdown?dim=sport|team|channel|lot -> [{key, value}]. Click a slice sets that filter for the whole page.
- `src/features/performance/PerformanceView.tsx`: BACKEND (needs attention): nightly job rules: behind quota (goals table), listed 30+ days with no sale (cards.listed_date), lot payback % (lots: sum sold profit / lot cost), fee change vs last month. 'Send note now' = POST /notes.
- `src/features/performance/PerformanceView.tsx`: BACKEND (fees and expenses): GET /analytics/expenses?from&to -> sum of journal_lines by expense account (6041, 6042, 5300, 6160, supplies, 6440 mileage) with month-by-month rows.
- `src/features/performance/PerformanceView.tsx`: BACKEND (outside analytics): later integrations: eBay Analytics API (impressions, CTR), Whatnot stream stats, YouTube Data API. Store daily snapshots in marketing_metrics.

## sabo

- `src/features/sabo/ClosingSoonTab.tsx`: BACKEND (my deal alerts): GET/PUT /me/deal-alert-rule. Rules and send logic are in the DEAL ALERT RULES note in saboVals(). Phone verify = POST /me/phone/verify (code by SMS).
- `src/features/sabo/SaboView.tsx`: BACKEND (Sabo header + overview): GET /sabo/summary -> counts per pillar (same queries as each tab) + last 20 rows of audit_log where actor = 'sabo' or action came from a Sabo draft.
- `src/features/sabo/SaboView.tsx`: BACKEND (Sell on eBay = price watch): GET /sabo/price-watch -> every Hold / Listed / At grader card with { market, compsCount, upVsCost, suggestion, suggestedPrice }. Suggestion rules are in saboVals() calc(). Sorted: list now, raise, drop, under floor, ok, none. "List on eBay" opens the card with the eBay draft filled.
- `src/features/sabo/SaboView.tsx`: BACKEND (Closing soon = deal finder, Sabo "Acquisitions"): GET /sabo/deals -> auctions ending in the next 30 minutes that match a card we know, with market and maxBid. Full job steps are in the CLOSING SOON note in saboVals(). NOTIFY ONLY: "Open on eBay" opens eBay; the partner bids by hand. Watching / Skip are saved per item and logged.
- `src/features/sabo/SaboView.tsx`: BACKEND (Buy check, Sabo "Acquisitions"): POST /sabo/buy-check { photo | text, ask } -> { match, comps, market, maxBuy, verdict }. maxBuy = market x (1 − 0.15 fees − 0.30 margin) − $0.75 supplies. Verdict: ask <= maxBuy BUY · ask <= maxBuy x 1.3 COUNTER at maxBuy · else PASS. "Bought it" writes a draft row to a show lot (lots + bulk add), not to the books. The partner finishes it in Bulk add (7c).
- `src/features/sabo/SaboView.tsx`: BACKEND (Show day autopilot, Sabo "Operations"): trigger = a calendar event of type 'show' within 24 hours. Draft = to-dos per role (Lucas run sheet + cash box, Jaren ships, Jesse deposits cash and checks the mileage leg) + run sheet of Hold cards with floor and ask prices. "Add these to-dos" POST /tasks (one per row) + a notification to each partner. Mileage = a draft leg in the Operations hub Mileage log (one home for mileage).
- `src/features/sabo/SaboView.tsx`: BACKEND (Shipping watch): sold cards without tracking. ship_by from the order (eBay handling time). Reminder to Jaren 24 h before ship_by; red when due today. "Mark shipped" later = upload tracking to eBay (Fulfillment API shipping fulfillment) and set card.shipped_at.
- `src/features/sabo/SaboView.tsx`: BACKEND (Deadlines): calendar events of type tax / renew / dead + month-end lock (B8 A) + year-end package (B8 C). Sabo adds each deadline's checklist as to-dos for its owner 7 days before (or on click). Michigan sales tax due date: confirm with Treasury when building; shown as "to confirm".
- `src/features/sabo/SaboView.tsx`: BACKEND (Whatnot groundwork only, do not build the integration yet): - listings table already has a channel column ('ebay' now, 'whatnot' later). Same draft fields are reused. - Whatnot's seller API was a closed beta in the concept doc: confirm access before any work. Fallback = CSV export in Whatnot's bulk upload format. - Until then: partner lists by hand in the Whatnot app, then sets the card to Listed with Assigned to = Whatnot.
