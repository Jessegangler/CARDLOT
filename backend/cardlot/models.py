"""Database tables.

Ledger core (flowchart B0 and B9 A): users, accounts, journal entries and lines, plus the minimal
card and contact tables the ledger links to. Payouts, feed lines, rules and periods come in the
next steps of docs/WORK_PLAN.md.
"""

from __future__ import annotations

import enum
import re
from datetime import UTC, date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    ColumnElement,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    func,
    select,
)
from sqlalchemy.engine import Dialect
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(UTC)


def as_utc(moment: datetime) -> datetime:
    """SQLite gives times back without a zone; every time in the database is UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


class Base(DeclarativeBase):
    pass


class Role(enum.StrEnum):
    """The ready-made roles. What each may do is in permissions.py (#437). The approver is the owner."""

    APPROVER = "approver"
    PARTNER = "partner"
    ACCOUNTANT = "accountant"
    MANAGER = "manager"
    SELLER = "seller"
    LISTER = "lister"
    HELPER = "helper"


class BusinessRole(Base):
    """A role the business made itself (#437, services/roles.py)."""

    __tablename__ = "business_roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    started_from: Mapped[Role] = mapped_column(Enum(Role))
    permissions: Mapped[list[str]] = mapped_column(JSON, default=list)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(80), unique=True)
    display_name: Mapped[str] = mapped_column(String(120), default="")
    role: Mapped[Role] = mapped_column(Enum(Role), default=Role.PARTNER)
    password_hash: Mapped[str] = mapped_column(String(255), default="")
    # Their profile picture's file in the data folder's profile-pictures/, or None for the first letter (#177).
    picture_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Where the link for a forgotten password goes (#438). None: nobody can ask for one.
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    # The business's own role they have, if any. ``role`` is then the ready-made one it was started from.
    business_role_id: Mapped[int | None] = mapped_column(ForeignKey("business_roles.id"), nullable=True)
    # Ticked on and off for this person alone, on top of their role.
    permissions_added: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    permissions_removed: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)

    # On a server with several businesses, people sign in at its front desk (#443). This is how it names them here:
    # a long random word, another one at each business. Such a login has no password of its own.
    desk_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # When the login was switched off (#581), or None while it works. Never deleted: entries keep their name.
    switched_off_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The login stops by itself after this day (#435), such as an accountant's. None: it goes on.
    last_day: Mapped[date | None] = mapped_column(Date, nullable=True)

    business_role: Mapped[BusinessRole | None] = relationship()


class Invitation(Base):
    """Someone asked to join, until they do (services/invitations.py). Only a hash of the link is stored. Like a
    ``User``, they get a ready-made role or one of the business's own."""

    __tablename__ = "invitations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    role: Mapped[Role] = mapped_column(Enum(Role))
    business_role_id: Mapped[int | None] = mapped_column(ForeignKey("business_roles.id"), nullable=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Who sent it last. It works only while they may still give this role.
    invited_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))

    # The last day of the login it makes, or None (``User.last_day``).
    last_day: Mapped[date | None] = mapped_column(Date, nullable=True)

    business_role: Mapped[BusinessRole | None] = relationship()
    invited_by: Mapped[User] = relationship()


class SupportVisit(Base):
    """An owner let CARDLOT support look inside (services/support.py). The newest one counts."""

    __tablename__ = "support_visits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    let_in_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AuthToken(Base):
    """A signed-in session. Only a hash of the token is stored, so a leaked database cannot sign anyone in."""

    __tablename__ = "auth_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # For "Where you're signed in" (#438). Empty for a session from before these were kept.
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    browser: Mapped[str | None] = mapped_column(String(80), nullable=True)
    address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # When they last typed their password again (deps.ASKS_PASSWORD_AGAIN). Empty: only when they signed in.
    password_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # While they look at CARDLOT as someone else, and can't save anything (services/see_as.py).
    seeing_as_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class KnownDevice(Base):
    """A browser someone signed in from, so they hear of a new one. Only a hash of what its cookie holds is stored."""

    __tablename__ = "known_devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64))
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordLink(Base):
    """A link to pick a new password, until it is used (services/password_links.py). Only a hash of it is stored."""

    __tablename__ = "password_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class SecondStep(Base):
    """A person's authenticator app (services/second_step.py). The secrets in it are encrypted with a key that is in no
    backup. ``secret`` is empty until they typed a first code; ``new_secret`` is the one they are setting up."""

    __tablename__ = "second_steps"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    secret: Mapped[str | None] = mapped_column(String(255), nullable=True)
    new_secret: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # The half minute of the newest code that was used, so no code works twice.
    last_used: Mapped[int] = mapped_column(Integer, default=0)


class RecoveryCode(Base):
    """A printed code for who lost their phone. Using it deletes it. Only a hash of it is stored."""

    __tablename__ = "recovery_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))


