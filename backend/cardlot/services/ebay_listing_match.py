"""Matches the listings already on eBay to the cards in CARDLOT (#474), so that a sale there finds its card.

A person asks for it. It reads our own live listings, by Custom Label (the serial), then by item number, then by title.
A label or a known number is certain and saved by itself; a title is only a suggestion, and a person picks the card.

Saving puts the item number on the card and marks it Listed, because it is for sale on eBay: then it can't be listed
twice, and shows up under "Still live on eBay" when it leaves another way. Nothing is booked, and eBay is only read.
Titles are only shown, never kept (.claude/skills/ebay).
"""

from __future__ import annotations

import threading
from collections import defaultdict
from collections.abc import Collection, Iterable
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..ebay import NOT_APPROVED, SCOPE_LISTINGS, EbayClient, EbayError, OwnListing
from ..errors import BookkeepingError, NotFound
from ..models import (
    Card,
    CardStatus,
    EbayListing,
    EbaySkippedListing,
    ShowStatus,
    StillLiveOnEbay,
    User,
    WhatnotShow,
    WhatnotShowCard,
)
from ..permissions import Permission, require
from . import ebay_account
from .card_match import CardFacts, read_title, same_card
from .cards import SELLABLE_STATUSES

ITEM_NUMBER = r"^\d{9,15}$"
MOST_PICKS = 500  # confirmed at once
SUGGESTIONS_SHOWN = 5
SIGN_IN_AGAIN = "This eBay sign-in can't read your listings yet. Connect eBay again, and it asks for that permission."

# Two people matching at the same moment must not give two cards one listing.
_one_at_a_time = threading.Lock()


@dataclass(frozen=True)
class CardFound:
    id: int
    serial: str
    description: str


@dataclass(frozen=True)
class MatchedListing:
    ebay_item_id: str
    title: str
    link: str
    card: CardFound
    is_new: bool  # saved just now
    can_change: bool  # no Custom Label says which card it is, so a person may pick another


@dataclass(frozen=True)
class OpenListing:
    ebay_item_id: str
    title: str
    link: str
    note: str  # why it isn't matched, when there is more to say
    can_pick: bool  # False when it has to be put right on eBay first
    suggestions: list[CardFound]


@dataclass
class Matches:
    listings: int = 0  # how many are live on eBay
    matched: list[MatchedListing] = field(default_factory=list)
    not_sure: list[OpenListing] = field(default_factory=list)
    not_in_cardlot: list[OpenListing] = field(default_factory=list)
    skipped: list[OpenListing] = field(default_factory=list)
    not_on_ebay: list[CardFound] = field(default_factory=list)  # marked Listed, without a live listing


def match_listings(session: Session, ebay: EbayClient, user: User) -> Matches:
    """Save the certain matches and sort the rest into lists for a person."""
    return confirm(session, ebay, user, {})


def confirm(session: Session, ebay: EbayClient, user: User, picks: dict[str, int]) -> Matches:
    """``picks``: the card a person picked for each item number. eBay is asked again first, so a listing that ended
    meanwhile is refused. All picks are saved, or none."""
    require(user, "match eBay listings", Permission.LIST_ON_EBAY)
    if len(set(picks.values())) < len(picks):
        raise BookkeepingError("You picked one card for two listings. Nothing was saved.")
    listings = _read_listings(session, ebay)
    with _one_at_a_time:
        session.expire_all()
        start_transaction(session)
        matching = _Matching(session, ebay, user, listings)
        matching.take_picks(picks)
        found = matching.sort_out()
        session.commit()
    return found


def skip(session: Session, user: User, item_id: str, skipped: bool) -> None:
    """A person says that a listing isn't one of our cards, or takes that back."""
    require(user, "match eBay listings", Permission.LIST_ON_EBAY)
    row = session.scalars(select(EbaySkippedListing).where(EbaySkippedListing.ebay_item_id == item_id)).first()
    if skipped and row is None:
        session.add(EbaySkippedListing(ebay_item_id=item_id))
    elif not skipped and row is not None:
        session.delete(row)
    session.flush()


