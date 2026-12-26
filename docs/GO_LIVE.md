# Going live: doing CARDLOT's bookkeeping in the app

Step by step, from an empty install to the first locked month. Each step names the screen in
**Bookkeeping** where it happens. Everything is stored in one data folder: the database, every uploaded
file and the backups.

## 1. Install once

Backend (Python 3.11+) and frontend (Node 20+), from the repo root:

```
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -e .
cd ../frontend
npm install
```

Pick a data folder outside the repo and use it every time. Not a synced cloud folder: syncing the database while it is
in use can damage it. Its backups go to one instead (see [Backups](#backups)).

```
export CARDLOT_DATA_DIR=~/CARDLOT-data
```

## 2. Make the logins

One login per person. Only the approver can post, reverse, reconcile and lock.

```
cd backend && . .venv/bin/activate
python -m cardlot.manage add-user jesse approver --name Jesse
python -m cardlot.manage add-user lucas partner --name Lucas
python -m cardlot.manage add-user jaren partner --name Jaren
python -m cardlot.manage add-user accountant accountant     # read-only, for the year-end review
```

Only the first login needs a command. The approver can invite everyone else under **Settings › Users and roles**, and
switch a login off or hand CARDLOT over there too.

Each command asks for that person's password: 15 characters or more, such as a few words in a row, and not one from a
known break-in. Passwords made before this rule keep working. After 5 wrong tries the next one has to wait, a minute at
first and 15 at most.

## 3. Start the app

Two terminals, both with `CARDLOT_DATA_DIR` set as above:

```
cd backend && . .venv/bin/activate && uvicorn cardlot.api:app     # the API on port 8000
cd frontend && npm run dev                                         # the app on http://localhost:5173
```

Sign in, then open **Bookkeeping**.

**Sign-in is off while we are testing.** By default nobody sees the sign-in screen: the browser on the same computer
is signed in as the approver, and the audit log records each use. Other computers still have to sign in.
**Before going live, turn it on:** set `CARDLOT_SIGN_IN=on` (Windows: `set CARDLOT_SIGN_IN=on`) before starting the
API, every time, and restart it. Everyone then needs a login from step 2.

**The tools for clearing data are only in the practice copy**, under **Settings › Beta testing**. The server refuses
them in the real CARDLOT, so there is nothing to remove before going live (`backend/cardlot/development/README.md`).

**Updating CARDLOT on a Windows PC (#257):** click **Update CARDLOT**, on the "newer version" note, in **Settings ›
Backups**, with the practice copy closed. The page says which step it is on and comes
back by itself. It works only on the PC itself, when CARDLOT was opened with `start-cardlot.bat`, and not during a card
show or a Whatnot show. If CARDLOT won't open, `scripts\update-cardlot.bat` does the same with a double-click.
It checks (right branch, no local changes, GitHub reachable, disk space), asks once, saves a checked backup, closes
CARDLOT, moves to the newest `claude/restructure-app` with `git merge --ff-only`, installs only when
`backend/pyproject.toml` or `frontend/package-lock.json` changed, and opens CARDLOT again. If a step fails, it puts back
the old code (`git reset --keep`), what it had installed, and the backup when the new version had started. If the PC
switches off halfway, the next `start-cardlot.bat` goes back first. The first update that brings the script to a PC is
by hand: close both windows, `git pull` on `claude/restructure-app`, run the installs from step 1, and start again.

## 4. Bring the history in (once)

**Not coming from Xero, or starting without the old entries?** Use **Start your books**, on **Imports and exports**. It
takes a trial balance from QuickBooks, Xero or another program, a spreadsheet with a balance per account, or, for a
business without books, a few typed amounts. All of it becomes one entry, dated the day before the first day in CARDLOT.
Bring in the chart and the cards first, and after it only statements from the first day on. The steps below are for
bringing in every past entry from Xero; a business does one or the other. **Every past entry from QuickBooks** comes in
from its Journal report, exported to Excel: choose it under **Import a file** and say where each account goes. Its entries
can't be changed or taken out afterwards, so make a backup first.

Open **Accounting › Imports and exports** in **Bookkeeping** (also under the business name, top left). Its
"Import a file" form asks what each file is (and, for the Journal Report, the dates it covers), and refuses a
file of another kind. Beside it, the go-live steps below show what is already in. The inventory sheet does not need the
books: it can come in first, last, or on its own. Do the others in this order.

0. **Chart of accounts.** A new install starts with an empty chart. Import the chart exported from Xero
   (Accounting > Chart of accounts > Export), or use the recommended chart on the Chart of accounts screen. After an import, the Chart of
   accounts screen lists any accounts the app books to that your chart lacks (Venmo, the Whatnot accounts);
   add them with one click.
1. **Xero Journal Report** (`.xlsx`). In Xero, run Reports > Journal Report from the first day of the books to
   today, and export it to Excel. Give the same dates in the form; a journal outside them refuses the file. Every journal comes in locked, as read-only history. The app refuses
   unbalanced journals and journals it already has. Accounts deleted in Xero come in as inactive.
   When your chart doesn't show what kind one was, the app asks you to add it first.
2. **Inventory sheet** (the Google Sheet downloaded as Excel or CSV). Every column comes in, and sold cards keep their
   sold date, price and price after fees, for Performance. The app also reads the year, maker, set, player, parallel,
   grade and more from each card's title. What it is not sure of stays blank. Importing the sheet again adds no cards
   and changes nothing that is filled in: it only fills in blanks. A "Price after fees" lower than the purchase price
   is taken as a typing slip and left out.
   Once the cards and the Journal Report are both in, the result line of the second one shows the cost of unsold
   cards next to the 1290 Card Inventory balance from Xero. If they differ, find the cards behind the difference, then book a manual journal for what is left (**Journals**).
   **The low-value cards** that are not on the sheet go in under **Inventory › Low-value cards**, as one count and one
   total cost. Choose "Yes, it is in Card Inventory (1290)" when Xero already has their cost; the form warns when 1290
   has no room for it. Do this before you book a journal for the difference.
3. **Bank statement CSVs** covering the months already in Xero. The form asks which account a statement is for, and
   refuses a file whose layout belongs to another one. In **Reconcile**, lines that agree with a Xero
   journal show it as the suggestion: click "OK every suggested match", then code anything left.
4. **PayPal and Venmo statements**, the same way. See [PayPal](#paypal-statements) and [Venmo](#venmo-statements).

eBay payout files that Xero already booked are refused with "already in the Xero history". That is expected.

### Practice copy

Before trusting CARDLOT without Xero, Jesse does a real month in a practice copy and compares it with Xero. The steps
are in [issue #141](https://github.com/Jessegangler/CARDLOT/issues/141).

Double-click `scripts\start-practice-copy.bat`. It opens a second CARDLOT at <http://localhost:5273>, with the words
"Practice copy" in yellow across the top of every page. It is safe to run next to the real one:

- Its data is in `CARDLOT-practice-data` in your user folder. The first time, it makes that folder, and it starts empty.
  It refuses to open a folder it didn't make.
- Its web address is its own, so the mileage legs, open shows and goals that the browser keeps are its own too.
- The bank, eBay, Whatnot and YouTube connections are off in it, even when their keys are set.

To stop it, close its two black windows. To start over, or to load a made-up business, use **Settings › Beta testing**.

## 5. Every week

1. **Dashboard**: drop the new eBay payout CSVs and bank statement CSVs. You can drop several at once.
2. **Payouts**: open any payout marked "Needs review". For an order line with no card, click "Pick the card"
   and choose a suggestion, or type the serial. Then approve. A clean payout imported by the approver posts
   by itself.
3. **Reconcile**: click "OK every suggested match". Then, for each line left:
   - OK its suggestion;
   - or "Code to an account", optionally saving a rule so the next line like it is suggested;
   - or "Split", for one line that covers several accounts, such as eBay charging a refund to the bank.
4. **Journals**: post the drafts that Lucas and Jaren started.

### PayPal statements

1. In PayPal's business account: **Activity › Download** (or **Reports › Activity download**).
2. Transaction type **All transactions**, the dates, format **CSV**. Then **Create report**, and download it when it is
   ready. Not "Completed payments": without the other rows the balances don't follow, and CARDLOT refuses the file.
3. Under **Customize report fields**, keep Date, Type, Status, Currency, Gross, Fee, Net, Transaction ID, Reference Txn
   ID, Balance and **Balance Impact**. CARDLOT says which column is missing.
4. In CARDLOT: **Imports and exports**, choose the statement and the account PayPal.

A payment comes in as two lines: what the buyer paid, which matches the sale, and PayPal's fee, for 8201. If the fee was
typed with the sale, OK on one of them matches both. If not, OK the payment first, then the fee: it goes on the sale too.
A withdrawal opens as a transfer to the bank. After OK, the bank's line for it finds that same transfer. Dates may
overlap with an earlier file: nothing comes in twice. Pending and declined rows stay out until a later file has them as
completed. A line marked "Check first" says why it needs a look; "OK every suggested match" leaves it alone.
**Compare the first real file with PayPal's own page before booking its lines:** the layout was worked out without one.

### Venmo statements

1. On venmo.com, switch to the **business profile**, open **Statements**, pick the month and choose **Download CSV**.
   One file per month. A personal profile's statement is refused.
2. In CARDLOT: **Imports and exports**, choose the statement and the account Venmo. If Venmo isn't in the list, add it on
   the **Chart of accounts** screen first: it is one of the accounts missing from Xero's chart.

As with PayPal, a payment is two lines, and Venmo's fee is for 6040. Venmo's dates are in UTC; CARDLOT turns them into
your business's own time zone. A payment made from a bank or card instead of the Venmo balance is marked "Check first",
because the bank's statement has it too: book the payment on this line, and the bank's own line as a transfer to Venmo.
**Compare the first real file with Venmo's own page before booking its lines.**

### Live bank feed (optional)

With a Plaid account the bank's lines arrive by themselves, so bank statement CSVs are only a backup.

1. Sign up at [dashboard.plaid.com](https://dashboard.plaid.com/signup) and apply for the free Trial plan (real
   banks, up to 10 connections ever: removing one does not free its place).
2. Start the API with `PLAID_CLIENT_ID`, `PLAID_SECRET` and `PLAID_ENV=production` set, using the keys from the
   Plaid dashboard. Keep them out of the repo and out of chats. If the secret changes, the bank stays
   connected: its sign-in is locked with [CARDLOT's own key](#cardlots-own-key).
3. In **Bank accounts**, connect the account and sign in on the bank's page.

CARDLOT checks when it starts and every 4 hours; Plaid itself looks at the bank only about one to four times a day.
Only settled transactions come in. A line that is also in a statement CSV is kept once.

If the transactions stop coming for any reason (the bank wants a new sign-in, Plaid can't reach the bank, the keys are
missing), everyone gets a notification under the bell, and again every day until it works. CARDLOT has to be running
to notice.

`PLAID_ENV=sandbox` uses Plaid's pretend banks. Try it only with a separate test `CARDLOT_DATA_DIR`, because the
pretend transactions land in the books like real ones.

### Sabo and eBay (optional)

Sabo's selling assistant (Inventory, bottom of the left menu) lists cards on eBay.

1. Join the [eBay Developers Program](https://developer.ebay.com) and create a **Production** keyset. eBay turns the
   keys on after you subscribe to its account deletion notices, under Application Keys. **Don't apply for the exemption:**
   it is only for apps that keep no eBay data, and CARDLOT keeps order numbers and payouts. Follow
   [receiver/README.md](../receiver/README.md) for the address eBay asks for: it is set up once.
2. Next to the App ID, open **User Tokens**, "Get a Token from eBay via Your Application", and add a redirect name
   (RuName).
3. Start the API with `EBAY_CLIENT_ID` (App ID), `EBAY_CLIENT_SECRET` (Cert ID), `EBAY_REDIRECT_NAME` (RuName) and
   `EBAY_ENV=production` set. Keep them out of the repo and out of chats. If the Cert ID changes, eBay stays
   connected: the sign-in is locked with [CARDLOT's own key](#cardlots-own-key).
4. On eBay, save a payment, a return and a shipping policy (Business policies).
5. Open Sabo, sign in on eBay, paste back the address of the page you land on, and pick the policies.

The sign-in asks for every permission CARDLOT will use, all at once, so it only has to be done once: listing and
policies (`sell.inventory`, `sell.account.readonly`), listing figures (`sell.analytics.readonly`), seeing and changing
orders (`sell.fulfillment.readonly`, `sell.fulfillment`), payouts and fees (`sell.finances`), messaging buyers
(`commerce.message`), cancelling orders (`sell.cancellation`), seeing "item not received" claims
(`sell.inquiry.read`, #318) and reading your own live listings (`sell.listing.read`, #474). Check under Application Keys, "OAuth Scopes", that the
keyset has all of them. If eBay refuses the sign-in because one is missing, add it to the keyset, or use "Sign in for
listing only" under the refusal: listing works, and orders, payouts and messages stay by hand until the keyset has them.
If only the claims permission (`sell.inquiry.read`) or the listings one (`sell.listing.read`) is missing, use "Sign in
without lost-mail claims" under the refusal: it leaves out both, so listings already on eBay can't be matched. If only cancelling orders (`sell.cancellation`, for a card that sold
twice, #231) is missing, use "Sign in without cancelling orders" under the refusal: everything else works, and orders are
cancelled on eBay's own page. A sign-in from before this permission was added has to be done again to cancel orders.

**Listings already on eBay:** once connected, open Sabo › Operations, "Match your eBay listings". A listing whose Custom
Label is a card's serial matches by itself, and you pick the card for the others. It changes nothing on eBay, and you can
run it again at any time. A sign-in from before this was added has to be done again first.

Sabo suggests a price only from our own sales of the same card away from eBay, in the last 180 days. Nothing from eBay
is used for advice, because eBay's rules don't allow it (#265). "See this card on eBay" opens eBay's own search for a
person to look at.

`EBAY_ENV=sandbox` (the default) uses eBay's pretend site: test listings go there and never change a card.

### Outside analytics (optional)

Performance, Marketing and the home page show figures from eBay, YouTube and Whatnot. Until one is connected, a "Not
connected yet" note stands in its place. CARDLOT only reads them, and each one works without the others. Keep every key out of the repo and out of chats, and restart the API after setting one.

- **eBay**: connect eBay for Sabo (above). An eBay sign-in from before these figures were added has to be done again.
- **YouTube**: in the [Google Cloud console](https://console.cloud.google.com), make a project, turn on the YouTube
  Data API v3 and create an API key limited to that API. Set `YOUTUBE_API_KEY`, and `YOUTUBE_CHANNEL` to the channel's
  @name.
- **Whatnot**: the account owner makes a personal access token on
  [Whatnot's developer page](https://www.whatnot.com/dashboard/developer?tab=tokens) with only `read:shows` and
  `read:reports`. Set `WHATNOT_API_TOKEN`. When the token expires, make a new one.

### Card pictures and scanning

**Scan card / add photos**, on "Add new inventory" and "Add bulk inventory", puts pictures on the cards: take them with
a phone, pick many at once, or drop them on the form. iPhone photos (HEIC) are kept as JPEGs.

- **A card scanner:** set its software to save JPEG pictures, one file per side, in one folder. In Chrome or Edge, press
  **Connect card scanner** and pick that folder. Connect it again each time the form is opened.
- **Filling in the card from its picture** waits for the image recognition program that is being written separately. It
  plugs in at `backend/cardlot/card_reader.py`, which says how. Until then a person fills in the boxes.

## 6. Every month

**Month end**: pick the month and run the checks. Fix anything marked ✗; each check says what it found.
Then lock the month. A locked month cannot change. Unlocking needs a reason, which is kept in the history.

## 7. Every quarter

**Tax › Sales tax**: pick the state and the period. The return figures are there. After paying, record the
payment.

## 8. Every year

1. Lock December.
2. **Year end**: "Split the profit" books the year's profit in equal thirds to the partners' capital accounts
   and closes their draws.
3. **Year end**: "Download the package" saves one zip for the accountant. It holds the P&L, balance sheet,
   trial balance, general ledger, cost of goods by card, unsold inventory on Dec 31, sales tax by state and period and
   every file behind them.

## Backups

CARDLOT backs itself up while it runs: when it starts, and then every hour, it makes a backup if the newest good one is
more than a day old. Each backup is the whole database and every uploaded file (receipts, card photos, imports), and
counts only after it passed a check. They are in `$CARDLOT_DATA_DIR/backups/`:

- `cardlot-checked-<date-time>.db` (UTC) is one backup of the database.
- `files` holds the uploaded files. Files don't change once saved, so all backups share it. The one
  exception: buyers' names are taken out of old eBay payout files ([why](EBAY_CLOSED_ACCOUNTS.md)).

When a backup fails, or the second folder below can't be reached, everyone gets a notification under the bell.

The last 14 daily ones and the last 12 month-end ones are kept. **Settings › Backups** lists them. To make one yourself,
for example before a big import, click **Save a backup now** there. That also makes one ZIP with everything in it,
`CARDLOT-backup-<date-time>.zip`: the database, receipts and photos. It can be downloaded, and the newest three are kept.
To make only the daily kind, run:

```
cd backend && . .venv/bin/activate && python -m cardlot.manage backup
```

**Keep a second copy off the computer.** Without it, a broken disk takes the books and every backup. In **Settings ›
Backups**, click **Choose a second place** and pick OneDrive, Google Drive or a plugged-in drive, or type a folder. The
newest backup is copied there at once, and no restart is needed. It must be a **private** place, never a shared folder:
anyone who has the file can read the books, bank lines and buyers' details. The page says when the last outside copy was
made. A drive that is unplugged catches up when it is back.

A folder set in Windows with `CARDLOT_BACKUP_DIR` still works, but the one picked in Settings wins. CARDLOT refuses a
folder inside the repo or the data folder.

### Restoring a backup

In **Settings › Backups**, under **Restore a backup**, drop a `CARDLOT-backup` ZIP or pick a backup from the list. It
shows what is in it and what would be lost. Type RESTORE, then close both CARDLOT windows and start CARDLOT again: the
restore happens at that start. Today is saved first, and **Undo** puts it back.

Afterwards nothing goes to eBay until the cards sold, listed or added since the backup are settled, on the list in the
same place. The bank feed catches up by itself.

**When CARDLOT won't open**, restore with the command instead:

1. Close CARDLOT: both windows, backend and frontend.
2. Pick the backup in `$CARDLOT_DATA_DIR/backups/`. The date and time in its name are UTC. On a new computer, use the
   second folder instead: it holds the same files. A `CARDLOT-backup` ZIP works too, and has everything in one file.
3. Restore it, with `CARDLOT_DATA_DIR` set as always:

   ```
   cd backend && . .venv/bin/activate
   python -m cardlot.manage restore <the backup file>
   ```

   On Windows (`scripts\start-cardlot.bat` uses this data folder when none is set):

   ```
   cd backend
   set "CARDLOT_DATA_DIR=%USERPROFILE%\CARDLOT-test-data"
   .venv\Scripts\python -m cardlot.manage restore "%CARDLOT_DATA_DIR%\backups\<the backup file>"
   ```

4. Start CARDLOT and compare the trial balance and the number of cards with what you expect. As after a restore from
   the screen, nothing goes to eBay until Jesse lifts the hold in Settings › Backups.

It refuses while CARDLOT is running, and changes nothing when the backup is damaged. The books as they were are saved
first, as `cardlot-before-restore-<date-time>.db` in the backups folder: restore that one to go back. Uploaded files that
are missing come back from the `files` folder next to the backup, so keep the two together. Everything entered after the
backup was made has to be entered again.

On a new computer, set the bank and eBay keys again (they are never in a backup), and connect the bank and eBay again:
[CARDLOT's own key](#cardlots-own-key) isn't in a backup either.

To try it without touching the books, set `CARDLOT_DATA_DIR` to a new, empty folder first and restore into that.

## CARDLOT's own key

CARDLOT locks the saved sign-ins to eBay and the bank with a key it makes by itself. The key is in
`%LOCALAPPDATA%\CARDLOT\sign-ins.key` on Windows and `~/.config/cardlot/sign-ins.key` elsewhere, or in the folder set
with `CARDLOT_KEY_DIR`. It is never in the database, the data folder or a backup, so a copy of those opens nothing.

If someone may have seen the key, run `python -m cardlot.manage new-sign-in-key` and start CARDLOT again. The saved
sign-ins move to the new key, and nobody has to connect anything again. The old key stays in the file, for old backups.

## Never in git

The data folder holds real bank lines, payouts and buyer details. It stays out of the repo (`data/` is
ignored). Never commit or paste real exports.