class PaperAgreement(Base):
    """Who agreed to which version of a paper for the business (services/papers.py). Rows are never changed."""

    __tablename__ = "paper_agreements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    paper: Mapped[str] = mapped_column(String(40))
    version: Mapped[date] = mapped_column(Date)  # the day that version counts from
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    username: Mapped[str] = mapped_column(String(80))  # as it was then
    agreed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SignInTry(Base):
    """One try at a password, right or wrong, kept for 30 days to slow down guessing (services/sign_in_tries.py). Never
    the password. ``username`` is what was typed, so it may not be anyone's."""

    __tablename__ = "sign_in_tries"
    __table_args__ = (
        Index("ix_sign_in_tries_username_at", "username", "at"),
        Index("ix_sign_in_tries_address_at", "address", "at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    username: Mapped[str] = mapped_column(String(80))
    address: Mapped[str] = mapped_column(String(64))
    worked: Mapped[bool] = mapped_column(Boolean)


class AuditLog(Base):
    """Append-only: rows are never updated or deleted (B0). One exception: the name of a person who asked to be deleted
    goes out of ``detail`` (services/person_data.py)."""

    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    username: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(String(80))
    object_type: Mapped[str] = mapped_column(String(80), default="")
    object_id: Mapped[str] = mapped_column(String(80), default="")
    detail: Mapped[str] = mapped_column(Text, default="")


class AccountKind(enum.StrEnum):
    """B9 A: the six account types reports group by. Xero's finer type is kept in Account.xero_type."""

    ASSET = "asset"
    LIABILITY = "liability"
    CAPITAL = "capital"
    INCOME = "income"
    COST = "cost"
    EXPENSE = "expense"


class Account(Base):
    """One row of the chart of accounts. Codes and names are Xero's, kept as is (B0, B9 B).

    Xero's bank accounts have no code, so ``code`` is optional and the name identifies them.
    """

    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str | None] = mapped_column(String(20), unique=True, nullable=True)
    name: Mapped[str] = mapped_column(String(160), unique=True)
    kind: Mapped[AccountKind] = mapped_column(Enum(AccountKind))
    xero_type: Mapped[str] = mapped_column(String(60), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    # Xero's tax rate name, e.g. "Tax Exempt (0%)". Shown and exported like Xero; the posting rules work out
    # Michigan sales tax themselves (B5), so this column does not change any amount.
    tax_rate: Mapped[str] = mapped_column(String(60), default="", server_default="")
    # Bank accounts only: the account number from the bank, as Jesse wants it shown (often the last 4 digits).
    bank_account_number: Mapped[str] = mapped_column(String(40), default="", server_default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Our own code for what CARDLOT books here, such as "1290", when this chart gives the account another code (#432,
    # services/chart_matching.py). Empty: its own code says it. "-": its code is one of ours, but means something else.
    used_for: Mapped[str] = mapped_column(String(20), default="", server_default="")

    @hybrid_property
    def books_as(self) -> str:
        """What the posting rules know the account by. Compare this with a code of services/accounts.py, never
        ``code``: that one is whatever the business's own chart says."""
        return self.used_for or self.code or self.name

    @books_as.inplace.expression
    @classmethod
    def _books_as_in_a_query(cls) -> ColumnElement[str]:
        return func.coalesce(func.nullif(cls.used_for, ""), cls.code, cls.name)

    @property
    def is_bank(self) -> bool:
        """The business's own money: bank, PayPal, Venmo, cash boxes and other payment apps (B7)."""
        return self.xero_type == "Bank"

    @property
    def is_credit_card(self) -> bool:
        return self.xero_type == "Credit Card"

    @property
    def is_money_account(self) -> bool:
        """Has statements, and can pay for things. A credit card is one too, but what is on it is owed (#432)."""
        return self.is_bank or self.is_credit_card


class ExpenseKind(Base):
    """What an expense can be for, such as rent, and the account it goes to (#586). The business's own list, under
    Settings › My business. Kinds are hidden, never deleted."""

    __tablename__ = "expense_kinds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    key: Mapped[str] = mapped_column(String(40), unique=True)  # never changes, however often it is renamed
    name: Mapped[str] = mapped_column(String(60))
    # A code and not a link: a new business picks its chart of accounts after it got this list.
    account_code: Mapped[str] = mapped_column(String(20))
    earlier_account_codes: Mapped[list[str]] = mapped_column(JSON, default=list)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


OWN_PLACE = "place:"


class Channel(enum.StrEnum):
    """Where a sale or event happened (B0: every entry carries a channel).

    The ones below have always been there. A place the business added itself, such as its own website, is ``place:`` and
    its id (#493), so it is saved and sent in the same field."""

    EBAY = "ebay"
    WHATNOT = "whatnot"
    DIRECT = "direct"
    IN_PERSON = "in_person"
    TRADE = "trade"
    CONSIGNMENT = "consignment"  # our card, sold by someone else for a fee (#294)
    NONE = "none"

    @classmethod
    def _missing_(cls, value: object) -> Channel | None:
        """What ``Channel(value)`` gives for a value that isn't listed above; None refuses it."""
        if not isinstance(value, str) or not re.fullmatch(OWN_PLACE + r"[1-9][0-9]{0,8}", value):
            return None
        channel = str.__new__(cls, value)
        channel._name_ = channel._value_ = value
        return channel

    @property
    def place_id(self) -> int | None:
        return int(self.value.removeprefix(OWN_PLACE)) if self.value.startswith(OWN_PLACE) else None

    @classmethod
    def saved_as(cls, name: str) -> Channel:
        """From the word in the database: "EBAY" or "place:3"."""
        return cls(name) if name.startswith(OWN_PLACE) else cls[name]


class ChannelColumn(TypeDecorator[Channel]):
    """Saves a channel by its name, as an ``Enum`` column does, and leaves room for the business's own places."""

    impl = String(20)
    cache_ok = True

    def process_bind_param(self, value: str | None, dialect: Dialect) -> str | None:
        return None if value is None else Channel(value).name

    def process_result_value(self, value: str | None, dialect: Dialect) -> Channel | None:
        return None if value is None else Channel.saved_as(value)


class SellingPlace(Base):
    """A place to sell that the business added itself (services/selling_places.py)."""

    __tablename__ = "selling_places"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(40))
    fee_percent: Mapped[str] = mapped_column(String(10), default="0")  # of everything the buyer pays: "2.9"
    fee_fixed_cents: Mapped[int] = mapped_column(Integer, default=0)
    collects_tax: Mapped[bool] = mapped_column(Boolean)
    payment_method: Mapped[str] = mapped_column(String(30))  # the account it pays into, as a sale saves it
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    @property
    def channel(self) -> Channel:
        return Channel(f"{OWN_PLACE}{self.id}")


class CardStatus(enum.StrEnum):
    """B1: Hold, Listed, At grader, With a seller (#294), Sold, Lost / gone, Given away. The bundle box is Hold with
    location 'Bundle box'. A card of someone else that we gave back is Lost / gone too."""

    HOLD = "hold"
    LISTED = "listed"
    AT_GRADER = "at_grader"
    WITH_SELLER = "with_seller"
    SOLD = "sold"
    LOST = "lost"
    GIVEN_AWAY = "given_away"


class CardKind(enum.StrEnum):
    """What an item is (#436). It decides which details it has, and later where eBay puts it."""

    SPORTS = "sports"
    GAME = "game"  # one card of a trading card game, such as Pokémon: ``player`` is its character, ``sport`` its game
    SEALED_BOX = "sealed_box"
    SEALED_PACK = "sealed_pack"
    OTHER = "other"  # one card that is neither, such as Marvel


class Card(Base):
    """A card in inventory. Only the fields the ledger needs for now; the inventory module adds the rest."""

    __tablename__ = "cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    serial: Mapped[str] = mapped_column(String(20), unique=True)
    description: Mapped[str] = mapped_column(String(255), default="")
    status: Mapped[CardStatus] = mapped_column(Enum(CardStatus), default=CardStatus.HOLD)
    cost_cents: Mapped[int] = mapped_column(Integer, default=0)
    # Shipping, tax and fees paid on top of cost_cents, from the inventory sheet's "Price after fees". Not part of
    # 1290: the books have them as expenses. None when the sheet does not say.
    purchase_fees_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # B1 B: cheap similar cards from a bulk lot are one row; cost per card = cost_cents / group_count.
    group_count: Mapped[int] = mapped_column(Integer, default=1)
    sold_channel: Mapped[Channel | None] = mapped_column(ChannelColumn, nullable=True)
    purchase_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Which purchase or lot the card came from (the sheet's 'Details' column, e.g. 'JLJ Curveball').
    lot: Mapped[str] = mapped_column(String(120), default="")
    # B2 A: saved when the card is listed; the main way to match listings made before serial numbers.
    ebay_item_id: Mapped[str] = mapped_column(String(30), default="", index=True)
    # eBay's offer behind a listing CARDLOT made, which is what ends it (#231, step 2). Empty for a listing made on
    # eBay by hand: CARDLOT can't end those.
    ebay_offer_id: Mapped[str] = mapped_column(String(30), default="", server_default="")
    # The eBay order that bought this card, until the payout books the sale (#231, step 3). Empty otherwise.
    ebay_order_id: Mapped[str] = mapped_column(String(40), default="", server_default="")
    # A person typed that order's number (#231, step 5) and eBay hasn't confirmed it yet, so it may have a typo.
    ebay_order_by_hand: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    listed_price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    listed_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    kind: Mapped[str] = mapped_column(String(20), default=CardKind.SPORTS, server_default=CardKind.SPORTS.value)
    # The game, for a card of a trading card game.
    sport: Mapped[str] = mapped_column(String(40), default="", server_default="")
    # Who is working the card (listing, shipping): a partner's name, or empty.
    assigned_to: Mapped[str] = mapped_column(String(40), default="", server_default="")
    # Where the card physically is, e.g. 'Bundle box' after its third Whatnot showing with no bids (B3 A).
    location: Mapped[str] = mapped_column(String(60), default="", server_default="")
    times_shown: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # What is printed on the card and what shape it is in (blueprint page 7, 'Card details' and 'Grading').
    player: Mapped[str] = mapped_column(String(120), default="", server_default="")
    year: Mapped[str] = mapped_column(String(10), default="", server_default="")  # text, for "2025-26"
    manufacturer: Mapped[str] = mapped_column(String(40), default="", server_default="")
    set_name: Mapped[str] = mapped_column(String(80), default="", server_default="")
    card_number: Mapped[str] = mapped_column(String(20), default="", server_default="")
    insert_name: Mapped[str] = mapped_column(String(80), default="", server_default="")
    variation: Mapped[str] = mapped_column(String(80), default="", server_default="")
    team: Mapped[str] = mapped_column(String(60), default="", server_default="")
    language: Mapped[str] = mapped_column(String(30), default="", server_default="")  # not asked for on sports cards
    print_run: Mapped[str] = mapped_column(String(20), default="", server_default="")  # "/399" or "20/25"
    is_rookie: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    is_autographed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    is_relic: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    # The parallel's colour is the team's, and the number stamped on the card is the player's jersey number.
    is_color_match: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    is_number_match: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    # "Yes", "No" or "" for not known: tells a box that doesn't apply from one nobody filled in (#483).
    graded_answer: Mapped[str] = mapped_column(String(3), default="", server_default="")
    numbered_answer: Mapped[str] = mapped_column(String(3), default="", server_default="")
    grader: Mapped[str] = mapped_column(String(20), default="", server_default="")
    grade: Mapped[str] = mapped_column(String(10), default="", server_default="")
    cert_number: Mapped[str] = mapped_column(String(30), default="", server_default="")
    condition: Mapped[str] = mapped_column(String(30), default="", server_default="")
    notes: Mapped[str] = mapped_column(String(500), default="", server_default="")
    # A sale from before the app, as the inventory sheet recorded it (blueprint: "stored as history"). Sales made
    # in the app are Sale rows instead; services/completed_sales.py reads both.
    sheet_sold_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    sheet_sold_price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sheet_sold_net_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What a person saw this card last sell for on eBay, typed in for Sabo when eBay does not share sold prices.
    seen_sold_price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seen_sold_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # The consignment it is in (#294): someone else's card for good, ours only while a seller has it.
    consignment_id: Mapped[int | None] = mapped_column(ForeignKey("consignments.id"), nullable=True)
    # The lowest price its owner takes, or the lowest one the seller may take for ours.
    lowest_price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Brought in with a spreadsheet (#433). ``extra_fields`` are the columns we have no place for, their heading and
    # their words. ``import_fingerprint`` is what the card was then, so an undo can see that it was changed since.
    inventory_import_id: Mapped[int | None] = mapped_column(ForeignKey("inventory_imports.id"), nullable=True)
    import_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    extra_fields: Mapped[dict[str, str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)

    consignment: Mapped[Consignment | None] = relationship()

    @hybrid_property
    def is_someone_elses(self) -> bool:
        """We only sell it for its owner: it has no cost and stays out of every figure about our own cards. Also works
        in a query, as ``Card.is_someone_elses``."""
        return self.consignment is not None and self.consignment.direction == ConsignmentDirection.IN

    @is_someone_elses.inplace.expression
    @classmethod
    def _is_someone_elses_in_a_query(cls) -> ColumnElement[bool]:
        taken_in = Consignment.direction == ConsignmentDirection.IN
        return select(Consignment.id).where(Consignment.id == cls.consignment_id, taken_in).exists()


class InventoryImport(Base):
    """One spreadsheet of cards brought in (#433, services/inventory_imports.py). The file itself is never kept, only
    its SHA-256, to know it again. The counts are what came in, whatever happened to the cards since."""

    __tablename__ = "inventory_imports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    file_name: Mapped[str] = mapped_column(String(255))
    # What its cards are found by in the inventory (services/import_names.py). Empty on imports from before #481.
    name: Mapped[str] = mapped_column(String(120), default="", server_default="")
    file_hash: Mapped[str] = mapped_column(String(64), index=True)
    # What a person chose: the sheets, the columns they changed, the rows left out and which number is the day.
    choices: Mapped[dict] = mapped_column(JSON, default=dict)
    cards: Mapped[int] = mapped_column(Integer)
    rows: Mapped[int] = mapped_column(Integer)
    cost_cents: Mapped[int] = mapped_column(Integer)
    # Of ``cards``, the ones that went in piles kept by count (services/import_piles.py).
    pile_cards: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    sold_cards: Mapped[int] = mapped_column(Integer)
    rows_left_out: Mapped[int] = mapped_column(Integer)
    # Rows whose card was in before, or looked like one that was.
    rows_already_in: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # For each sheet, its headings and the field each one became, to read the same layout the same way next time.
    layouts: Mapped[list[dict] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    undone_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    undone_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    created_by: Mapped[User | None] = relationship(foreign_keys=[created_by_id])


class ConsignmentDirection(enum.StrEnum):
    IN = "in"  # we sell someone else's cards and keep a fee
    OUT = "out"  # someone else sells our cards and keeps a fee


class Consignment(Base):
    """Cards handed over together to be sold for a fee (#294, services/consignments.py), and the deal for them. The fee
    is a share of the price or a fixed amount per card: exactly one of the two is filled in."""

    __tablename__ = "consignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    direction: Mapped[ConsignmentDirection] = mapped_column(Enum(ConsignmentDirection))
    contact_id: Mapped[int] = mapped_column(ForeignKey("contacts.id"))
    start_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    fee_basis_points: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 2000 is 20%
    fee_per_card_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    contact: Mapped[Contact] = relationship()
    cards: Mapped[list[ConsignmentCard]] = relationship(
        back_populates="consignment", order_by="ConsignmentCard.id", passive_deletes=True
    )
    # Cards of the same owner kept by count (services/named_piles.py).
    piles: Mapped[list[LowValuePile]] = relationship(back_populates="consignment", order_by="LowValuePile.id")


class ConsignmentCard(Base):
    """One card in a consignment. ``ended_date`` is when it went back unsold, or was lost."""

    __tablename__ = "consignment_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    consignment_id: Mapped[int] = mapped_column(ForeignKey("consignments.id", ondelete="CASCADE"))
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    ended_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Someone else's card that we lost: what we owe its owner for it, and the entry that booked it.
    lost_owed_cents: Mapped[int] = mapped_column(Integer, default=0)
    lost_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )

    consignment: Mapped[Consignment] = relationship(back_populates="cards")
    card: Mapped[Card] = relationship()


class ConsignmentPayment(Base):
    """Money that settled consignment sales: we paid an owner (in), or a seller paid us (out). Below zero: it
    went back, because too much was paid. It goes with its draft entry, and stops counting when a posted one is
    reversed."""

    __tablename__ = "consignment_payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    contact_id: Mapped[int] = mapped_column(ForeignKey("contacts.id"))
    direction: Mapped[ConsignmentDirection] = mapped_column(Enum(ConsignmentDirection))
    paid_date: Mapped[date] = mapped_column(Date)
    amount_cents: Mapped[int] = mapped_column(Integer)
    payment_method: Mapped[str] = mapped_column(String(30))
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"))

    entry: Mapped[JournalEntry] = relationship()


class PhotoSide(enum.StrEnum):
    FRONT = "front"
    BACK = "back"


class CardPhoto(Base):
    """The front or back picture of a card. The file lives under files/card-photos/."""

    __tablename__ = "card_photos"
    __table_args__ = (UniqueConstraint("card_id", "side"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id"))
    side: Mapped[PhotoSide] = mapped_column(Enum(PhotoSide))
    stored_name: Mapped[str] = mapped_column(String(255), unique=True)
    content_type: Mapped[str] = mapped_column(String(40))


class EbayConnection(Base):
    """CARDLOT's permission to list on the business's eBay account, and what every listing uses. One row at most."""

    __tablename__ = "ebay_connections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    environment: Mapped[str] = mapped_column(String(20))
    refresh_token_encrypted: Mapped[str] = mapped_column(Text)
    # eBay's own id for the account, to know it when eBay says it was closed (#462). Empty on a sign-in from before.
    ebay_user_id: Mapped[str] = mapped_column(String(80), default="", server_default="")
    connected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # eBay's ids for the seller's saved policies and the place cards ship from. Empty until chosen.
    payment_policy_id: Mapped[str] = mapped_column(String(40), default="")
    return_policy_id: Mapped[str] = mapped_column(String(40), default="")
    fulfillment_policy_id: Mapped[str] = mapped_column(String(40), default="")
    location_key: Mapped[str] = mapped_column(String(60), default="")


class EbaySignIn(Base):
    """Someone is on eBay's page to connect the business's account (#444). The code went along and comes back once, and
    only with the same person at the same business. One row a person at most."""

    __tablename__ = "ebay_sign_ins"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GoalMetric(enum.StrEnum):
    SALES = "sales"  # cents
    PROFIT = "profit"  # cents
    CARDS = "cards"  # cards sold
    DAYS = "days"  # average days from purchase to sale, at most
    GROSS = "gross"  # cents: sales less what the cards cost
    MARGIN = "margin"  # net profit in whole percent of sales
    AVERAGE = "average"  # cents: net profit per card sold
    FEE_RATE = "fee_rate"  # fees and shipping in whole percent of sales, at most


class MonthlyGoal(Base):
    """What the partners want to reach every month (Performance, Goals). No row means no goal set."""

    __tablename__ = "monthly_goals"

    metric: Mapped[GoalMetric] = mapped_column(Enum(GoalMetric), primary_key=True)
    target: Mapped[int] = mapped_column(Integer)


class ExpenseNoteKind(enum.StrEnum):
    COST = "cost"  # money we could have kept
    LESSON = "lesson"  # what we do differently because of it


class ExpenseNote(Base):
    """Something a partner wrote down on Performance, Fees and expenses. Never booked: it changes no figure."""

    __tablename__ = "expense_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[ExpenseNoteKind] = mapped_column(Enum(ExpenseNoteKind))
    text: Mapped[str] = mapped_column(String(300))
    amount_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The written cost that a lesson answers.
    about_id: Mapped[int | None] = mapped_column(ForeignKey("expense_notes.id"), nullable=True)
    added_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GoalPeriod(enum.StrEnum):
    MONTH = "month"
    QUARTER = "quarter"
    YEAR = "year"


class PeriodGoal(Base):
    """What the partners want to reach every quarter or every year (#262), shared like the monthly goals. Monthly
    goals stay in ``monthly_goals``. No row means no goal set."""

    __tablename__ = "period_goals"

    period: Mapped[GoalPeriod] = mapped_column(Enum(GoalPeriod), primary_key=True)
    metric: Mapped[GoalMetric] = mapped_column(Enum(GoalMetric), primary_key=True)
    target: Mapped[int] = mapped_column(Integer)


class LostCardClaim(enum.StrEnum):
    TO_FILE = "to_file"
    FILED = "filed"
    PAID = "paid"
    NOT_PAID = "not_paid"  # turned down, or there was nothing to claim


class LostCard(Base):
    """A sold card that got lost in the mail, and the claim for it. Gone again once the card comes back. Never booked:
    eBay's payment comes in with a payout."""

    __tablename__ = "lost_cards"

    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), primary_key=True)
    shipped_on: Mapped[date] = mapped_column(Date)
    claim: Mapped[LostCardClaim] = mapped_column(Enum(LostCardClaim), default=LostCardClaim.TO_FILE)
    # Who files it, as Todo.owner; "" is everyone.
    owner: Mapped[str] = mapped_column(String(40), default="", server_default="")
    # Set only when the books count the card as gone, so it stays Lost until its cost is put back there.
    came_back_on: Mapped[date | None] = mapped_column(Date, nullable=True)

    card: Mapped[Card] = relationship()


class NotReceivedState(enum.StrEnum):
    OPEN = "open"
    WAITING = "waiting"  # closed, but the refund isn't through, or the sale isn't in CARDLOT yet
    LOOK = "look"  # refunded, but a person has to say which card is lost
    LOST = "lost"  # refunded, and the card is marked Lost
    ENDED = "ended"  # closed without a refund: it arrived, or the buyer let it go


class NotReceived(Base):
    """A buyer told eBay that an order never arrived (#318, services/not_received.py). Only the order's number: nothing
    about the buyer, nor what they wrote."""

    __tablename__ = "ebay_not_received"

    inquiry_id: Mapped[str] = mapped_column(String(60), primary_key=True)
    order_id: Mapped[str] = mapped_column(String(40), index=True)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    state: Mapped[NotReceivedState] = mapped_column(Enum(NotReceivedState), default=NotReceivedState.OPEN)


class GoalTarget(Base):
    """The goal as it was from the period starting ``starts`` on (#516), so an old period is judged by its own target.
    ``target`` None: the goal was taken away. No row for a period or any before it: nothing reliable was saved."""

    __tablename__ = "goal_targets"

    period: Mapped[GoalPeriod] = mapped_column(Enum(GoalPeriod), primary_key=True)
    metric: Mapped[GoalMetric] = mapped_column(Enum(GoalMetric), primary_key=True)
    starts: Mapped[date] = mapped_column(Date, primary_key=True)
    target: Mapped[int | None] = mapped_column(Integer, nullable=True)


class ShowStatus(enum.StrEnum):
    OPEN = "open"  # cards picked, results not in yet
    DONE = "done"


class ShowResult(enum.StrEnum):
    SOLD = "sold"
    NO_BIDS = "no_bids"
    CANCELLED = "cancelled"


class WhatnotShow(Base):
    """One Whatnot live show (B3 A): cards picked before it, each card's result after it."""

    __tablename__ = "whatnot_shows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    show_date: Mapped[date] = mapped_column(Date)
    status: Mapped[ShowStatus] = mapped_column(Enum(ShowStatus), default=ShowStatus.OPEN)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # Low-value cards planned as giveaways. What was really given away is a LowValueMove, saved with the results.
    giveaway_cards: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Counted during the stream, one tap each. Only a note until the results are saved.
    giveaways_given: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    cards: Mapped[list[WhatnotShowCard]] = relationship(
        back_populates="show", order_by="[WhatnotShowCard.position, WhatnotShowCard.id]"
    )


class WhatnotShowPlan(Base):
    """The Whatnot show still being planned (#262), one shared by all partners, saved as it is made. It is not a show:
    nothing reads it as an open show, and it changes no card. It goes when the show is saved or the plan thrown
    away. ``cards`` is [{"card_id", "listed"}], the price as typed. ``version`` goes up with every save, so two
    people saving at once can't silently lose one's work."""

    __tablename__ = "whatnot_show_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    show_date: Mapped[str] = mapped_column(String(10), default="")  # as picked, "" until a date is chosen
    giveaway_cards: Mapped[int] = mapped_column(Integer, default=0)
    cards: Mapped[list[dict]] = mapped_column(JSON, default=list)
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class StillLiveOnEbay(Base):
    """A card that left us while it was Listed (#231, step 1): its eBay listing may still be for sale. It stays on the
    "Still live on eBay" list until a person ticks that the listing is ended, or CARDLOT ends it on eBay (step 2).
    ``how`` is how it left. ``end_problem`` says why CARDLOT's last try to end it by itself failed."""

    __tablename__ = "ebay_still_live"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Goes with its card, so emptying the inventory for testing still works.
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    how: Mapped[str] = mapped_column(String(20))
    ebay_item_id: Mapped[str] = mapped_column(String(40), default="")
    ebay_offer_id: Mapped[str] = mapped_column(String(30), default="", server_default="")
    end_problem: Mapped[str] = mapped_column(String(255), default="", server_default="")
    end_code: Mapped[str] = mapped_column(String(40), default="", server_default="")  # eBay's code for it
    end_failing_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The card came back unsold after its listing was ended, and someone said no to listing it again.
    stays_off: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    left_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    card: Mapped[Card] = relationship()


class DoubleSale(Base):
    """A card that eBay sold although it had left us another way (#231, step 4). Every screen shows it until it is
    settled. Nothing about the buyer is kept."""

    __tablename__ = "ebay_double_sales"
    __table_args__ = (UniqueConstraint("card_id", "ebay_order_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Goes with its card, so emptying the inventory for testing still works.
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    ebay_order_id: Mapped[str] = mapped_column(String(40), index=True)
    order_cents: Mapped[int] = mapped_column(Integer, default=0)  # 0 when a person typed the order in
    by_hand: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")  # as Card.ebay_order_by_hand
    ordered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    other_cards: Mapped[int] = mapped_column(Integer, default=0)  # in the same order
    # How it left us, in words, as known when eBay's order came in: "sold at TEST show".
    where_sold: Mapped[str] = mapped_column(String(200), default="")
    sold_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sold_by: Mapped[str] = mapped_column(String(120), default="")
    found_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # When a person said they cancelled it on eBay, or eBay's order showed it (then without a person).
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    # eBay's number for the cancellation, when CARDLOT sent it for that person. Empty when it was done on eBay's page.
    cancellation_id: Mapped[str] = mapped_column(String(60), default="", server_default="")
    # Why CARDLOT's last try to cancel failed, so everyone sees it.
    cancel_problem: Mapped[str] = mapped_column(String(255), default="", server_default="")
    refund_state: Mapped[str] = mapped_column(String(20), default="")  # see services/double_sales.py
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    settled_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    outcome: Mapped[str] = mapped_column(String(20), default="")

    card: Mapped[Card] = relationship()


class EbayGroupOrder(Base):
    """Cards of a group that an eBay order bought, until the payout takes them out of it (services/ebay_group_orders.py,
    #476). Nothing about the buyer is kept."""

    __tablename__ = "ebay_group_orders"
    __table_args__ = (UniqueConstraint("card_id", "ebay_order_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Goes with its card, so emptying the inventory for testing still works.
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    ebay_order_id: Mapped[str] = mapped_column(String(40), index=True)
    count: Mapped[int] = mapped_column(Integer)

    card: Mapped[Card] = relationship()


class EbayHealth(Base):
    """Whether CARDLOT can still work with eBay (#231, step 5): what the last checks said. One row at most, and none
    before eBay is first connected. See services/ebay_health.py."""

    __tablename__ = "ebay_health"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failing_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    kind: Mapped[str] = mapped_column(String(20), default="")
    reason: Mapped[str] = mapped_column(String(255), default="")
    # Payouts are fetched about once an hour (#229), with a permission of their own.
    payouts_came_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payouts_failing_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payouts_reason: Mapped[str] = mapped_column(String(255), default="", server_default="")
    # Account deletion notices are picked up once an hour (#462).
    notices_failing_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notices_reason: Mapped[str] = mapped_column(String(255), default="", server_default="")
    # Why buyers' "it never arrived" requests can't be read (#318). Empty when they can.
    not_received_problem: Mapped[str] = mapped_column(String(255), default="", server_default="")
    # What the notice under the bell is about, so the same problem doesn't ring twice.
    said_kind: Mapped[str] = mapped_column(String(20), default="")
    said_row: Mapped[int] = mapped_column(Integer, default=0)


class EbayAutoEnd(Base):
    """Jesse's switch "End a listing by itself when its card is sold somewhere else" (#231, step 2). Off until he
    turns it on; no row means off. One row at most."""

    __tablename__ = "ebay_auto_end"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    is_on: Mapped[bool] = mapped_column(Boolean, default=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    changed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    changed_by: Mapped[User | None] = relationship()


class WhatnotShowCard(Base):
    """A card in a show. A sold card waits here for the Whatnot payout (B3 B matches orders by show and card)."""

    __tablename__ = "whatnot_show_cards"
    __table_args__ = (UniqueConstraint("show_id", "card_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("whatnot_shows.id"))
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id"), index=True)
    listed_cents: Mapped[int] = mapped_column(Integer)
    result: Mapped[ShowResult | None] = mapped_column(Enum(ShowResult), nullable=True)
    # This card's share of the winning price; a 2-for-1 is split by listed price on the screen.
    sold_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Cards sold together as one 2-for-1 listing share a bundle number.
    bundle: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The order the cards are shown in.
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Marked during the stream (#220). Notes only: nothing but the result above changes a card.
    mark: Mapped[ShowResult | None] = mapped_column(Enum(ShowResult), nullable=True)
    mark_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mark_bundle: Mapped[int | None] = mapped_column(Integer, nullable=True)
    marked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Whatnot sales have no ``Sale`` row, so when a sold card went in the mail is kept here (services/shipping.py).
    shipped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    shipped_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    shipped_by: Mapped[User | None] = relationship()
    show: Mapped[WhatnotShow] = relationship(back_populates="cards")
    card: Mapped[Card] = relationship()


class CardShow(Base):
    """A card show we sell and buy at (#220). Its sales and buys are drafts until the final OK after it
    (services/show_booking.py). ``client_id`` is made on
    the device, here and on each sale and buy, so sending one twice does nothing."""

    __tablename__ = "card_shows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    client_id: Mapped[str] = mapped_column(String(60), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    show_date: Mapped[date] = mapped_column(Date)
    place: Mapped[str] = mapped_column(String(120), default="", server_default="")
    # Where its sales tax goes (services/sales_tax.py): "" is the business's own state, and a state's usual rate.
    tax_state: Mapped[str] = mapped_column(String(2), default="", server_default="")
    tax_place: Mapped[str] = mapped_column(String(80), default="", server_default="")
    # The calendar event it was made from, and which of its days (#150). See services/calendar_shows.py.
    calendar_event_id: Mapped[int | None] = mapped_column(
        ForeignKey("calendar_events.id", ondelete="SET NULL"), nullable=True
    )
    event_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Made ahead of time. Nothing can be sold or bought until it is started, on the day.
    planned: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    start_cash_cents: Mapped[int] = mapped_column(Integer)
    # False on a shopping trip: nobody counts any cash, so nothing is over or short.
    has_cash_box: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    counted_cash_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # When services/show_money.py looked for Venmo, Zelle and PayPal payments that never came. Once per show.
    money_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The entry made at closing. None when nothing was sold and the cash was right.
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True)
    # The expense that paid for the table, once someone linked it (services/show_table_fee.py).
    table_fee_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )
    # Someone said there was no drive to log (services/show_drives.py). Empty again when that is undone.
    no_drive_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    sales: Mapped[list[CardShowSale]] = relationship(back_populates="show", order_by="CardShowSale.id")
    buys: Mapped[list[CardShowBuy]] = relationship(back_populates="show", order_by="CardShowBuy.id")
    drafts: Mapped[list[CardShowDraft]] = relationship(order_by="CardShowDraft.id", cascade="all, delete-orphan")


class CardShowSale(Base):
    """One buyer's sale, logged at the show."""

    __tablename__ = "card_show_sales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("card_shows.id"))
    client_id: Mapped[str] = mapped_column(String(60), unique=True)
    payment_method: Mapped[str] = mapped_column(String(30))
    buyer: Mapped[str] = mapped_column(String(120), default="", server_default="")  # only if someone typed it
    # The sales tax that was inside what the buyer paid. None on a sale logged before #233: its tax comes on top.
    tax_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What the card reader or app kept (#493). None: nobody said.
    fee_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The sale's own entry. None on a sale logged before #233: closing the show books it.
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True)
    # When it was sold. A changed sale is a new row that keeps the time of the first one.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # What it was before each change, as JSON (services/show_changes.py).
    changes: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")

    show: Mapped[CardShow] = relationship(back_populates="sales")
    lines: Mapped[list[CardShowSaleLine]] = relationship(order_by="CardShowSaleLine.id", cascade="all, delete-orphan")
    entry: Mapped[JournalEntry | None] = relationship()


class CardShowDraft(Base):
    """A sale, buy or trade that is half typed at the show (#233), so another device can go on with it. It is in no
    books and holds no cards. ``content`` is what the screen had, as JSON. Booking the same ``client_id`` deletes it."""

    __tablename__ = "card_show_drafts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("card_shows.id"))
    client_id: Mapped[str] = mapped_column(String(60), unique=True)
    kind: Mapped[str] = mapped_column(String(10))
    content: Mapped[str] = mapped_column(Text)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    device_id: Mapped[str] = mapped_column(String(60))  # made on the device: only it may save over the draft
    device: Mapped[str] = mapped_column(String(40))  # in words, such as "iPad"
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user: Mapped[User | None] = relationship()


class CardShowSaleLine(Base):
    """What was sold. ``card_id`` is empty for ``count`` cards from the low-value pile, which also stands for every card
    that isn't in the inventory, and for a card that is no longer in CARDLOT."""

    __tablename__ = "card_show_sale_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("card_show_sales.id", ondelete="CASCADE"))
    card_id: Mapped[int | None] = mapped_column(ForeignKey("cards.id", ondelete="SET NULL"), nullable=True)
    # The pile with a name that low-value cards came from. Empty: the one without a name.
    pile_id: Mapped[int | None] = mapped_column(ForeignKey("low_value_piles.id", ondelete="SET NULL"), nullable=True)
    description: Mapped[str] = mapped_column(String(255), default="")
    count: Mapped[int] = mapped_column(Integer, default=1)
    price_cents: Mapped[int] = mapped_column(Integer)  # without the sales tax
    was_listed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")  # maybe still on eBay
    # What the buyer paid for this card, tax included, when the seller set it. "Fix" fills it in again.
    paid_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)

    card: Mapped[Card | None] = relationship()


class CardShowBuy(Base):
    """What was bought from one person at the show, for one price. Its entry names every card, and ``card`` is the first
    one. A trade is a buy that some of our cards went into: its price is only the cash we paid. Deleting a draft takes
    the buy away too."""

    __tablename__ = "card_show_buys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("card_shows.id"))
    client_id: Mapped[str] = mapped_column(String(60), unique=True)
    vendor: Mapped[str] = mapped_column(String(120), default="")
    description: Mapped[str] = mapped_column(String(255))
    price_cents: Mapped[int] = mapped_column(Integer)
    received_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")  # cash they paid us in a trade
    payment_method: Mapped[str] = mapped_column(String(30))
    # Who paid when a partner did, and whether to pay them back, so a correction starts with the right ones.
    partner: Mapped[str] = mapped_column(String(20), default="", server_default="")
    personal_choice: Mapped[str] = mapped_column(String(20), default="", server_default="")
    # The serials of our traded cards that were Listed, so they may still be on eBay. With a space between them.
    listed_out: Mapped[str] = mapped_column(Text, default="", server_default="")
    card_id: Mapped[int | None] = mapped_column(ForeignKey("cards.id", ondelete="SET NULL"), nullable=True)
    # Small cards bought by count, straight into the low-value pile. Then there is no ``card``.
    pile_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"))
    # As on a sale. The time is empty on a buy saved before it was kept: then its entry has it.
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=True)
    changes: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")

    show: Mapped[CardShow] = relationship(back_populates="buys")
    card: Mapped[Card | None] = relationship()
    entry: Mapped[JournalEntry] = relationship()


class GradingSubmission(Base):
    """Cards sent to a grader together, and when they should be back (#219). The money is in the entry; undoing the
    entry takes the submission away. ``entry_id`` is empty only when no grading entry names the cards."""

    __tablename__ = "grading_submissions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    grader: Mapped[str] = mapped_column(String(20))
    sent_date: Mapped[date] = mapped_column(Date)
    expected_return: Mapped[date | None] = mapped_column(Date, nullable=True)
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    entry: Mapped[JournalEntry | None] = relationship()
    cards: Mapped[list[GradingCard]] = relationship(
        back_populates="submission", order_by="GradingCard.id", passive_deletes=True
    )


class GradingCard(Base):
    """One card in a submission. Its grade and cert number are kept on the card itself."""

    __tablename__ = "grading_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("grading_submissions.id", ondelete="CASCADE"))
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    # What the submission added to this card's cost; None when it isn't known.
    added_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    returned_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    submission: Mapped[GradingSubmission] = relationship(back_populates="cards")
    card: Mapped[Card] = relationship()


class LowValueMoveKind(enum.StrEnum):
    ADDED = "added"
    BINDER = "binder"
    CARD = "card"  # one card, logged on its own
    GIVEAWAY = "giveaway"
    SOLD = "sold"
    RETURNED = "returned"  # back from a buyer
    LOST = "lost"  # lost, damaged or thrown away
    COUNTED = "counted"  # a recount that only changed the number, never the cost
    WENT_BACK = "went back"  # to the owner of a pile that isn't ours


class LowValuePile(Base):
    """Low-value cards kept apart under a name (services/named_piles.py). How many there are and what they cost is the
    sum of the pile's ``LowValueMove`` rows."""

    __tablename__ = "low_value_piles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    name_key: Mapped[str] = mapped_column(String(120), unique=True)  # the same for every spelling
    asking_price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)  # for one card
    # Someone else's cards that we sell for a fee: the deal they came in with. They have no cost, and aren't our stock.
    consignment_id: Mapped[int | None] = mapped_column(ForeignKey("consignments.id"), nullable=True)
    # The spreadsheet that made this pile. One that got more cards from a spreadsheet isn't marked.
    inventory_import_id: Mapped[int | None] = mapped_column(ForeignKey("inventory_imports.id"), nullable=True)
    # What the import saved, to see whether a person changed it since.
    import_fingerprint: Mapped[str] = mapped_column(String(64), default="", server_default="")

    consignment: Mapped[Consignment | None] = relationship(back_populates="piles")


class LowValueMove(Base):
    """Cards going into or out of the low-value pool, which is the sum of these rows (services/low_value_cards.py).

    ``cards`` and ``cost_cents`` are below zero when cards leave. The database deletes a move with its draft entry or
    its card, which puts the cards back.
    """

    __tablename__ = "low_value_moves"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[LowValueMoveKind] = mapped_column(Enum(LowValueMoveKind))
    move_date: Mapped[date] = mapped_column(Date)
    cards: Mapped[int] = mapped_column(Integer)
    cost_cents: Mapped[int] = mapped_column(Integer)
    note: Mapped[str] = mapped_column(String(255), default="")
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), nullable=True)
    # The lot these cards came from, when it is known (services/lot_shares.py). Never set on a giveaway or a sale.
    lot: Mapped[str] = mapped_column(String(120), default="", server_default="")
    # None: the low-value cards without a pile name.
    pile_id: Mapped[int | None] = mapped_column(ForeignKey("low_value_piles.id"), nullable=True)
    # Someone else's cards that we lost: what we owe their owner for them. The entry books it.
    owed_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # The spreadsheet they came in with, to take them out again with it (services/import_piles.py).
    inventory_import_id: Mapped[int | None] = mapped_column(ForeignKey("inventory_imports.id"), nullable=True)
    # What the import saved, to see whether a person changed it since.
    import_fingerprint: Mapped[str] = mapped_column(String(64), default="", server_default="")
    # Cards of a sale that came back after their money did, so without an entry (services/problems.py).
    sale_pile_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("sale_pile_items.id", ondelete="CASCADE"), nullable=True
    )
    # The binder these cards became, or the card that was logged on its own.
    card_id: Mapped[int | None] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), nullable=True)
    show_id: Mapped[int | None] = mapped_column(ForeignKey("whatnot_shows.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    entry: Mapped[JournalEntry | None] = relationship()
    card: Mapped[Card | None] = relationship()


class LowValueLotShare(Base):
    """How much of the low-value pool came from one lot, as marked by a person (services/lot_shares.py). What has been
    taken out for the lot since is in its ``LowValueMove`` rows, not here."""

    __tablename__ = "low_value_lot_shares"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lot: Mapped[str] = mapped_column(String(120))
    lot_key: Mapped[str] = mapped_column(String(120), unique=True)  # the same for every spelling (card_names.name_key)
    cost_cents: Mapped[int] = mapped_column(Integer)
    cards: Mapped[int | None] = mapped_column(Integer, nullable=True)  # None: not counted


class LotChangeKind(enum.StrEnum):
    SPLIT = "split"
    JOIN = "join"
    RENAME = "rename"


class LotChange(Base):
    """A lot that was split, joined with another or renamed (services/lot_changes.py). ``details`` is what it takes to
    undo it, as JSON. Undoing deletes the row."""

    __tablename__ = "lot_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[LotChangeKind] = mapped_column(Enum(LotChangeKind))
    from_lot: Mapped[str] = mapped_column(String(120))
    to_lot: Mapped[str] = mapped_column(String(120))
    details: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ContactKind(enum.StrEnum):
    VENDOR = "vendor"
    BUYER = "buyer"
    PARTNER = "partner"
    OTHER = "other"


class Contact(Base):
    """Vendors, buyers, partners and the accountant (B9 A)."""

    __tablename__ = "contacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    kind: Mapped[ContactKind] = mapped_column(Enum(ContactKind), default=ContactKind.OTHER)
    state: Mapped[str] = mapped_column(String(2), default="")
    accepts_resale_certificate: Mapped[bool] = mapped_column(Boolean, default=False)
    # A phone number, email or handle, for the people we consign with (#294).
    reach: Mapped[str] = mapped_column(String(160), default="", server_default="")


class EntryStatus(enum.StrEnum):
    """B0: Draft -> Posted -> Reconciled -> Locked. Only Jesse posts and locks."""

    DRAFT = "draft"
    POSTED = "posted"
    RECONCILED = "reconciled"
    LOCKED = "locked"


class EntrySource(enum.StrEnum):
    """What kind of event made the entry, so reports and the review list can group them."""

    PURCHASE = "purchase"
    SALE = "sale"
    PAYOUT = "payout"
    COGS = "cogs"
    EXPENSE = "expense"
    PARTNER = "partner"
    MILEAGE = "mileage"
    TRANSFER = "transfer"
    REFUND = "refund"
    WRITE_OFF = "write_off"
    OPENING = "opening"
    XERO_HISTORY = "xero_history"
    QUICKBOOKS_HISTORY = "quickbooks_history"
    MANUAL = "manual"
    CONSIGNMENT = "consignment"  # settling up with an owner or a seller, not the sale itself (#294)
    BANK = "bank"  # a statement line coded to an account in Reconcile (Xero's spend and receive money)
    REVERSAL = "reversal"


# Entries that came over from another program. They are read-only.
HISTORY_SOURCES = (EntrySource.XERO_HISTORY, EntrySource.QUICKBOOKS_HISTORY)


class JournalEntry(Base):
    """A balanced journal entry. Posted entries are never edited or deleted, only reversed (B0). Only the name
    of a person who asked to be deleted goes out of its words (services/person_data.py)."""

    __tablename__ = "journal_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entry_date: Mapped[date] = mapped_column(Date, index=True)
    reference: Mapped[str] = mapped_column(String(160))
    source: Mapped[EntrySource] = mapped_column(Enum(EntrySource))
    channel: Mapped[Channel] = mapped_column(ChannelColumn, default=Channel.NONE)
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("contacts.id"), nullable=True)
    status: Mapped[EntryStatus] = mapped_column(Enum(EntryStatus), default=EntryStatus.DRAFT)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    posted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reverses_entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)
    reversed_by_entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)

    lines: Mapped[list[JournalLine]] = relationship(
        back_populates="entry", cascade="all, delete-orphan", order_by="JournalLine.id"
    )

    @property
    def debit_total_cents(self) -> int:
        return sum(line.debit_cents for line in self.lines)

    @property
    def credit_total_cents(self) -> int:
        return sum(line.credit_cents for line in self.lines)


class PurchaseForm(Base):
    """The New Purchase, Bulk add or Trade form an entry was saved from (#524). ``client_id`` is made on the screen for
    each form, so sending one twice books it once. ``contents`` is a fingerprint of what was on it."""

    __tablename__ = "purchase_forms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    client_id: Mapped[str] = mapped_column(String(60), unique=True)
    contents: Mapped[str] = mapped_column(String(64))
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"))

    entry: Mapped[JournalEntry] = relationship()


class PurchaseDraft(Base):
    """A New Purchase that is half typed (#518), one per person and only for them. It is in no books and makes no cards.
    ``content`` is what the screen had, as JSON; ``client_id`` becomes the ``PurchaseForm``'s once it is saved.
    A finished or discarded one stays as a row with no ``content``, so a late autosave can't bring it back."""

    __tablename__ = "purchase_drafts"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    client_id: Mapped[str] = mapped_column(String(60))
    content: Mapped[str] = mapped_column(Text)
    # Remembered here too, because the ``PurchaseForm`` goes when somebody deletes its entry.
    was_saved: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class JournalLine(Base):
    """One side of an entry. Exactly one of debit_cents / credit_cents is above zero."""

    __tablename__ = "journal_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    debit_cents: Mapped[int] = mapped_column(Integer, default=0)
    credit_cents: Mapped[int] = mapped_column(Integer, default=0)
    description: Mapped[str] = mapped_column(String(255), default="")
    card_id: Mapped[int | None] = mapped_column(ForeignKey("cards.id"), nullable=True, index=True)
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("contacts.id"), nullable=True)
    # A grading fee added to its card's cost. Empty only on lines saved before this column, until ``init_db`` fills it.
    is_grading: Mapped[bool | None] = mapped_column(Boolean, default=False, nullable=True)
    # Only on sales tax (#431): the state it is for, and in a trade the amount it was worked out on. No state means the
    # business's own, no amount means everything our cards in the trade sold for.
    tax_state: Mapped[str | None] = mapped_column(String(2), nullable=True)
    taxable_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)

    entry: Mapped[JournalEntry] = relationship(back_populates="lines")
    account: Mapped[Account] = relationship()
    card: Mapped[Card | None] = relationship()


class Receipt(Base):
    """A receipt photo or PDF kept with an entry (B1 A, B6 A). The file lives under files/receipts/."""

    __tablename__ = "receipts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id"), index=True)
    file_name: Mapped[str] = mapped_column(String(255))
    stored_name: Mapped[str] = mapped_column(String(255), unique=True)
    content_type: Mapped[str] = mapped_column(String(40))
    size_bytes: Mapped[int] = mapped_column(Integer)
    uploaded_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Document(Base):
    """One version of a company paper (#151). The file lives under files/documents/ as ``file_key``; ``name`` is only
    for people. ``replaces_id`` is the version before this one, and each can be replaced only once."""

    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    folder: Mapped[str] = mapped_column(String(40), index=True)
    file_key: Mapped[str] = mapped_column(String(80), unique=True)
    size: Mapped[int] = mapped_column(Integer)
    content_type: Mapped[str] = mapped_column(String(100))
    uploaded_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    replaces_id: Mapped[int | None] = mapped_column(ForeignKey("documents.id"), nullable=True, unique=True)
    # Papers that run out (#234); the rules are in services/document_expiry.py.
    expires_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    renews_every_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    renewal_cost_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    renew_at: Mapped[str] = mapped_column(String(500), default="", server_default="")
    # The latest reminder given for this date, in days before it (60, 30, 7 or 0). None: none yet.
    reminded_days_before: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What renewing cost, on its way into the books: services/renewal_costs.py. The account is picked once and kept.
    cost_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    renewed_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    cost_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )
    cost_paid_another_way: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    cost_asked: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")  # the notice was given

    cost_account: Mapped[Account | None] = relationship()
    cost_entry: Mapped[JournalEntry | None] = relationship()
    uploaded_by: Mapped[User | None] = relationship(foreign_keys=[uploaded_by_id])
    deleted_by: Mapped[User | None] = relationship(foreign_keys=[deleted_by_id])
    replaces: Mapped[Document | None] = relationship(remote_side=[id])