def _read_listings(session: Session, ebay: EbayClient) -> list[OwnListing]:
    refresh_token = ebay_account.refresh_token(session, ebay)
    session.commit()  # nothing may hold the database while eBay is slow: a sale at the booth must still save
    try:
        token = ebay.seller_token(refresh_token, (SCOPE_LISTINGS,))
    except EbayError as refused:
        if refused.code == NOT_APPROVED:
            raise EbayError(NOT_APPROVED, SIGN_IN_AGAIN, refused.status) from refused
        raise
    return ebay.live_listings(token)


class _Matching:
    """The live listings next to the cards, for one round."""

    def __init__(self, session: Session, ebay: EbayClient, user: User, listings: list[OwnListing]) -> None:
        self._session, self._ebay, self._user = session, ebay, user
        self._listings = {listing.item_id: listing for listing in listings}
        self._cards = {card.id: card for card in session.scalars(select(Card).order_by(Card.serial))}
        self._by_serial = {card.serial: card for card in self._cards.values()}
        self._owners: dict[str, list[Card]] = defaultdict(list)  # the cards that have each item number
        for card in self._cards.values():
            if card.ebay_item_id:
                self._owners[card.ebay_item_id].append(card)
        self._with_label: dict[str, list[str]] = defaultdict(list)  # the item numbers with each Custom Label
        for listing in listings:
            for sku in listing.skus:
                self._with_label[sku].append(listing.item_id)
        self._on_a_show = set(
            session.scalars(
                select(WhatnotShowCard.card_id)
                .join(WhatnotShow, WhatnotShow.id == WhatnotShowCard.show_id)
                .where(WhatnotShow.status == ShowStatus.OPEN)
            )
        )
        # The rows of "Still live on eBay" that wait for a listing to be ended.
        self._to_end: dict[int, StillLiveOnEbay] = {
            row.card_id: row
            for row in session.scalars(select(StillLiveOnEbay).where(StillLiveOnEbay.ended_at.is_(None)))
        }
        self._new: set[str] = set()
        # CARDLOT put these up with several cards, so they have theirs already.
        self._several = set(session.scalars(select(EbayListing.ebay_item_id).where(EbayListing.kind != "")))

    def take_picks(self, picks: dict[str, int]) -> None:
        """All are checked before one is saved, by how things stand after all of them: so two cards can swap."""
        taken: list[tuple[OwnListing, Card]] = []
        for item_id, card_id in picks.items():
            listing, card = self._listings.get(item_id), self._cards.get(card_id)
            if listing is None:
                raise BookkeepingError(
                    f"Listing {item_id} isn't for sale on eBay any more. Nothing was saved. Look again."
                )
            if card is None:
                raise NotFound("This card isn't in CARDLOT any more. Nothing was changed. Load this page again.")
            refusal = self._refusal(listing, card, also_picked=picks)
            if refusal:
                raise BookkeepingError(f"{refusal} Nothing was saved.")
            taken.append((listing, card))
        for listing, card in taken:
            self._keep_listed(listing, card)
            self._save(listing, card)

    def sort_out(self) -> Matches:
        found = Matches(listings=len(self._listings))
        left: list[OwnListing] = []
        for listing in self._listings.values():
            if listing.item_id in self._several:
                continue
            card = self._certain_card(listing)
            if card is None:
                left.append(listing)
                continue
            self._save(listing, card)
            is_new = listing.item_id in self._new
            can_change = self._label_card(listing) is None and not listing.has_choices
            found.matched.append(
                MatchedListing(
                    listing.item_id, listing.title, self._link(listing), _card_found(card), is_new, can_change
                )
            )
        self._sort_the_rest(found, left)
        suggested = {card.id for each in found.not_sure for card in each.suggestions}
        found.not_on_ebay = [
            _card_found(card)
            for card in self._cards.values()
            if card.id not in suggested and self._has_no_listing(card)
        ]
        return found

    def _sort_the_rest(self, found: Matches, left: list[OwnListing]) -> None:
        skipped = {row.ebay_item_id: row for row in self._session.scalars(select(EbaySkippedListing))}
        by_title = _TitleIndex(card for card in self._cards.values() if self._is_free(card))
        for listing in left:
            row = skipped.pop(listing.item_id, None)
            note, can_pick, cards = self._what_is_open(listing)
            if not note:
                cards = by_title.cards_like(listing.title)
            suggestions = [_card_found(card) for card in cards]
            shown = OpenListing(listing.item_id, listing.title, self._link(listing), note, can_pick, suggestions)
            if row is not None:
                found.skipped.append(shown)
            elif cards or note:
                found.not_sure.append(shown)
            else:
                found.not_in_cardlot.append(shown)
        for ended_or_matched in skipped.values():
            self._session.delete(ended_or_matched)

    def _label_card(self, listing: OwnListing) -> Card | None:
        """The card its Custom Label names. An order goes by this first (ebay_orders._card_of), so it wins here too."""
        return next((self._by_serial[sku] for sku in listing.skus if sku in self._by_serial), None)

    def _certain_card(self, listing: OwnListing) -> Card | None:
        owners, labelled = self._owners[listing.item_id], self._label_card(listing)
        if len(owners) == 1 and labelled in (None, owners[0]):
            is_right = owners[0].status == CardStatus.LISTED or not self._problem(owners[0])
            return owners[0] if is_right and not self._was_taken_off(owners[0]) else None
        if labelled is None or owners or len(self._with_label[labelled.serial]) > 1:
            return None
        return None if self._refusal(listing, labelled) or self._was_taken_off(labelled) else labelled

    def _what_is_open(self, listing: OwnListing) -> tuple[str, bool, list[Card]]:
        """What stops this listing being matched by itself, if a person can settle it here, and with which cards."""
        owners, labelled = self._owners[listing.item_id], self._label_card(listing)
        if listing.has_choices:
            return "It sells several cards, so it can't be matched to one.", False, []
        if labelled is not None:
            refusal = self._refusal(listing, labelled)
            if refusal:
                return refusal, False, []
            others = [owner.serial for owner in owners if owner is not labelled]
            if others:
                return (
                    f"Its Custom Label is {labelled.serial}, but {_and(others)} has its item number.",
                    True,
                    [labelled],
                )
            if self._was_taken_off(labelled):
                return self._taken_off_words(labelled), True, [labelled]
            count = len(self._with_label[labelled.serial])
            return f"{count} of your listings have the Custom Label {labelled.serial}. Pick one.", True, [labelled]
        if len(owners) == 1:
            problem = self._problem(owners[0])
            return (problem, False, []) if problem else (self._taken_off_words(owners[0]), True, owners)
        if owners:
            here = [owner for owner in owners if not self._problem(owner)]
            return (
                f"{_and(owner.serial for owner in owners)} have the same item number. Pick the right one.",
                True,
                here,
            )
        return "", True, []

    def _refusal(self, listing: OwnListing, card: Card, also_picked: Collection[str] = ()) -> str:
        """Why this card can't be the one in this listing, or "". ``also_picked``: the listings that get a card in the
        same save."""
        if listing.has_choices or listing.item_id in self._several:
            return "That listing sells several cards, so it can't be matched to one."
        problem = self._problem(card)
        if problem:
            return problem
        labelled = self._label_card(listing)
        if labelled is not None and labelled is not card:
            return (
                f"On eBay the Custom Label of this listing is {labelled.serial}, so a sale would go to that card. "
                "If that is wrong, change the label on eBay first."
            )
        if card.ebay_item_id != listing.item_id and not self._may_leave(card, also_picked):
            return (
                f"{card.serial} already has another live listing, item {card.ebay_item_id}. If that one is wrong, pick "
                "its right card in the same save. If not, end one of them on eBay."
            )
        owners = self._owners[listing.item_id]
        if len(owners) == 1 and owners[0] is not card and labelled is None:
            return self._problem(owners[0])  # one still here may be a wrong pick, so that one can be changed
        return ""

    def _may_leave(self, card: Card, also_picked: Collection[str]) -> bool:
        """Whether the listing this card has now can do without it: it ended, gets another card in the same save, or
        its Custom Label names another card, which a sale would go to anyway."""
        has_now = self._listings.get(card.ebay_item_id)
        if has_now is None or has_now.item_id in also_picked:
            return True
        return self._label_card(has_now) not in (None, card)

    def _was_taken_off(self, card: Card) -> bool:
        """It isn't Listed here any more, and its old listing waits to be ended. Marking it Listed would stop that."""
        return card.status != CardStatus.LISTED and card.id in self._to_end

    @staticmethod
    def _taken_off_words(card: Card) -> str:
        return (
            f"{card.serial} isn't Listed any more, and its listing waits to be ended. End it on eBay, or pick the card "
            "to keep it for sale there."
        )

    def _keep_listed(self, listing: OwnListing, card: Card) -> None:
        """A person says that this card is for sale after all, so its listing needn't be ended."""
        row = self._to_end.get(card.id)
        if row is not None and self._was_taken_off(card) and row.ebay_item_id in ("", listing.item_id):
            self._session.delete(row)
            del self._to_end[card.id]

    def _problem(self, card: Card) -> str:
        if card.status not in SELLABLE_STATUSES:
            return (
                f"{card.serial} is {card.status.value.replace('_', ' ')} in CARDLOT, but its listing is still for "
                "sale. End it on eBay."
            )
        if card.ebay_order_id:
            return f"{card.serial} already sold on eBay and waits for the payout, but it is still for sale there."
        if card.id in self._on_a_show:
            return f"{card.serial} is in a Whatnot show that isn't finished, so it could sell twice. End it on eBay."
        return ""

    def _is_free(self, card: Card) -> bool:
        return (
            not self._problem(card) and card.ebay_item_id not in self._listings and card.serial not in self._with_label
        )

    def _has_no_listing(self, card: Card) -> bool:
        return card.status == CardStatus.LISTED and self._is_free(card)

    def _save(self, listing: OwnListing, card: Card) -> None:
        """Put the item number on this card, and on no other."""
        if self._owners[listing.item_id] == [card] and card.status == CardStatus.LISTED:
            return
        for owner in self._owners[listing.item_id]:
            if owner is not card:
                owner.ebay_item_id = owner.ebay_offer_id = ""
                detail = f"{owner.serial}, item {listing.item_id} is {card.serial}"
                audit.log(self._session, self._user, "card.unmatch_ebay", "card", owner.id, detail)
        if card.ebay_item_id != listing.item_id:
            if card in self._owners.get(card.ebay_item_id, []):
                self._owners[card.ebay_item_id].remove(card)
            # The offer belonged to the listing it had before.
            card.ebay_item_id, card.ebay_offer_id = listing.item_id, ""
        card.status = CardStatus.LISTED
        self._owners[listing.item_id] = [card]
        self._new.add(listing.item_id)
        audit.log(
            self._session, self._user, "card.match_ebay", "card", card.id, f"{card.serial}, item {listing.item_id}"
        )

    def _link(self, listing: OwnListing) -> str:
        return self._ebay.listing_url(listing.item_id)


class _TitleIndex:
    """Finds the cards a listing's title could be. Grouped by what must be equal, so that thousands of listings aren't
    each held against every card."""

    def __init__(self, cards: Iterable[Card]) -> None:
        self._groups: dict[tuple, list[tuple[CardFacts, Card]]] = defaultdict(list)
        for card in cards:
            facts = read_title(card.description)
            if facts.clear_enough:
                self._groups[facts.must_be_equal].append((facts, card))

    def cards_like(self, title: str) -> list[Card]:
        theirs = read_title(title)
        alike = self._groups.get(theirs.must_be_equal, [])
        return [card for ours, card in alike if same_card(ours, theirs)][:SUGGESTIONS_SHOWN]


def _card_found(card: Card) -> CardFound:
    return CardFound(card.id, card.serial, card.description)


def _and(serials: Iterable[str]) -> str:
    return " and ".join(serials)
