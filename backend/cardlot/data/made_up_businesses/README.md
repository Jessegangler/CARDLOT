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
the owners' shares are not run through CARDLOT yet: that is the full check at the end of #442.

**Their boxes of cheap cards (#481):** the Texas and Florida boxes come in as piles, and selling from them gives the
count, cost and money owed to the consignors that is worked out below. `test_import_piles.py` checks this. A consignor's
pile is left out of the sheet and taken in under Inventory, Consignment.

**The mixed shop (`new_york_big`) is not fully covered.** A third of its cards are Pokémon, and a sports card that works
says nothing about those:

| Step for a Pokémon card                          | Today                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------- |
| Bring in, count, cost, undo                      | Works                                                            |
| Find by its game                                 | Works, by their own column "Game", kept as an extra field        |
| List on eBay                                     | **Needs #436:** goes to the sports card category (known failure) |
| A character and language, not a player and team  | **Needs #436**                                                   |
| A sealed box or pack, and opening it             | **Needs #436**, and there is none in the file yet                |
| Sell it, at a show or by hand, and book the sale | Not tried yet: part of the full check of #442                    |

A known failure is an expected failure (`xfail`) in the test, so every run counts it. Once #436 works, that test fails
until the mark is taken off.

## Rules used (assumptions where the issues leave it open)

- **Profit** = sales without sales tax + shipping the buyer paid + consignment commission − cost of cards sold − fees −
  other costs. Buying cards is not a cost until they sell. Statement lines that are personal or transfers are left out.
- **Card cost:** a lot or pile price is shared evenly over its cards. "N/A" on a gift is $0.00.
- **Sales tax to file** is only on sales the business collected itself (not eBay or Whatnot), rounded half up per sale.
  Where the price includes tax: tax = price − price ÷ (1 + rate).
- **Odd cents (assumption, #429 leaves the rule open):** each owner gets their percentage rounded down; the cents left
  over go one each to the largest remainders, ties to the owner listed first. A loss is split the same way, with a minus.
- **A change of owners (assumption):** each sale and cost is split by the percentages in force on its date.
- **One owner:** no split, the one share is the whole profit. **S corporation:** no split at all (`null`).
- **Consignment (their own rule):** the consignor gets 70% of the price, rounded so the shop's 30% is rounded half up.
  The consignor's money is owed, not the shop's sales. Consigned cards count as cards but have no cost to the shop.
- **Pay run:** the cost is gross pay plus the employer's taxes.
- Not covered: mileage, trade-ins, refunds, grading.

## The working, by hand

**Ohio.** File: 9 single rows, a lot of 5 and 2 sold = 16 cards; $2,076.75 on hand + $120.00 sold = $2,196.75.
Profit: 955.00 + 20.00 − (145 + 62 + 16 + 48 + 410 = 681.00) − 131.67 − (22.40 + 18.99) = **120.94**. eBay collected the
tax: nothing to file. Left: 14 + 4 − 6 = 12 cards, 2,076.75 + 78 − 681 = 1,473.75.

**Texas.** Tax inside each price: 2.16 + 7.91 + 3.24 + 4.32 + 34.16 + 13.31 + 6.83 + 5.03 = **76.96**, so sales are
1,070.00 − 76.96 = 993.04. Cost 9 + 75 + 9 + 18 + 320 + 130 + 60 + 45 = 666.00. Profit 993.04 − 666.00 − 18.02 − 240.00
= **69.02**; 60% = 41.412, 40% = 27.608, so 41.41 and 27.61. Cash box 600 + 415 − 50 − 160 = 805.00.

**California.** June 1–14 (50/30/20): 244.00 − 143.00 − 22.10 − 50.50 = 28.40, so 14.20 / 8.52 / 5.68. June 15–30
(40/30/20/10): 1,455.00 − 1,030.00 − 132.20 − 154.03 = 138.77, so 55.51 / 41.63 / 27.75 / 13.88. Profit **167.17**.
Tax: 80 × 7.40% = 5.92, 175 × 9.10% = 15.93, 115 × 7.40% = 8.51, total **30.36**.

**Oregon.** 2,680.00 + 11.00 − 1,794.50 − (51.33 counter + 120.40 eBay = 171.73) − (900 + 14.75 + 450 + 1,200 pay +
91.80 employer tax = 2,656.55) = **−1,931.78**, a loss. No tax, no split.

**Florida.** Own sales 25 + 60 + 55 + 50 = 190.00. Consigned sales 30 + 195 + 60 + 30.05 + 120 + 25 = 460.05, of which
30% = 138.02 (9.02 on the 30.05) and 322.03 is owed. Profit 190.00 + 15.00 + 138.02 − 57.00 − 51.26 − 173.20 =
**61.56**. Tax on flea sales: 2.04 + 1.70 + 4.08 + 2.04 + 4.08 + 1.70 + 3.40 = **19.04**.

**New York.** File: 2,250 (ten best) + 990 × 15 + 4,000 × 2 + 10,000 × 0.25 = **27,600.00**; 600 × 2 = 1,200 already
sold. Profit 6,110.00 + 91.00 − 3,520.00 − 617.25 − 1,628.85 = **434.90**; 55% = 239.195 and 45% = 195.705, a tie, so
239.20 and 195.70. Tax with shipping: 54.28 + 34.44 + 18.70 = **107.42**. June 30 ends their business year.