class Sale(Base):
    """One sale to one buyer, on any channel (B9 A). Its entry holds the money; this keeps the sale facts."""

    __tablename__ = "sales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    channel: Mapped[Channel] = mapped_column(ChannelColumn)
    # At a place of our own (#493) that collects the sales tax itself: then none of it is ours to pay.
    place_collects_tax: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    sale_date: Mapped[date] = mapped_column(Date, index=True)
    order_number: Mapped[str] = mapped_column(String(60), default="")
    buyer_contact_id: Mapped[int | None] = mapped_column(ForeignKey("contacts.id"), nullable=True)
    buyer_state: Mapped[str] = mapped_column(String(2), default="")
    payment_method: Mapped[str] = mapped_column(String(30), default="")
    shipping_cents: Mapped[int] = mapped_column(Integer, default=0)
    shipping_refunded_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    tax_cents: Mapped[int] = mapped_column(Integer, default=0)
    # The tax is on the shipping too (#431), so shipping that is refunded brings its tax back.
    shipping_taxed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    # What PayPal or Venmo kept on a sale we took ourselves (#272, part 5). None: not entered yet, so its profit is
    # before fees. Booked once: with the sale, or later by ``sales.add_fee``.
    fee_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The fee's own entry when it was added later, so undoing that entry takes the fee off the sale again.
    fee_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )
    # When someone clicked "Shipped" (services/shipping.py). Never touches the books.
    shipped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    shipped_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    shipped_by: Mapped[User | None] = relationship()
    items: Mapped[list[SaleItem]] = relationship(back_populates="sale", order_by="SaleItem.id")
    pile_items: Mapped[list[SalePileItem]] = relationship(order_by="SalePileItem.id", cascade="all, delete-orphan")


