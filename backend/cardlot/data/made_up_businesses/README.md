# Six made-up card businesses

For issue #442: businesses that work differently from ours, so "it just works" can be checked. **Everything here is made
up**: businesses, people, buyers, sellers, account numbers, prices, fees and tax rates. Player and card names are only
labels on made-up stock. The tax rates are settings typed in for the test, **not** any state's current law.

| Folder                | State | Type, owners                        | Month    | Inventory file                                              | Statement                                    |
| --------------------- | ----- | ----------------------------------- | -------- | ----------------------------------------------------------- | -------------------------------------------- |
| `ohio_one_person`     | OH    | Sole proprietor                     | Nov 2026 | Messy Excel: all in one column, a lot price, typed total    | Personal credit card, signs reversed         |
| `texas_couple`        | TX    | Couple 60/40                        | Nov 2026 | Box list with piles, price stickers, title and total rows   | Cash App export (plus a cash box)            |
| `california_four`     | CA    | LLC 40/30/20/10, one joined June 15 | Jun 2026 | Excel, two tabs (on hand, sold) with their own card numbers | Credit union: withdrawals, deposits, balance |
| `oregon_shop`         | OR    | S corp, two owners, staff           | Nov 2026 | QuickBooks-style valuation report with subtotals            | Bank: debit and credit columns               |
| `florida_consignment` | FL    | One-owner LLC, consignment          | Nov 2026 | Piles by quantity with a consignor column                   | One signed amount, losses in parentheses     |
| `new_york_big`        | NY    | Partnership 55/45, year ends June   | Jun 2026 | 15,000 rows, baseball and Pokémon, day-first dates          | Money out and money in, day-first dates      |

## How to use the files

