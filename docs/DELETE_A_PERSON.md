# When a person asks to be deleted: what goes and what stays

A buyer, or anyone else the business dealt with, can ask for their data to be deleted. The books must be kept for tax, so
CARDLOT takes the person out of them and keeps the figures (issue #446). The privacy policy (#448) is written from this
page, so change it together with the code: `backend/cardlot/services/person_data.py`.

## How it works

The owner types the name in Settings › Backups, "Delete a person's data". CARDLOT shows every place that has it, and the
owner ticks which ones are this person. A buyer can have the same name as a player on a card. When the name is on a card,
only the places that are surely the person are ticked. It can't be undone.

| Goes | Stays |
| --- | --- |
| The name, which becomes "deleted customer": in contacts, booked entries (also posted and locked ones), bank lines, sales, card shows, the list of workers, notes, notifications and History | Every amount, date, account and entry, and which entries belong together |
| The phone number, email or handle saved with the contact | The state, which sales tax needs |
| A bank rule that looks for the name | |
| The name in the kept copies of uploaded statements and spreadsheets | The rest of those files |
| Old names of a lot, from before it was renamed. That change can no longer be undone | The lot, its cards and its cost |
| The ready-made "Download everything" file | |

History says that a person's data was deleted, by whom and in how many places, never the name.

It is refused while a sale to them waits for payment, or a consignment with them is open.

## What it can't do by itself

- **Another spelling, a handle or an email address** in a text is only found when it is typed too. Search for each.
- **Photos and PDFs**, such as receipts and documents, aren't read. Look through those by hand.
- **Lots and piles** named after the person are listed, to rename by hand: cards are matched by those names. Rename
  first, then delete the person: a rename writes the old name into History, and the old name goes with the rest.
- **The name of an uploaded file** isn't searched, only what is in it.
- **A backup from before still has the name** until it is cleared out: daily ones for 14 days, month-end ones for 12 months
  and the newest three ZIPs. After restoring one, delete the person again. A file somebody downloaded is theirs to delete.
- **A statement uploaded again** is kept as a new copy, with the name in it. The bank lines themselves don't come back.