class ShippingWatchStart(Base):
    """One row: the day this database got the shipping watch. Sales from before it have no shipped date and most went
    out long ago, so the watch leaves them out."""

    __tablename__ = "shipping_watch_start"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    started_on: Mapped[date] = mapped_column(Date)


class SaleItemOutcome(enum.StrEnum):
    """B5: what became of a sold card after a problem."""

    SOLD = "sold"
    CANCELLED = "cancelled"
    RETURNED = "returned"
    LOST_OR_REFUNDED = "lost_or_refunded"


class SaleItem(Base):
    """One card in a sale, with its price and the cost that moved to 5000."""

    __tablename__ = "sale_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id"), index=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id"), index=True)
    price_cents: Mapped[int] = mapped_column(Integer)
    cost_cents: Mapped[int] = mapped_column(Integer)
    refunded_cents: Mapped[int] = mapped_column(Integer, default=0)
    # B2 C: item price + shipping charged - that order's fees - its labels. Profit = this - cost_cents.
    net_after_fees_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What else moved with a refund of eBay or Whatnot (#720): fees that came back, less shipping that was given back.
    refund_fees_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    outcome: Mapped[SaleItemOutcome] = mapped_column(Enum(SaleItemOutcome), default=SaleItemOutcome.SOLD)
    # Sold on consignment (#294), either way.
    consignment_id: Mapped[int | None] = mapped_column(ForeignKey("consignments.id"), nullable=True)
    # Someone else's card: the owner's part of the price as agreed, and what is left of it after refunds.
    owner_share_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    owner_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    sale: Mapped[Sale] = relationship(back_populates="items")
    card: Mapped[Card] = relationship()


class SalePileItem(Base):
    """Low-value cards sold by count in a sale (services/pile_sales.py). ``cost_cents`` is what moved to 5000: less than
    their share, or nothing, when more were sold at an event than the pile held."""

    __tablename__ = "sale_pile_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id"), index=True)
    description: Mapped[str] = mapped_column(String(255), default="")
    count: Mapped[int] = mapped_column(Integer)
    price_cents: Mapped[int] = mapped_column(Integer)  # for all of them, without the sales tax
    cost_cents: Mapped[int] = mapped_column(Integer)
    refunded_cents: Mapped[int] = mapped_column(Integer, default=0)
    returned: Mapped[int] = mapped_column(Integer, default=0)  # how many are back in the pile
    net_after_fees_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)  # on eBay, as on ``SaleItem``
    # The pile with a name that they came from, and go back to.
    pile_id: Mapped[int | None] = mapped_column(ForeignKey("low_value_piles.id"), nullable=True)
    # Someone else's cards, as on ``SaleItem``: the deal, the owner's part as agreed, and what of it we owe now.
    consignment_id: Mapped[int | None] = mapped_column(ForeignKey("consignments.id"), nullable=True)
    owner_share_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    owner_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    consignment: Mapped[Consignment | None] = relationship()