- `about.json`: the business as its owner would set it up, with sales tax "as typed". `about_the_file` is the line that
  Settings › Beta testing shows in the practice copy (#475). A folder added here shows up there by itself.
- The inventory file is what they hold on the **morning of the 1st** of the month. Where it is `inventory.py`, call
  `build(folder)` with a temporary folder; it writes the file and returns its path. Don't commit what it writes.
- `statement.csv`: that month's lines from the account in `about.json`.
- `month.json`: what they bought, sold and spent. Money is in cents. A sale's `items` are `[card, quantity]`, where the
  card is the file's own number (or its title, where they have none), a purchase `id`, or a run `BS-00011:BS-00110`.
  `payouts` says which sales make up each deposit; `other_lines` are statement lines that are not buying or selling.
- `expected.json`: the answers. `backend/tests/test_made_up_businesses.py` works them out again from the files above.
  It uses no part of CARDLOT, so it stays an independent check of the importer and the books.

Don't tidy the inventory files or statements to suit a reader. Their mess is the point.

## What works today

**Bringing in the inventory file (#433): all six**, with the right cards, cost and cards already sold, without changing
a column, and the undo leaves the database as it was. `test_six_sheets.py` checks this. The month, the books, tax and
the owners' shares are in the full run, below.

**Their boxes of cheap cards (#481):** the Texas and Florida boxes come in as piles, and selling from them gives the
count, cost and money owed to the consignors that is worked out below. `test_import_piles.py` checks this. A consignor's
pile is left out of the sheet and taken in under Inventory, Consignment.

**The whole month, from an empty CARDLOT to the year-end package (#442):** `test_six_businesses.py` sets each business
up, brings in its file, lives its month, matches its statement and ends its year, over HTTP like the screens. It takes
under a minute and isn't part of the full run: `pytest -m six_businesses`. GitHub runs it for a pull request that says
"Closes" or "Part of" an issue of the "Beta 2" milestone, and by hand under Actions, "Six businesses", before a customer
gets a new version. What can't be done yet is an expected failure there, with its issue number:

- which pile the cards came from at a card show (Texas), so their cost is missing (#442);
- payroll, and the list of what each contractor was paid (Oregon): the pay run is booked from the statement (#434).

What their owners have to do by hand: the Ohio seller types $8.00 for each card of the lot of five, because their sheet
has the $40.00 beside the first one.

**The mixed shop (`new_york_big`) is not fully covered.** A third of its cards are Pokémon, and a sports card that works
says nothing about those:

| Step for a Pokémon card                          | Today                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------- |
| Bring in, count, cost, undo                      | Works                                                            |
| Find by its game                                 | Works, by their own column "Game", kept as an extra field        |
| List on eBay                                     | **Needs #436:** goes to the sports card category (known failure) |
| A character and language, not a player and team  | **Needs #436**                                                   |
| A sealed box or pack, and opening it             | **Needs #436**, and there is none in the file yet                |
| Sell it, and book the sale                       | Works: the New York month sells some on their website and Whatnot |

A known failure is an expected failure (`xfail`) in the test, so every run counts it. Once #436 works, that test fails
until the mark is taken off.

## Rules used (assumptions where the issues leave it open)

- **Profit** = sales without sales tax + shipping the buyer paid + consignment commission − cost of cards sold − fees −
  other costs. Buying cards is not a cost until they sell. Statement lines that are personal or transfers are left out.
- **Card cost:** a lot or pile price is shared evenly over its cards. "N/A" on a gift is $0.00.
- **Sales tax to file** is only on sales the business collected itself (not eBay or Whatnot), rounded half up per sale.
  Where the price includes tax: tax = price − price ÷ (1 + rate).
- **Odd cents (CARDLOT's rule):** each owner gets their percentage rounded down; the cents left over go to the largest
  share, and of equal ones to the owner listed first. A loss is split the same way, with a minus.
- **A change of owners:** each sale and cost is split by the percentages in force on the day it is booked. What eBay or
  Whatnot sold is booked on the day its payout lands, so S4 in California (June 11, paid June 15) has the new owners:
  `money_in` in its `month.json`.
- **One owner:** no split, the one share is the whole profit. **S corporation:** no split at all (`null`).
- **Consignment (their own rule):** the consignor gets 70% of the price, rounded so the shop's 30% is rounded half up.
  The consignor's money is owed, not the shop's sales. Consigned cards count as cards but have no cost to the shop.
- **Pay run:** the cost is gross pay plus the employer's taxes.
- **Trade:** the card they gave is sold for what it was worth, with its tax. The card they got cost what it was worth.
- **Refund:** the price of the card and its tax go back. The card comes back at its cost.
- **Grading:** what the grader costs is part of what the card cost.
- **Drive:** miles × a made-up rate, and the tolls. A cost of the last day of the month, when it is booked.

## The working, by hand

**Ohio.** File: 9 single rows, a lot of 5 and 2 sold = 16 cards; $2,076.75 on hand + $120.00 sold = $2,196.75.
Profit: 955.00 + 20.00 − (145 + 62 + 16 + 48 + 410 = 681.00) − 131.67 − (22.40 + 18.99) = **120.94**. eBay collected the
tax: nothing to file. Left: 14 + 4 − 6 = 12 cards, 2,076.75 + 78 − 681 + 25 for grading one = **1,498.75**.

**Texas.** Tax inside each price: 2.16 + 7.91 + 3.24 + 4.32 + 34.16 + 13.31 + 6.83 + 5.03 + 1.80 in the trade =
**78.76**, so sales are 1,070.00 + 25.00 − 78.76 = 1,016.24 (the trade is 23.20 of it). Cost 9 + 75 + 9 + 18 + 320 + 130 +
60 + 45 + 14 = 680.00. Profit 1,016.24 − 680.00 − 18.02 − 240.00 = **78.22**; 60% = 46.932 and 40% = 31.288, so 46.94
with the odd cent, and 31.28. Cash box 600 + 415 + 5 − 50 − 160 = 810.00. Left at cost: 206.50 + 20.00 + 6.00.

**California.** June 1–14 (50/30/20): 164.00 − 103.00 − 10.10 − 50.50 = 0.40, so 0.20 / 0.12 / 0.08. June 15–30
(40/30/20/10), with S4 and the drive (60.5 × 0.50 + 4.00 = 34.25): 1,535.00 − 1,070.00 − 144.20 − 154.03 − 34.25 =
132.52, so 53.02 with the two odd cents / 39.75 / 26.50 / 13.25. Profit **132.92**. Tax: 80 × 7.40% = 5.92, 175 × 9.10% =
15.93, 115 × 7.40% = 8.51, total **30.36**.

**Oregon.** 2,680.00 + 11.00 − 1,794.50 − (51.33 counter + 120.40 eBay = 171.73) − (900 + 14.75 + 450 + 1,200 pay +
91.80 employer tax = 2,656.55) = **−1,931.78**, a loss. No tax, no split.

**Florida.** Own sales 25 + 60 + 55 + 50 = 190.00. Consigned sales 30 + 195 + 60 + 30.05 + 120 + 25 = 460.05, of which
30% = 138.02 (9.02 on the 30.05) and 322.03 is owed. Profit 190.00 + 15.00 + 138.02 − 57.00 − 51.26 − 173.20 =
**61.56**. Tax on flea sales: 2.04 + 1.70 + 4.08 + 2.04 + 4.08 + 1.70 + 3.40 = **19.04**.

**New York.** File: 2,250 (ten best) + 990 × 15 + 4,000 × 2 + 10,000 × 0.25 = **27,600.00**; 600 × 2 = 1,200 already
sold. One card of S7 comes back: 55.00 and its tax of 4.51 go back, and it is in stock again at 30.00. Profit 6,055.00 +
91.00 − 3,490.00 − 617.25 − 1,628.85 = **409.90**; 55% = 225.445 and 45% = 184.455, so 225.45 with the odd cent, and
184.45. Tax with shipping: 54.28 + 34.44 + 18.70 − 4.51 = **102.91**. June 30 ends their business year.
