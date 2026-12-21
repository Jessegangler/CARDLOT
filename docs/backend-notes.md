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
- `src/app/AppView.tsx`: BACKEND (Inventory, flowchart page 7): table cards (serial CL-000000, details, sport, status Hold/Listed/Sold, location, cost = price paid + grading, lot, listed price/date, photos). Status changes write audit_log.
- `src/app/AppView.tsx`: BACKEND (bulk add, 7c): draft batch saved as purchases {status: draft} + rows. Publish = POST /purchases/:id/publish: assigns next serials, status Hold, creates ONE purchase event for Bookkeeping (B1 A: cards to 1290, shipping 5300, tax 6391). Check: sum of row prices = total paid.
- `src/app/AppView.tsx`: BACKEND (card details): GET /cards/:serial. Edit (unlock) = PATCH /cards/:serial, writes audit_log; sport picker updates cards.sport.
- `src/app/AppView.tsx`: BACKEND (add one card, 7c): same as bulk add with one row.

## home

- `src/features/home/HomeView.tsx`: BACKEND (to-do + sticky notes): tables tasks {id, owner, text, due, done, from_note} and notes {id, to, from, text, x, y, z}. Drag note into own to-do = POST /tasks (from_note) + DELETE note. Only the owner may move a note into their to-do (server checks). Overdue job: nightly, notifies the other two partners. Every change writes audit_log.

## inventory

- `src/features/inventory/InventoryView.tsx`: BACKEND (inventory analytics, 7d): GET /analytics/inventory -> value by sport/lot/status, aging buckets, sell-through.
- `src/features/inventory/InventoryView.tsx`: BACKEND (lot tracker, 7e): table lots {name, date, cost, cards}. Payback % = sum(profit of sold cards in lot) / lot cost; curve = cumulative by week.
- `src/features/inventory/InventoryView.tsx`: BACKEND (seller tools): listing helpers. eBay Custom Label must be the card serial (B2 A).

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