class PayoutStatus(enum.StrEnum):
    """B2 B: Draft until every check passes and it is posted; Reconciled once matched to the bank deposit."""

    DRAFT = "draft"
    POSTED = "posted"
    RECONCILED = "reconciled"


class Payout(Base):
    """One eBay or Whatnot payout, imported from its file (B2, B3, B9 A)."""

    __tablename__ = "payouts"
    __table_args__ = (UniqueConstraint("channel", "payout_ref"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    channel: Mapped[Channel] = mapped_column(ChannelColumn)
    payout_ref: Mapped[str] = mapped_column(String(60))
    payout_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    deposit_date: Mapped[date] = mapped_column(Date)
    net_cents: Mapped[int] = mapped_column(Integer)
    file_amount_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    file_name: Mapped[str] = mapped_column(String(255), default="")
    status: Mapped[PayoutStatus] = mapped_column(Enum(PayoutStatus), default=PayoutStatus.DRAFT)
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)
    cogs_entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)
    failed_checks: Mapped[str] = mapped_column(Text, default="")
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    lines: Mapped[list[PayoutLine]] = relationship(back_populates="payout", order_by="PayoutLine.row_number")


class MatchMethod(enum.StrEnum):
    """How an order line found its card (backend notes, PayoutReview: shown so Jesse can check it)."""

    CUSTOM_LABEL = "custom_label"
    ITEM_ID = "item_id"
    SHOW = "show"
    MANUAL = "manual"


