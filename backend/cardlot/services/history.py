"""The audit log as History shows it: which area each row belongs to, and one plain sentence for it.

Rows keep short codes such as ``entry.post``. The words are chosen here, when they are read, so that rows already
saved read better too when the wording improves. A code without words still shows, under System.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, Integer, Select, and_, case, cast, func, not_, or_, select
from sqlalchemy.orm import Session

from ..models import AuditLog, CardShow, EntrySource, JournalEntry, User
from . import show_posting

BOOKKEEPING, DOCUMENTS, INVENTORY, SYSTEM = "Bookkeeping", "Documents", "Inventory", "System"
LISTINGS, PERFORMANCE, PURCHASES, SALES, TASKS = "Listings", "Performance", "Purchases", "Sales", "Tasks"
SHIPPING = "Shipping"

THE_APP = "CARDLOT"
SYSTEM_USERNAME = "system"
# Written each time a browser opens the app while sign-in is off: nobody did anything.
LEFT_OUT_ACTIONS = ("user.auto_sign_in",)

ENTRY_AREAS = {
    EntrySource.PURCHASE: PURCHASES,
    EntrySource.SALE: SALES,
    EntrySource.REFUND: SALES,
    EntrySource.WRITE_OFF: INVENTORY,
    EntrySource.CONSIGNMENT: SALES,
    EntrySource.MILEAGE: "Mileage",
}


@dataclass(frozen=True)
class Wording:
    """``words`` start the sentence. Then comes the entry's reference, for entries, and the row's own detail."""

    area: str
    words: str
    with_detail: bool = True


# Journal entries: the area comes from what kind of entry it is (ENTRY_AREAS), the name from its reference.
ENTRY_WORDS = {
    "entry.draft": "Drafted",
    "entry.update": "Changed the draft",
    "entry.post": "Posted",
    "entry.delete_draft": "Deleted the draft",
    "entry.reverse": "Reversed",
    "entry.replace": "Posted a changed version of",
    "entry.void": "Voided",
    "entry.note": "Added a note to",
}

WORDINGS = {
    "account.archive": Wording(BOOKKEEPING, "Archived the account"),
    "account.create": Wording(BOOKKEEPING, "Added the account"),
    "account.delete": Wording(BOOKKEEPING, "Deleted the account"),
    "account.match": Wording(BOOKKEEPING, "Picked the account CARDLOT books to:"),
    "account.restore": Wording(BOOKKEEPING, "Restored the account"),
    "account.tax_rate": Wording(BOOKKEEPING, "Changed the tax rate of"),
    "account.update": Wording(BOOKKEEPING, "Changed the account"),
    "bank.choose_account": Wording(BOOKKEEPING, "Chose the account for the live bank feed", with_detail=False),
    "bank.connect": Wording(BOOKKEEPING, "Connected the bank"),
    "bank.disconnect": Wording(BOOKKEEPING, "Disconnected the bank"),
    "expense_kind.add": Wording(BOOKKEEPING, "Added the kind of expense"),
    "expense_kind.change": Wording(BOOKKEEPING, "Changed the kind of expense"),
    "feed.changed_after_reconcile": Wording(BOOKKEEPING, "Found a reconciled bank line the bank changed:"),
    "feed.import": Wording(BOOKKEEPING, "Imported a bank statement:"),
    "feed.live": Wording(BOOKKEEPING, "Received"),
    "feed.note": Wording(BOOKKEEPING, "Wrote a note on a bank line:"),
    "feed.reconcile": Wording(BOOKKEEPING, "Reconciled a bank line", with_detail=False),
    "feed.removed": Wording(BOOKKEEPING, "Removed a bank line the bank took back:"),
    "feed.removed_after_reconcile": Wording(BOOKKEEPING, "Found a reconciled bank line to check:"),
    "period.lock": Wording(BOOKKEEPING, "Locked a month"),
    "period.unlock": Wording(BOOKKEEPING, "Unlocked a month:"),
    "receipt.attach": Wording(BOOKKEEPING, "Attached the file"),
    "rule.create": Wording(BOOKKEEPING, "Added a bank rule", with_detail=False),
    "rule.delete": Wording(BOOKKEEPING, "Deleted a bank rule", with_detail=False),
    "rule.update": Wording(BOOKKEEPING, "Changed a bank rule", with_detail=False),
    "document.add": Wording(DOCUMENTS, "Added the document"),
    "document.version": Wording(DOCUMENTS, "Uploaded a new version:"),
    "document.expiry": Wording(DOCUMENTS, "Set when a document expires:"),
    "document.renew": Wording(DOCUMENTS, "Renewed the document"),
    "document.cost": Wording(DOCUMENTS, "What a renewal cost:"),
    "document.rename": Wording(DOCUMENTS, "Renamed a document:"),
    "document.move": Wording(DOCUMENTS, "Moved the document"),
    "document.delete": Wording(DOCUMENTS, "Deleted the document"),
    "document.restore": Wording(DOCUMENTS, "Restored the document"),
    "xero.import": Wording(BOOKKEEPING, "Imported the Xero history:"),
    "quickbooks.import": Wording(BOOKKEEPING, "Imported the QuickBooks history:"),
    "card.edit": Wording(INVENTORY, "Changed"),
    "ebay.not_received_done": Wording(INVENTORY, 'Settled a buyer\'s "it never arrived":'),
    "card.one_spelling": Wording(INVENTORY, "Made one spelling of"),
    "card.photo": Wording(INVENTORY, "Added a photo:"),
    "card.graded": Wording(INVENTORY, "Took in a graded card:"),
    "grading.change": Wording(INVENTORY, "Changed a grading submission:"),
    "grading.describe": Wording(INVENTORY, "Filled in a grading submission:"),
    "cards.clear": Wording(INVENTORY, "Emptied the inventory:"),
    "everything.clear": Wording(SYSTEM, "Cleared everything in the practice copy. The backup from before is"),
    "cards.fill_in": Wording(INVENTORY, "Filled in card details:"),
    "cards.import": Wording(INVENTORY, "Added"),
    "cards.spreadsheet": Wording(INVENTORY, "Brought in a spreadsheet:"),
    "cards.spreadsheet_rename": Wording(INVENTORY, "Renamed a spreadsheet import:"),
    "cards.spreadsheet_undo": Wording(INVENTORY, "Undid a spreadsheet import:"),
    "low_value.added": Wording(INVENTORY, "Added low-value cards:"),
    "low_value.pile": Wording(INVENTORY, "Saved a pile of low-value cards:"),
    "low_value.binder": Wording(INVENTORY, "Made a binder:"),
    "low_value.card": Wording(INVENTORY, "Pulled a card out of the low-value cards:"),
    "low_value.lot": Wording(INVENTORY, "Set the low-value cards of a lot:"),
    "low_value.giveaway": Wording(INVENTORY, "Gave away low-value cards:"),
    "low_value.sold": Wording(INVENTORY, "Sold low-value cards:"),
    "low_value.returned": Wording(INVENTORY, "Put low-value cards back that a buyer returned:"),
    "low_value.lost": Wording(INVENTORY, "Wrote off low-value cards:"),
    "low_value.counted": Wording(INVENTORY, "Corrected the count of the low-value cards:"),
    "lot.split": Wording(INVENTORY, "Split a lot:"),
    "lot.join": Wording(INVENTORY, "Joined two lots:"),
    "lot.rename": Wording(INVENTORY, "Renamed a lot:"),
    "lot.undo": Wording(INVENTORY, "Undid a change to a lot:"),
    "low_value.change": Wording(INVENTORY, "Changed low-value cards:"),
    "low_value.undo": Wording(INVENTORY, "Undid a low-value card step:"),
    "card.written_off": Wording(INVENTORY, "Wrote off a lost or damaged card:"),
    "card.given_away": Wording(INVENTORY, "Gave away a card:"),
    "card.returned": Wording(INVENTORY, "A sold card came back, with no cost to book:"),
    "card.lost": Wording(INVENTORY, "Marked a sold card as lost or damaged:"),
    "card.claim": Wording(INVENTORY, "Updated the claim for a lost card:"),
    "card.came_back": Wording(INVENTORY, "A lost card came back:"),
    "expense_note.add": Wording(PERFORMANCE, "Wrote on Fees and expenses:"),
    "expense_note.delete": Wording(PERFORMANCE, "Removed from Fees and expenses:"),
    "consignment.in": Wording(INVENTORY, "Took in cards to sell for someone:"),
    "consignment.out": Wording(INVENTORY, "Handed over cards to be sold for us:"),
    "consignment.change": Wording(INVENTORY, "Changed a consignment:"),
    "consignment.end": Wording(INVENTORY, "Ended a consignment:"),
    "card.list_ebay": Wording(LISTINGS, "Listed on eBay:"),
    "card.match_ebay": Wording(LISTINGS, "Matched to its eBay listing:"),
    "card.unmatch_ebay": Wording(LISTINGS, "Not the card in this eBay listing:"),
    "card.ebay_price": Wording(LISTINGS, "Changed the price on eBay:"),
    "ebay.lot_ended": Wording(LISTINGS, "Back on Hold because its eBay lot ended:"),
    "ebay.quantity_checked": Wording(LISTINGS, "Kept the eBay listing going for the copies left of:"),
    "ebay.auction_unsold": Wording(LISTINGS, "Nobody won the eBay auction of:"),
    "ebay.listing_ended_by_hand": Wording(LISTINGS, "Ticked off an eBay listing as ended:"),
    "ebay.listing_ended": Wording(LISTINGS, "Ended the eBay listing of a card that left:"),
    "card.sold_on_ebay": Wording(SALES, "Heard that eBay sold:"),
    "card.sold_on_ebay_by_hand": Wording(SALES, "Said that eBay sold:"),
    "card.ebay_order_cancelled": Wording(SALES, "Freed a card whose eBay order was cancelled:"),
    "card.sold_twice": Wording(SALES, "Found a card sold twice:"),
    "double_sale.cancelled": Wording(SALES, "Noted the eBay order of a card sold twice as cancelled:"),
    "double_sale.cancelled_on_ebay": Wording(SALES, "Cancelled the eBay order of a card sold twice:"),
    "double_sale.cancel_failed": Wording(SALES, "Tried to cancel the eBay order of a card sold twice:"),
    "double_sale.not_cancelled": Wording(SALES, "Found the eBay order of a card sold twice not cancelled after all:"),
    "double_sale.refunded": Wording(SALES, "Saw on eBay that the buyer of a card sold twice is refunded:"),
    "double_sale.refund_ticked": Wording(SALES, "Ticked off the refund for a card sold twice:"),
    "double_sale.kept": Wording(SALES, "Kept the eBay order of a card sold twice:"),
    "selling_place.save": Wording(SYSTEM, "Changed the places to sell:"),
    "card.sold_channel": Wording(SALES, "Set where cards were sold:"),
    "card_show.close": Wording(SALES, "Closed the card show"),
    "card_show.book": Wording(SALES, "Said OK to the bookkeeping of the card show"),
    "card_show.open_again": Wording(SALES, "Opened the card show again"),
    "card_show.tax_place": Wording(SALES, "Set where the sales tax goes for the card show"),
    "card_show.plan": Wording(SALES, "Planned the card show"),
    "card_show.drop_plan": Wording(SALES, "Deleted the planned card show"),
    "card_show.change": Wording(SALES, "Changed at the card show"),
    "card_show.table_fee": Wording(SALES, "Linked the table fee of the card show"),
    "card_show.no_table_fee": Wording(SALES, "Took away the table fee of the card show"),
    "card_show.no_drive": Wording("Mileage", "Said there was no drive to log for the card show"),
    "card_show.drive": Wording("Mileage", "Said there is a drive to log after all for the card show"),
    "card_show.open": Wording(SALES, "Opened the card show"),
    "whatnot.results_saved": Wording(SALES, "Saved the results of the Whatnot show"),
    "whatnot.show_created": Wording(SALES, "Created the Whatnot show"),
    "sale.waiting": Wording(SALES, "Saved a sale waiting for payment:"),
    "sale.waiting_change": Wording(SALES, "Changed a sale waiting for payment:"),
    "sale.waiting_cancel": Wording(SALES, "Cancelled the sale waiting for payment from"),
    "sale.waiting_paid": Wording(SALES, "Marked paid:"),
    "below_lowest.ask": Wording(SALES, "Asked to sell below the lowest price:"),
    "below_lowest.yes": Wording(SALES, "Said yes to selling below the lowest price:"),
    "below_lowest.no": Wording(SALES, "Said no to selling below the lowest price:"),
    "below_lowest.used": Wording(SALES, "Sold below the lowest price after a yes:"),
    "sale.shipped": Wording(SHIPPING, "Marked as shipped:"),
    "sale.not_shipped": Wording(SHIPPING, "Took back that it shipped:"),
    "whatnot.plan": Wording(SALES, "Started planning a Whatnot show:"),
    "whatnot.plan_drop": Wording(SALES, "Took away the Whatnot plan:"),
    "goal.set": Wording(PERFORMANCE, "Changed a goal:"),
    "task.add": Wording(TASKS, "Added the task"),
    "task.done": Wording(TASKS, "Crossed off"),
    "achievement.add": Wording(PERFORMANCE, "Added the achievement"),
    "achievement.remove": Wording(PERFORMANCE, "Removed the achievement"),
    "achievement.reached": Wording(PERFORMANCE, "Achievement:"),
    "week_reel.change": Wording(TASKS, 'Changed what "This week" shows:'),
    "sabo.season": Wording(SYSTEM, "Changed a sport's season:"),
    "calendar.add": Wording(TASKS, "Added the calendar event"),
    "calendar.change": Wording(TASKS, "Changed the calendar event"),
    "calendar.delete": Wording(TASKS, "Deleted the calendar event"),
    "todo.add": Wording(TASKS, "Added a to-do for"),
    "todo.change": Wording(TASKS, "Changed a to-do of"),
    "todo.delete": Wording(TASKS, "Deleted a to-do of"),
    "note.add": Wording(TASKS, "Left a sticky note"),
    "note.change": Wording(TASKS, "Changed a sticky note"),
    "note.delete": Wording(TASKS, "Threw away a sticky note"),
    "note_subject.add": Wording(TASKS, "Added the note subject"),
    "note_subject.change": Wording(TASKS, "Changed the note subject"),
    "note_subject.order": Wording(TASKS, "Put the note subjects in order:"),
    "show_job.save": Wording(TASKS, "Changed the show jobs to:"),
    "backup.restore": Wording(SYSTEM, "Put back the backup"),
    "backup.restore_asked": Wording(SYSTEM, "Asked to put back, at the next start, the backup"),
    "app.update": Wording(SYSTEM, "Pressed Update CARDLOT, to go to the version of"),
    "backup.ebay_hold_lifted": Wording(SYSTEM, "Lifted the hold on eBay after restoring"),
    "backup.card_settled": Wording(SYSTEM, "Settled after the restore:"),
    "connection.connect": Wording(SYSTEM, "Connected"),
    "connection.disconnect": Wording(SYSTEM, "Disconnected"),
    "connection.key": Wording(SYSTEM, "Saved a new key for"),
    "ebay.connect": Wording(SYSTEM, "Connected eBay:"),
    "ebay.disconnect": Wording(SYSTEM, "Forgot the eBay sign-in"),
    "ebay.account_closed": Wording(SYSTEM, "Deleted the eBay sign-in and listing numbers: eBay closed the account"),
    "ebay.switched_off": Wording(SYSTEM, "Whoever runs CARDLOT switched eBay off for this business"),
    "ebay.switched_on": Wording(SYSTEM, "Whoever runs CARDLOT switched eBay on again for this business"),
    "ebay.settings": Wording(SYSTEM, "Changed the eBay listing settings"),
    "ebay.auto_end": Wording(SYSTEM, 'Switched "End a listing by itself when its card is sold somewhere else":'),
    "business.close": Wording(SYSTEM, "Closed the account of the business, everything in it to be"),
    "business.keep": Wording(SYSTEM, "Keeps the account of the business, so nothing is deleted"),
    "business.save": Wording(SYSTEM, "Changed the business details:"),
    "business.tax_change": Wording(SYSTEM, "The business files its taxes another way from"),
    "business.remove_tax_change": Wording(SYSTEM, "Took back the change of how the business files its taxes, from"),
    "owners.change": Wording(SYSTEM, "Changed who owns the business, from"),
    "owners.remove_change": Wording(SYSTEM, "Took back the change of owners from"),
    "owners.tax_rate": Wording(SYSTEM, "Changed the tax rate for the estimate of"),
    "owners.edit": Wording(SYSTEM, "Changed the owner"),
    "business.choice": Wording(SYSTEM, "Changed the"),
    "user.create": Wording(SYSTEM, "Added the user"),
    "backups.second_folder": Wording(SYSTEM, "Changed where the second copy of the backups goes:"),
    "everything.make": Wording(SYSTEM, "Asked for a file with everything to download"),
    "person.delete": Wording(SYSTEM, "Deleted a person's data:"),
    "everything.download": Wording(SYSTEM, "Downloaded everything:"),
    "worker.add": Wording(BOOKKEEPING, "Added the worker"),
    "worker.change": Wording(BOOKKEEPING, "Changed the worker"),
    "pay_run.log": Wording(BOOKKEEPING, "Logged the pay run of"),
    "pay_run.undo": Wording(BOOKKEEPING, "Undid the pay run of"),
    "worker.delete": Wording(BOOKKEEPING, "Took off the list of workers:"),
    "mileage.leg_add": Wording("Mileage", "Logged a drive:"),
    "mileage.leg_delete": Wording("Mileage", "Deleted a drive:"),
    "sabo.not_now": Wording(SYSTEM, "Put off one of Sabo's suggestions:"),
    "sabo.watch": Wording(SYSTEM, "Changed what Sabo watches:"),
    "user.notification_settings": Wording(SYSTEM, "Changed their notification settings:"),
    "user.alert_emails": Wording(SYSTEM, "Changed which emails they get:"),
    "user.alert_address": Wording(SYSTEM, "Confirmed their email address for alerts"),
    "user.email": Wording(SYSTEM, "Changed their email address"),
    "user.password_link": Wording(SYSTEM, "A link for a new password was made for"),
    "user.password_new": Wording(SYSTEM, "Picked a new password with a link:"),
    "paper.agree": Wording(SYSTEM, "Agreed for the business to"),
    "user.second_step_on": Wording(SYSTEM, "Set up their authenticator app"),
    "user.second_step_off": Wording(SYSTEM, "The second step at sign-in was switched off for"),
    "user.recovery_codes": Wording(SYSTEM, "Made new recovery codes"),
    "user.recovery_code_used": Wording(SYSTEM, "Used a recovery code:"),
    "user.password_change": Wording(SYSTEM, "Changed their password:"),
    "user.picture": Wording(SYSTEM, "Changed their picture:"),
    "user.sign_out_others": Wording(SYSTEM, "Signed out everywhere else:"),
    "invitation.send": Wording(SYSTEM, "Invited"),
    "invitation.cancel": Wording(SYSTEM, "Cancelled the invitation of"),
    "user.join": Wording(SYSTEM, "Joined with an invitation:"),
    "support.let_in": Wording(SYSTEM, "Let CARDLOT support look for 24 hours"),
    "support.stop": Wording(SYSTEM, "Stopped CARDLOT support from looking"),
    "support.came_in": Wording(SYSTEM, "CARDLOT support came to look:"),
    "user.let_in": Wording(SYSTEM, "Gave a login to its owner on this server:"),
    # In the front desk's own list only (#443). No business has these.
    "membership.add": Wording(SYSTEM, "Let someone into a business:"),
    "helper.add": Wording(SYSTEM, "Allowed someone to help businesses as support:"),
    "helper.remove": Wording(SYSTEM, "Someone no longer helps businesses as support:"),
    "helper.enter": Wording(SYSTEM, "Came to look as support at business"),
    "operator.add": Wording(SYSTEM, "Allowed someone to make businesses:"),
    "login_link.send": Wording(SYSTEM, "Made a link to a login:"),
    "user.switch_off": Wording(SYSTEM, "Switched off the login of"),
    "user.last_day": Wording(SYSTEM, "Set the last day of the login of"),
    "user.switch_on": Wording(SYSTEM, "Switched on the login of"),
    "user.hand_over": Wording(SYSTEM, "Handed CARDLOT over to"),
    "user.role": Wording(SYSTEM, "Changed a role:"),
    "user.see_as": Wording(SYSTEM, "Looked at CARDLOT as"),
    "role.save": Wording(SYSTEM, "Saved the role"),
    "role.delete": Wording(SYSTEM, "Deleted the role"),
    "user.rename": Wording(SYSTEM, "Changed a name:"),
    "user.sign_in": Wording(SYSTEM, "Signed in"),
}


@dataclass(frozen=True)
class HistoryFilter:
    search: str = ""
    who: str = ""
    area: str = ""
    since: datetime | None = None
    until: datetime | None = None
    hidden_area: str = ""  # an area this login may not see at all
    hidden_goals: frozenset[str] = frozenset()  # goals that are not for this login (goals.names_hidden_from)


@dataclass(frozen=True)
class HistoryEvent:
    id: int
    at: datetime
    who: str
    area: str
    text: str
    card_show_id: int | None  # the card show it is about, if any
    recap: bool  # the line that plays the recap of that card show


@dataclass(frozen=True)
class HistoryPage:
    """``area_counts`` counts every event the filter finds, whatever its area. ``total`` keeps to the asked area."""

    events: list[HistoryEvent]
    total: int
    area_counts: dict[str, int]
    people: list[str]


def _area_column() -> ColumnElement[str]:
    entry_area = case(
        *[(JournalEntry.source == source, area) for source, area in ENTRY_AREAS.items()], else_=BOOKKEEPING
    )
    actions_by_area: dict[str, list[str]] = {}
    for action, wording in WORDINGS.items():
        actions_by_area.setdefault(wording.area, []).append(action)
    return case(
        (AuditLog.action.in_(ENTRY_WORDS), entry_area),
        *[(AuditLog.action.in_(actions), area) for area, actions in actions_by_area.items()],
        else_=SYSTEM,
    )


WHO = case(
    (AuditLog.username == SYSTEM_USERNAME, THE_APP),
    else_=func.coalesce(func.nullif(User.display_name, ""), AuditLog.username),
)
AREA = _area_column()


def find(session: Session, wanted: HistoryFilter, limit: int, before_id: int | None = None) -> HistoryPage:
    """Newest first. ``before_id`` is the last event already shown, to load the ones before it."""
    found = _conditions(wanted)
    in_area = [*found, AREA == wanted.area] if wanted.area else found
    page = in_area if before_id is None else [*in_area, AuditLog.id < before_id]
    rows = session.execute(
        _joined(select(AuditLog, WHO, AREA, JournalEntry.reference))
        .where(*page)
        .order_by(AuditLog.id.desc())
        .limit(limit)
    ).all()
    wraps = _wraps(session, [row for row, *_ in rows])
    counts = {
        area: count for area, count in session.execute(_joined(select(AREA, func.count())).where(*found).group_by(AREA))
    }
    return HistoryPage(
        events=[
            HistoryEvent(
                id=row.id,
                at=row.at,
                who=who,
                area=area,
                text=_sentence(row, reference or "") + (". It's a wrap!" if row.id in wraps else ""),
                card_show_id=_card_show_id(row),
                recap=row.id in wraps,
            )
            for row, who, area, reference in rows
        ],
        total=counts.get(wanted.area, 0) if wanted.area else sum(counts.values()),
        area_counts=counts,
        people=sorted(
            session.scalars(
                _joined(select(WHO).distinct()).where(
                    *_conditions(HistoryFilter(hidden_area=wanted.hidden_area, hidden_goals=wanted.hidden_goals))
                )
            )
        ),
    )


def _card_show_id(row: AuditLog) -> int | None:
    return int(row.object_id) if row.object_type == "card_show" and row.object_id else None


def _wraps(session: Session, rows: Sequence[AuditLog]) -> set[int]:
    """The lines that closed a card show for good: since then it got the final OK, so its recap is ready (#235). A show
    that was opened again has several, and only the last one counts."""
    closed = {row.object_id for row in rows if row.action == "card_show.close"}
    if not closed:
        return set()
    booked = {
        str(show.id)
        for show in session.scalars(select(CardShow).where(CardShow.id.in_(map(int, closed))))
        if show_posting.is_booked(session, show)
    }
    last = select(func.max(AuditLog.id)).where(AuditLog.action == "card_show.close", AuditLog.object_id.in_(booked))
    return set(session.scalars(last.group_by(AuditLog.object_id)))


def _joined(query: Select) -> Select:
    is_its_entry = and_(AuditLog.object_type == "journal_entry", JournalEntry.id == cast(AuditLog.object_id, Integer))
    return (
        query.select_from(AuditLog).outerjoin(User, User.id == AuditLog.user_id).outerjoin(JournalEntry, is_its_entry)
    )


def _conditions(wanted: HistoryFilter) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = [AuditLog.action.not_in(LEFT_OUT_ACTIONS)]
    if wanted.hidden_area:
        conditions.append(AREA != wanted.hidden_area)
    if wanted.hidden_goals:
        is_hidden = and_(AuditLog.object_type == "goal", AuditLog.object_id.in_(wanted.hidden_goals))
        # A row without an object is about no goal, and "not (null)" would leave it out.
        conditions.append(or_(AuditLog.object_id.is_(None), not_(is_hidden)))
    if wanted.who:
        conditions.append(WHO == wanted.who)
    if wanted.since:
        conditions.append(AuditLog.at >= wanted.since.astimezone(UTC))
    if wanted.until:
        conditions.append(AuditLog.at < wanted.until.astimezone(UTC))
    words = wanted.search.strip()
    if words:
        places = (AuditLog.detail, JournalEntry.reference, WHO, AREA)
        conditions.append(
            or_(
                *[place.icontains(words, autoescape=True) for place in places],
                AuditLog.action.in_(_actions_worded(words)),
            )
        )
    return conditions


def _actions_worded(search: str) -> Sequence[str]:
    sentences = ENTRY_WORDS | {action: wording.words for action, wording in WORDINGS.items()}
    return [action for action, words in sentences.items() if search.lower() in words.lower()]


def _sentence(row: AuditLog, reference: str) -> str:
    if row.action in ENTRY_WORDS:
        sentence = f"{ENTRY_WORDS[row.action]} {reference or row.detail}"
        return f"{sentence}: {row.detail}" if row.action == "entry.note" else sentence
    wording = WORDINGS.get(row.action)
    if wording is None:
        words = re.sub(r"[._]", " ", row.action).capitalize()
        wording = Wording(SYSTEM, f"{words}:" if row.detail else words)
    detail = _cents_as_dollars(row.detail) if wording.with_detail else ""
    return f"{wording.words} {detail}".strip()


def _cents_as_dollars(detail: str) -> str:
    return re.sub(r"\b(\d+) cents\b", lambda match: f"${int(match[1]) / 100:,.2f}", detail)
