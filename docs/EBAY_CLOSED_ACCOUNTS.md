# When someone closes their eBay account: what goes and what stays

eBay requires every app to delete what it holds about a person who closes their account, except what the law makes it
keep ([eBay's rules](https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion)). This is what
CARDLOT does (issue #462). The privacy policy (#448) is written from this page, so change it together with the code:
`backend/cardlot/services/closed_ebay_accounts.py`.

## How it works

eBay sends the notice to the [receiver](../receiver/README.md). On a server with several businesses the front desk picks
it up and hands it to each of them. CARDLOT picks notices up when it starts and every hour,
checks eBay's signature, does what is below, and has the receiver delete the notice. A notice that eBay didn't sign is
thrown away and changes nothing. When picking up fails for a day, everyone gets a notice under the bell.

## A buyer

There is nothing left to delete, because CARDLOT never keeps it:

- From eBay's connection it saves no buyer names, usernames or addresses.
- A payout file someone drops in can name buyers. The copy CARDLOT keeps has those columns emptied: every "Buyer …" and
  "Ship to …" column except the state, which sales tax needs. Copies from before this rule are cleaned at the next start.
- What stays is the order number, the state and the amounts, for the books.

A name that a person typed into CARDLOT, or a file they put in Documents, doesn't come from eBay and isn't touched.
The owner deletes those when the person asks: [DELETE_A_PERSON.md](DELETE_A_PERSON.md).

## The seller whose account is connected

| Goes, in their business only                                                            | Stays                                                                                                   |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| The eBay sign-in                                                                        | The books: payouts, sales, fees, order numbers and the payout files, which tax law makes them keep      |
| eBay's id for the account                                                               | The cards, their cost, photos and asking prices                                                         |
| The payment, return and shipping policies and ship-from place picked for listing        | The item number of a card eBay sold whose payout isn't booked yet, so that the sale can still be booked |
| eBay's item and offer numbers on the cards, and those of listings skipped when matching | The history of who did what, which can name an item number                                              |
|                                                                                         | The settings that aren't about the account                                                              |

Cards that were Listed go back to Hold, because their listings went with the account. Everyone gets a notice.

## Backups

- **A restored backup doesn't bring it back.** CARDLOT keeps a list of our own closed accounts, as codes that can't be
  turned back into an eBay id. It is saved with the uploaded files, so every later backup has it. At each start CARDLOT
  deletes the sign-in and listing numbers again if a backup brought them back, and cleans old payout files.
- **An older backup still holds them until it is cleared out:** daily ones for 14 days, month-end ones for 12 months and
  the newest three ZIPs. The sign-in in them is encrypted, and doesn't work once eBay closed the account.
- **A file made with "Download everything"** has the item numbers on the cards, never the sign-in. CARDLOT deletes it after
  a week. A copy somebody downloaded is theirs to delete.