class PayoutLine(Base):
    """One row of the payout file, sorted into a kind (B2 D) and, for orders, matched to a card."""

    __tablename__ = "payout_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    payout_id: Mapped[int] = mapped_column(ForeignKey("payouts.id"), index=True)
    row_number: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(20))
    raw_type: Mapped[str] = mapped_column(String(60), default="")
    order_number: Mapped[str] = mapped_column(String(60), default="")
    item_id: Mapped[str] = mapped_column(String(30), default="")
    title: Mapped[str] = mapped_column(String(255), default="")
    custom_label: Mapped[str] = mapped_column(String(60), default="")
    description: Mapped[str] = mapped_column(String(255), default="")
    hold_reason: Mapped[str] = mapped_column(String(255), default="")
    buyer_state: Mapped[str] = mapped_column(String(10), default="")
    item_cents: Mapped[int] = mapped_column(Integer, default=0)
    shipping_cents: Mapped[int] = mapped_column(Integer, default=0)
    fees_json: Mapped[str] = mapped_column(Text, default="{}")
    charity_cents: Mapped[int] = mapped_column(Integer, default=0)
    ebay_tax_cents: Mapped[int] = mapped_column(Integer, default=0)
    net_cents: Mapped[int] = mapped_column(Integer)
    card_id: Mapped[int | None] = mapped_column(ForeignKey("cards.id"), nullable=True, index=True)
    sale_item_id: Mapped[int | None] = mapped_column(ForeignKey("sale_items.id"), nullable=True, index=True)
    match_method: Mapped[MatchMethod | None] = mapped_column(Enum(MatchMethod), nullable=True)
    review_reason: Mapped[str] = mapped_column(String(255), default="")
    # Low-value cards sold by count, when that is what the line sold (#476). Then ``card_id`` stays empty.
    pile_item_id: Mapped[int | None] = mapped_column(ForeignKey("sale_pile_items.id"), nullable=True)
    # How many the buyer took, as the file says. None: it doesn't say, or the line came in before this was kept.
    quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)

    payout: Mapped[Payout] = relationship(back_populates="lines")
    card: Mapped[Card | None] = relationship()


class PayoutLineItem(Base):
    """A line that sold several cards (#476): each one after the first, which is on the line itself."""

    __tablename__ = "payout_line_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    payout_line_id: Mapped[int] = mapped_column(ForeignKey("payout_lines.id"), index=True)
    sale_item_id: Mapped[int] = mapped_column(ForeignKey("sale_items.id"), index=True)


class FeedLineStatus(enum.StrEnum):
    """B7 A: every line is Unmatched until it is matched to events or turned into a new one."""

    UNMATCHED = "unmatched"
    RECONCILED = "reconciled"


class FeedLine(Base):
    """One line of a bank, PayPal or Venmo statement (B7, B9 A)."""

    __tablename__ = "feed_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    line_date: Mapped[date] = mapped_column(Date)
    description: Mapped[str] = mapped_column(String(255))
    amount_cents: Mapped[int] = mapped_column(Integer)
    balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dedup_key: Mapped[str] = mapped_column(String(400), unique=True)
    status: Mapped[FeedLineStatus] = mapped_column(Enum(FeedLineStatus), default=FeedLineStatus.UNMATCHED)
    file_name: Mapped[str] = mapped_column(String(255), default="")
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # Reconcile's Discuss tab: a note about a line not yet reconciled (a question for the accountant, a reminder).
    note: Mapped[str] = mapped_column(Text, default="", server_default="")
    # Plaid's transaction id, once the live bank feed has seen this line (services/bank_connections.py).
    external_id: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    # PayPal and Venmo lines (#145): "fee" or "transfer" when the statement says so (imports/wallet.py LineRole).
    role: Mapped[str] = mapped_column(String(20), default="", server_default="")
    # Why a person must look at the line before it is booked. Such a line is never matched by "OK every match".
    flag: Mapped[str] = mapped_column(String(255), default="", server_default="")

    account: Mapped[Account] = relationship()
    matches: Mapped[list[FeedMatch]] = relationship(back_populates="feed_line")


class StatementLayout(Base):
    """How the latest statement of an account was read (#432, imports/any_statement.py), to read the next one the same
    way. PayPal, Venmo and the business bank's own file have importers of their own and need none."""

    __tablename__ = "statement_layouts"

    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), primary_key=True)
    # Each heading and what it is: {"Trans Date": "date", "Category": null}.
    columns: Mapped[dict[str, str | None]] = mapped_column(JSON)
    # What a person answered, or the dates and balances showed. None: it didn't come up.
    day_first: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    plus_is_out: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class BankConnection(Base):
    """A live feed from the bank through Plaid (B7 A). One per money account."""

    __tablename__ = "bank_connections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), unique=True)
    # Plaid's sandbox (pretend banks) or production. A token only works in the one it was made in.
    environment: Mapped[str] = mapped_column(String(20))
    institution_name: Mapped[str] = mapped_column(String(160))
    access_token_encrypted: Mapped[str] = mapped_column(Text)
    # Which account at the bank feeds this one; empty until it is known.
    plaid_account_id: Mapped[str] = mapped_column(String(120), default="")
    bank_account_mask: Mapped[str] = mapped_column(String(10), default="")
    # Older transactions are left out: they came in by statement file or are already in the Xero history.
    start_date: Mapped[date] = mapped_column(Date)
    # Plaid's bookmark: the next check asks only for what changed since.
    cursor: Mapped[str] = mapped_column(Text, default="")
    balance_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    balance_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error_code: Mapped[str] = mapped_column(String(80), default="")
    error_message: Mapped[str] = mapped_column(Text, default="")
    # When everyone was last told that this feed has stopped, and why; empty while it works.
    warned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    warned_code: Mapped[str] = mapped_column(String(80), default="", server_default="")
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    account: Mapped[Account] = relationship()


class Notification(Base):
    """Something the server noticed that everyone should know, shown under the bell."""

    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    title: Mapped[str] = mapped_column(String(255))
    body: Mapped[str] = mapped_column(Text, default="")
    # The bookkeeping screen it opens, on this account: "reconcile" or "bank-accounts". Or "backups", in Settings,
    # which has no account. "inventory:<watch>" is the cards one of Sabo's watches means, "sabo:sell" a page of Sabo's.
    screen: Mapped[str] = mapped_column(String(40))
    account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"))
    # What sort of news it is, for each person's notification settings: see KINDS in services/notifications.py.
    # Empty or unknown kinds are always shown.
    kind: Mapped[str] = mapped_column(String(40), default="", server_default="")
    # Who it is for: a username, or empty for everyone (#150). A calendar reminder can be for one partner only.
    for_username: Mapped[str] = mapped_column(String(80), default="", server_default="")


class NotificationSetting(Base):
    """A kind of notification one person switched off or back on (Settings › Notifications). No row means shown."""

    __tablename__ = "notification_settings"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(40), primary_key=True)
    shown: Mapped[bool] = mapped_column(Boolean, default=True)


class AlertAddress(Base):
    """Where a person gets emails about urgent news (services/alert_emails.py). ``email`` is the address they proved is
    theirs, with a code. Only a hash of the code is stored."""

    __tablename__ = "alert_addresses"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), default="")
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    code_email: Mapped[str] = mapped_column(String(254), default="")
    code_hash: Mapped[str] = mapped_column(String(64), default="")
    code_made_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    wrong_tries: Mapped[int] = mapped_column(Integer, default=0)
    codes_sent: Mapped[int] = mapped_column(Integer, default=0)
    codes_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AlertChoice(Base):
    """Whether one person wants an email about a kind of news. No row: owners do, others don't."""

    __tablename__ = "alert_choices"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(40), primary_key=True)
    wanted: Mapped[bool] = mapped_column(Boolean)
    since: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # nothing from before is sent


class AlertTimes(Base):
    """When one person wants emails (services/daily_summary.py), in hours of the business's clock."""

    __tablename__ = "alert_times"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    quiet_from: Mapped[int] = mapped_column(Integer)
    quiet_to: Mapped[int] = mapped_column(Integer)
    # None: owners get it, others don't.
    summary: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    summary_at: Mapped[int] = mapped_column(Integer)
    told_until: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # the last summary had everything up to here
    tried_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AlertEmail(Base):
    """One notice that went to one person by email, or is being tried. Not a foreign key to the notice: that can go
    away by itself, and this has to stay, so nothing is sent twice."""

    __tablename__ = "alert_emails"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(40))
    notification_id: Mapped[int] = mapped_column(Integer)
    noticed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    tries: Mapped[int] = mapped_column(Integer)
    next_try_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AccountClosing(Base):
    """The owner closed this business's account (#587, services/account_closing.py). One row at most, and none again
    once they keep it. Only on a server with a front desk, which reads ``delete_on`` before it deletes anything."""

    __tablename__ = "account_closing"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    asked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    delete_on: Mapped[date] = mapped_column(Date)


class BusinessProfile(Base):
    """Who this CARDLOT belongs to (#428): the names and contact details it prints. One row; none until saved."""

    __tablename__ = "business_profile"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    legal_name: Mapped[str] = mapped_column(String(120), default="", server_default="")
    display_name: Mapped[str] = mapped_column(String(120), default="", server_default="")
    address: Mapped[str] = mapped_column(String(255), default="", server_default="")
    phone: Mapped[str] = mapped_column(String(40), default="", server_default="")
    email: Mapped[str] = mapped_column(String(120), default="", server_default="")
    time_zone: Mapped[str] = mapped_column(String(20), default="", server_default="")  # a key of us_time.ZONES
    serial_prefix: Mapped[str] = mapped_column(String(5), default="", server_default="")  # "" means CL
    logo_name: Mapped[str] = mapped_column(String(80), default="", server_default="")  # the file, or "" for none
    first_month: Mapped[int] = mapped_column(Integer, default=1, server_default="1")  # of the business year, 1 to 12
    # Where the business is, as the post office's two letters; "" until picked. Sales tax reads it (sales_tax.py).
    state: Mapped[str] = mapped_column(String(2), default="", server_default="")
    # The account the business banks in (accounts.id). 0: the one our own books have always used.
    bank_account_id: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # What the business is and how it files its federal income taxes: two answers, because two one-owner LLCs can file
    # differently (#429, #514). Keys of business.LEGAL_STRUCTURES and business.TAX_TREATMENTS; "" until answered.
    legal_structure: Mapped[str] = mapped_column(String(20), default="", server_default="")
    tax_treatment: Mapped[str] = mapped_column(String(20), default="", server_default="")


class TaxChange(Base):
    """The business files its federal income taxes another way from ``from_day`` on (#514). BusinessProfile has the way
    from before the first change, so an earlier year keeps its own."""

    __tablename__ = "tax_changes"

    from_day: Mapped[date] = mapped_column(Date, primary_key=True)
    treatment: Mapped[str] = mapped_column(String(20))  # of business.TAX_TREATMENTS


class Owner(Base):
    """Someone who owns part of the business, now or once (#429). Not a login: an owner may never sign in, and a worker
    who signs in is no owner. ``key`` is what entries, drives and drafts are saved with, so it never changes."""

    __tablename__ = "owners"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    key: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(60))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    # Their own accounts, by code. "" until the chart has them (services/owner_accounts.py).
    capital_code: Mapped[str] = mapped_column(String(10), default="", server_default="")
    draws_code: Mapped[str] = mapped_column(String(10), default="", server_default="")
    # Typed by the owner, for their estimate (#430), in hundredths of a percent: 24% is 2400. None: no estimate.
    tax_rate: Mapped[int | None] = mapped_column(Integer, nullable=True)

    user: Mapped[User | None] = relationship()


class OwnerHours(Base):
    """Time an owner put in on one day (#430), for profit per hour. Only while the business has that turned on."""

    __tablename__ = "owner_hours"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("owners.id"), index=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    minutes: Mapped[int] = mapped_column(Integer)

    owner: Mapped[Owner] = relationship()


class OwnerShare(Base):
    """What an owner has from ``from_day`` on. The rows of one day are the whole business: whoever has no row there
    is no owner from that day. Nothing is overwritten, so a change in June leaves May alone."""

    __tablename__ = "owner_shares"
    __table_args__ = (UniqueConstraint("from_day", "owner_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("owners.id"))
    from_day: Mapped[date] = mapped_column(Date)
    share: Mapped[int] = mapped_column(Integer)  # of owners.WHOLE


class BusinessChoice(Base):
    """Something the business set its own way (#494), one row per choice (services/business_choices.py). No row means
    the way CARDLOT starts."""

    __tablename__ = "business_choices"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[list | dict] = mapped_column(JSON)


class ViewSettings(Base):
    """How one person set up a screen, such as the inventory database's filters and columns (#218, #221). The screen
    decides what is in ``settings`` (JSON); the server only keeps it."""

    __tablename__ = "view_settings"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    view: Mapped[str] = mapped_column(String(40), primary_key=True)
    settings: Mapped[dict] = mapped_column(JSON)


class BoardPerson(Base):
    """The color someone picked for their board on Home (#439). ``person_id`` is as ``Todo.owner``."""

    __tablename__ = "board_people"

    person_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    color: Mapped[str] = mapped_column(String(7))


class NotificationRead(Base):
    """Each person reads their own notifications. No row means unread."""

    __tablename__ = "notification_reads"

    notification_id: Mapped[int] = mapped_column(ForeignKey("notifications.id"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)


class FeedMatch(Base):
    """Links a feed line to an entry it confirms. One line can match several entries (B7 C: split a line)."""

    __tablename__ = "feed_matches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    feed_line_id: Mapped[int] = mapped_column(ForeignKey("feed_lines.id"), index=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id"), index=True)

    feed_line: Mapped[FeedLine] = relationship(back_populates="matches")


class MatchRule(Base):
    """B7 B: 'text USPS -> 5300'. Used as a suggestion next time, never applied without a click."""

    __tablename__ = "match_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pattern: Mapped[str] = mapped_column(String(120))
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    description: Mapped[str] = mapped_column(String(255), default="")
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    account: Mapped[Account] = relationship()


class PeriodLock(Base):
    """A closed month (B8 A). While a row exists, nothing dated in that month can be added or changed."""

    __tablename__ = "period_locks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    month: Mapped[str] = mapped_column(String(7), unique=True)
    locked_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    locked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Task(Base):
    """A to-do typed on the dashboard's Tasks card, like Xero's. Shared by everyone in the business; ticking it
    off keeps the row with ``done_at`` set."""

    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Todo(Base):
    """A partner's to-do on Home (#149), shared so every partner sees every list. ``owner`` is the partner's name as
    Home shows it. Not the bookkeeping Tasks card (``tasks``). Deleting sets ``deleted_at``, so History and the
    scoreboard stay right."""

    __tablename__ = "todos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner: Mapped[str] = mapped_column(String(40), index=True)
    text: Mapped[str] = mapped_column(String(500), default="")
    due: Mapped[date | None] = mapped_column(Date, nullable=True)
    from_name: Mapped[str] = mapped_column(String(40), default="")  # who it came from, for one from a sticky note
    from_note: Mapped[bool] = mapped_column(Boolean, default=False)
    # Which suggestion it was made from, so that one is never added twice (#517). None: a person wrote it.
    made_for: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    # The due date it was overdue on when the bell said so, so it says it once; a new due date can say it again.
    overdue_told_for: Mapped[date | None] = mapped_column(Date, nullable=True)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ShowJob(Base):
    """A job Sabo suggests for every card show (#517). The shop's own list, set up under Settings › My business."""

    __tablename__ = "show_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job: Mapped[str] = mapped_column(String(120))
    owner: Mapped[str] = mapped_column(String(40), default="")  # as Todo.owner; "" is picked for each show
    due_after: Mapped[int] = mapped_column(Integer, default=0)  # days after the show; before it is below zero
    # A part of the business (services/features.py): the job is left out while that is off. "" is suggested always.
    needs: Mapped[str] = mapped_column(String(20), default="", server_default="")
    # Removed jobs stay, so their number is never given to another one: to-dos remember their job by it.
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class NoteSubject(Base):
    """What a sticky note is about, such as "Shipping" (#515). The shop's own list, in ``position`` order."""

    __tablename__ = "note_subjects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(Integer, default=0)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class StickyNote(Base):
    """A sticky note on Home's board (#149), from one partner to another, by name. ``x``, ``y`` and ``rot`` are where
    it sits on the board. Throwing it away sets ``deleted_at``."""

    __tablename__ = "sticky_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    to_name: Mapped[str] = mapped_column(String(40), index=True)
    from_name: Mapped[str] = mapped_column(String(40), default="")
    text: Mapped[str] = mapped_column(String(500), default="")
    subject_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # a NoteSubject, or none
    x: Mapped[int] = mapped_column(Integer, default=30)
    y: Mapped[int] = mapped_column(Integer, default=24)
    rot: Mapped[int] = mapped_column(Integer, default=0)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class WaitingSale(Base):
    """A DM or in-person sale whose invoice went out, waiting for the buyer to pay (#272, part 4). It books nothing and
    the cards aren't sold: "Paid" books it as a direct sale, once (``paid_sale_id``). ``cards`` is
    [{"card_id", "price_cents"}]. ``version`` goes up with every save, so two partners can't overwrite each other."""

    __tablename__ = "waiting_sales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    buyer_name: Mapped[str] = mapped_column(String(120))
    buyer_state: Mapped[str] = mapped_column(String(2), default="")
    payment_method: Mapped[str] = mapped_column(String(20), default="paypal")
    shipping_cents: Mapped[int] = mapped_column(Integer, default=0)
    cards: Mapped[list[dict]] = mapped_column(JSON, default=list)
    # Low-value cards sold by count: [{"count", "price_cents", "description"}]. None on sales saved before this.
    from_pile: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paid_sale_id: Mapped[int | None] = mapped_column(ForeignKey("sales.id"), nullable=True)


class RequestState(enum.StrEnum):
    WAITING = "waiting"
    YES = "yes"
    NO = "no"
    USED = "used"  # the card was sold with the yes, so it doesn't count again
    REPLACED = "replaced"  # by a question with another price
    OVER = "over"  # the card was sold without it, by them or by someone else

    @classmethod
    def still_open(cls) -> tuple[RequestState, ...]:
        return cls.WAITING, cls.YES


class BelowLowestRequest(Base):
    """Someone asks to sell a card below its lowest price (#583, services/below_lowest.py). A yes is for this person,
    this card and this price or more, once, and only while the lowest price is still the one it was asked with."""

    __tablename__ = "below_lowest_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    price_cents: Mapped[int] = mapped_column(Integer)
    lowest_price_cents: Mapped[int] = mapped_column(Integer)
    state: Mapped[RequestState] = mapped_column(Enum(RequestState), default=RequestState.WAITING)
    asked_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    asked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    answered_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    card: Mapped[Card] = relationship()
    asked_by: Mapped[User] = relationship(foreign_keys=asked_by_id)


class WeekReelSetting(Base):
    """How "This week" on Home is set for the whole business (#202, part 4): which areas of History it shows (empty
    for all but System) and how many days back. One row."""

    __tablename__ = "week_reel_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    areas: Mapped[list[str]] = mapped_column(JSON, default=list)
    days: Mapped[int] = mapped_column(Integer, default=7)


class SportSeason(Base):
    """A sport's usual season, by month and day, for "sat too long" (#264). A person can change it. A season whose
    start comes after its end runs over New Year. Sports not here have no season."""

    __tablename__ = "sport_seasons"

    sport: Mapped[str] = mapped_column(String(40), primary_key=True)
    start_month: Mapped[int] = mapped_column(Integer)
    start_day: Mapped[int] = mapped_column(Integer)
    end_month: Mapped[int] = mapped_column(Integer)
    end_day: Mapped[int] = mapped_column(Integer)


class CalendarEvent(Base):
    """An event on the business calendar (#150), with its repeat rule; the days it happens on are worked out from it,
    the same way as ``calendar/events.ts``. ``weekdays`` is a list of 0 (Sunday) to 6, for weekly and every-2-weeks.
    ``stop`` is never, date (``stop_date``) or count (``stop_count`` times). Deleting the series sets ``deleted_at``."""

    __tablename__ = "calendar_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(10), default="meet")
    start_date: Mapped[date] = mapped_column(Date)
    start_time: Mapped[str] = mapped_column(String(5), default="")  # "14:30", "" when all day or not set
    end_time: Mapped[str] = mapped_column(String(5), default="")
    all_day: Mapped[bool] = mapped_column(Boolean, default=False)
    repeat: Mapped[str] = mapped_column(String(10), default="none")
    weekdays: Mapped[list[int]] = mapped_column(JSON, default=list)
    stop: Mapped[str] = mapped_column(String(5), default="never")
    stop_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    stop_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    location: Mapped[str] = mapped_column(String(120), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    reminders: Mapped[list[EventReminder]] = relationship(
        back_populates="event", cascade="all, delete-orphan", order_by="EventReminder.id"
    )


class EventReminder(Base):
    """A reminder for a calendar event (#150), ``minutes_before`` it starts. ``username`` empty means everyone."""

    __tablename__ = "event_reminders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("calendar_events.id"), index=True)
    username: Mapped[str] = mapped_column(String(80), default="")
    minutes_before: Mapped[int] = mapped_column(Integer)

    event: Mapped[CalendarEvent] = relationship(back_populates="reminders")


class ReminderSent(Base):
    """A reminder already put in the bell for one day of its event, so a restart or a repeat never says it twice."""

    __tablename__ = "calendar_reminders_sent"
    __table_args__ = (UniqueConstraint("reminder_id", "day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    reminder_id: Mapped[int] = mapped_column(ForeignKey("event_reminders.id"))
    day: Mapped[date] = mapped_column(Date)


class SatTooLongRung(Base):
    """What the "sat too long" watches already said in the bell (#264): each purchase once ("purchase", its date and
    lot), and the Monday summary of cheap cards once a week ("weekly", that Monday)."""

    __tablename__ = "sat_too_long_rung"
    __table_args__ = (UniqueConstraint("kind", "purchase_date", "lot"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))
    purchase_date: Mapped[date] = mapped_column(Date)
    lot: Mapped[str] = mapped_column(String(120), default="")
    rang_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RestoreNote(Base):
    """A restore done from the screen (#263). ``serial_floor``: the highest serial used before it, so new cards never
    take a number again that eBay may know. ``ebay_hold``: nothing goes to eBay until someone has caught up and lifts
    it. Lives in the restored database, written right after the swap."""

    __tablename__ = "restore_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    restored_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    backup_name: Mapped[str] = mapped_column(String(255))
    saved_first: Mapped[str] = mapped_column(String(500), default="")
    asked_by: Mapped[str] = mapped_column(String(80), default="")
    serial_floor: Mapped[str] = mapped_column(String(20), default="")
    ebay_hold: Mapped[bool] = mapped_column(Boolean, default=True)
    hold_lifted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    hold_lifted_by: Mapped[str] = mapped_column(String(80), default="")
    # Whether the cards were compared with the books from just before. Not on a new PC, which had none.
    compared: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")


class RestoredCard(Base):
    """A card that was sold, listed, added or otherwise changed after the backup that a restore put back (#263). The
    card in hand is as it was before the restore, not as the books say now, so someone settles each one."""

    __tablename__ = "restored_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    note_id: Mapped[int] = mapped_column(ForeignKey("restore_notes.id"))
    # None for a card added since: it isn't in these books, and its serial is never used again.
    card_id: Mapped[int | None] = mapped_column(ForeignKey("cards.id", ondelete="SET NULL"), nullable=True)
    serial: Mapped[str] = mapped_column(String(20))
    description: Mapped[str] = mapped_column(String(255), default="")
    was_status: Mapped[CardStatus] = mapped_column(Enum(CardStatus))
    what: Mapped[str] = mapped_column(String(255), default="")  # what happened to it, in words
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    settled_by: Mapped[str] = mapped_column(String(80), default="")


class SaboWatchSetting(Base):
    """How the business set one of Sabo's watches (issue 202): on or off, its number, and whether it rings the bell.
    No row means the watch's defaults (WATCHES in services/sabo_watches.py). Shared by all partners."""

    __tablename__ = "sabo_watch_settings"

    watch: Mapped[str] = mapped_column(String(60), primary_key=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bell: Mapped[bool] = mapped_column(Boolean, default=False)


class SaboFinding(Base):
    """Something one of Sabo's watches found: one row per watch while it applies, with how many things it covers.
    ``resolved_at`` is set when it no longer applies; a later find makes a new row. ``hidden_until`` is "Not now".
    ``rang_at`` is when it got its notice under the bell, which happens once."""

    __tablename__ = "sabo_findings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    watch: Mapped[str] = mapped_column(String(60), index=True)
    count: Mapped[int] = mapped_column(Integer)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    hidden_until: Mapped[date | None] = mapped_column(Date, nullable=True)
    rang_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SaboCheck(Base):
    """When Sabo last looked, so the box can say "Nothing needs you right now, checked at 10:05"."""

    __tablename__ = "sabo_checks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class EbayRequiredDetails(Base):
    """The item specifics eBay requires for sports card singles, as eBay last said (Taxonomy API, #227). Kept so the
    listing preview still names them when eBay can't be reached. One row per eBay site."""

    __tablename__ = "ebay_required_details"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    environment: Mapped[str] = mapped_column(String(20), unique=True)
    names: Mapped[list[str]] = mapped_column(JSON, default=list)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class EbayListing(Base):
    """A listing that isn't simply for sale at a fixed price (#477, services/ebay_terms.py). Its cards have the same
    ``ebay_item_id``. Nothing about bids or bidders is kept."""

    __tablename__ = "ebay_listings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ebay_item_id: Mapped[str] = mapped_column(String(30), unique=True)
    is_auction: Mapped[bool] = mapped_column(Boolean, default=False)
    takes_offers: Mapped[bool] = mapped_column(Boolean, default=False)
    # Of a group: how many went up, and how many of them CARDLOT knows eBay sold (services/ebay_quantities.py).
    quantity: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    sold_seen: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # With several different cards (services/ebay_several.py): "lot" or "choices", and then eBay's key of the choices.
    kind: Mapped[str] = mapped_column(String(10), default="", server_default="")
    group_key: Mapped[str] = mapped_column(String(50), default="", server_default="")
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # When CARDLOT saw how the auction ended, so it doesn't ask again.
    over_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class EbaySkippedListing(Base):
    """A live eBay listing that isn't one of our cards, so matching doesn't ask about it again (#474). Only its item
    number is kept, and only while it is live."""

    __tablename__ = "ebay_skipped_listings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ebay_item_id: Mapped[str] = mapped_column(String(30), unique=True)


class WorkerKind(enum.StrEnum):
    EMPLOYEE = "employee"
    CONTRACTOR = "contractor"


class Worker(Base):
    """Someone who works for the business and doesn't own it (#434, services/workers.py). Never a Social Security or
    tax ID number: only the day on which their W-9 came in."""

    __tablename__ = "workers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[WorkerKind] = mapped_column(Enum(WorkerKind))
    started_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    ended_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), unique=True, nullable=True)
    w9_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # What they were paid in one year before it was logged here, so that year's total is right.
    earlier_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    earlier_cents: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Their part of the sales they make (services/commission.py). 500 is 5%.
    commission_basis_points: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class WorkerPayment(Base):
    """A payment to a contractor. Its entry has the date and the amount, and a payment whose entry is gone or reversed
    doesn't count any more."""

    __tablename__ = "worker_payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    worker_id: Mapped[int] = mapped_column(ForeignKey("workers.id"), index=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), unique=True)
    what_for: Mapped[str] = mapped_column(String(80), default="")
    paid_with: Mapped[str] = mapped_column(String(40))  # accounts.PaymentMethod
    # Paid by card, PayPal or Venmo: that company reports it on a 1099-K, so we don't on a 1099-NEC.
    reported_by_others: Mapped[bool] = mapped_column(Boolean, default=False)

    worker: Mapped[Worker] = relationship()
    entry: Mapped[JournalEntry] = relationship()


class WorkerDebt(Base):
    """An entry that changes what a worker is owed for their own money (services/worker_debts.py): something they paid
    or drove, or a pay-back. The entry has the amount."""

    __tablename__ = "worker_debts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    worker_id: Mapped[int] = mapped_column(ForeignKey("workers.id"), index=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), unique=True)

    worker: Mapped[Worker] = relationship()
    entry: Mapped[JournalEntry] = relationship()


class PayRun(Base):
    """What a payroll company worked out for one payday (#434, services/pay_runs.py). ``entry_id`` books what the
    workers got, and the taxes too when one withdrawal paid for both. It counts while that entry stands."""

    __tablename__ = "pay_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    gross_cents: Mapped[int] = mapped_column(Integer)
    # Taxes, and anything else the workers don't get themselves.
    held_back_cents: Mapped[int] = mapped_column(Integer)
    # What the business pays on top of the gross pay.
    employer_tax_cents: Mapped[int] = mapped_column(Integer)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), unique=True)
    taxes_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("journal_entries.id", ondelete="SET NULL"), unique=True, nullable=True
    )

    entry: Mapped[JournalEntry] = relationship(foreign_keys=[entry_id])
    taxes_entry: Mapped[JournalEntry | None] = relationship(foreign_keys=[taxes_entry_id])

    @property
    def net_cents(self) -> int:
        return self.gross_cents - self.held_back_cents

    @property
    def taxes_cents(self) -> int:
        """What goes to the tax offices, and to whoever else gets a part of the pay."""
        return self.held_back_cents + self.employer_tax_cents


class MileageLeg(Base):
    """One one-way drive in the Mileage log (issue 76), shared by all partners. Once its month is posted for the
    driver (POST /api/bookkeeping/events/mileage with its id), ``entry_id`` is set, and it can't be posted twice or
    deleted. ``show_key`` optionally ties it to the card show it was for (#237), such as "calendar:12"."""

    __tablename__ = "mileage_legs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    trip_date: Mapped[date] = mapped_column(Date, index=True)
    driver: Mapped[str] = mapped_column(String(20))
    category: Mapped[str] = mapped_column(String(60), default="")
    event: Mapped[str] = mapped_column(String(120), default="")
    from_place: Mapped[str] = mapped_column(String(160))
    to_place: Mapped[str] = mapped_column(String(160))
    miles_tenths: Mapped[int] = mapped_column(Integer)  # 32.4 miles is 324, so sums never pick up float error
    miles_source: Mapped[str] = mapped_column(String(120), default="")
    parking_cents: Mapped[int] = mapped_column(Integer, default=0)
    tolls_cents: Mapped[int] = mapped_column(Integer, default=0)
    purpose: Mapped[str] = mapped_column(String(255), default="")
    show_key: Mapped[str] = mapped_column(String(60), default="", server_default="")
    # Emptied when a draft month's entry is deleted, so deleting it is never blocked and a later entry that reuses its
    # id can't look like this leg's. A leg whose entry is reversed counts as not posted (services/mileage_legs.py).
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Achievement(Base):
    """A goal a partner can reach (#202, part 5), such as 20 bank lines reconciled in a day. ``step`` is an audit
    action where one row is one thing (``STEPS`` in services/achievements.py); ``per`` is day, week or month."""

    __tablename__ = "achievements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    step: Mapped[str] = mapped_column(String(80))
    target: Mapped[int] = mapped_column(Integer)
    per: Mapped[str] = mapped_column(String(5))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AchievementReached(Base):
    """A partner reached an achievement in one period ("2026-12-22", "2026-W52", "2026-12"): said once."""

    __tablename__ = "achievements_reached"
    __table_args__ = (UniqueConstraint("achievement_id", "user_id", "period"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    achievement_id: Mapped[int] = mapped_column(ForeignKey("achievements.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    period: Mapped[str] = mapped_column(String(10))
    reached_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
