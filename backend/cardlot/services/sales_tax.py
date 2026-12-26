"""Sales tax for any state (#431): where the business collects it, and the one place that works it out.

The business types everything in itself, and CARDLOT keeps no table of rates. The answers are one row of
``business_choices``. No row, or an empty list, means that it collects no sales tax anywhere.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import BusinessChoice, CardShow, Channel, JournalLine, Sale, User
from ..permissions import Permission, require
from . import business, business_choices

SALES_TAX_CHOICE = "sales_tax"
FILING_PERIODS = ("month", "quarter", "year")
ASK_SOMEONE = "Check with your state or accountant, then answer it in Settings, under My business."
HIGHEST_PERCENT = Decimal(25)  # above it, someone typed 725 for 7.25
MOST_DECIMALS = 4
PLACE_LENGTH = CardShow.tax_place.type.length
OWN_SALE_CHANNELS = (Channel.DIRECT, Channel.IN_PERSON)


@dataclass(frozen=True)
class Rate:
    percent: str  # "7.25". "0" from the day the business stops collecting
    from_date: str = ""  # "2027-07-01". Empty: always
    place: str = ""  # a card show or town with a rate of its own. Empty: the state's usual rate


@dataclass(frozen=True)
class StateTax:
    """One state where the business collects. A switch is None until the business has answered it."""

    state: str
    files: str  # one of FILING_PERIODS
    rates: list[Rate]
    shipping_taxed: bool | None = None
    shows_include_tax: bool | None = None  # False: the tax comes on top of the price at a show
    trade_in_off: bool | None = None  # True: only the cash they add in a trade is taxed


@dataclass(frozen=True)
class TaxRule:
    """What one state asks on one day. Without a rate nothing is taxed, and no switch has to be answered."""

    state: str
    percent: Decimal = Decimal(0)
    shipping_taxed: bool | None = None
    shows_include_tax: bool | None = None
    trade_in_off: bool | None = None

    def on_top(self, taxable_cents: int) -> int:
        return _whole_cents(taxable_cents * self.percent / 100)

    def inside(self, total_cents: int) -> tuple[int, int]:
        """The price and the tax inside an amount. At 6%, $10.00 is $9.43 and $0.57."""
        price = _whole_cents(total_cents / (1 + self.percent / 100))
        return price, total_cents - price

    def direct_sale(self, price_cents: int, shipping_cents: int) -> int:
        """The tax on top of a sale we ship or hand over ourselves."""
        return self.on_top(price_cents + (shipping_cents if self.taxes_shipping(shipping_cents) else 0))

    def taxes_shipping(self, shipping_cents: int) -> bool:
        return bool(self.percent and shipping_cents and self._answer(self.shipping_taxed, "if shipping is taxed"))

    def show_sale(self, typed_cents: int) -> tuple[int, int]:
        """The price without tax and the tax, of an amount typed at a show."""
        if not self.percent:
            return typed_cents, 0
        inside = self._answer(self.shows_include_tax, "if the price at a show has the tax inside or on top")
        return self.inside(typed_cents) if inside else (typed_cents, self.on_top(typed_cents))

    def trade(self, credit_cents: int, cash_received_cents: int) -> tuple[int, int, int]:
        """The price of our cards without tax, the tax, and the amount that is taxed. The tax is inside what our
        cards counted for: they pay nothing on top of that. Where a trade-in is taken off, only their cash is taxed."""
        if not self.percent:
            return credit_cents, 0, 0
        if self._answer(self.trade_in_off, "if a trade-in is taken off what is taxed"):
            taxable, tax = self.inside(cash_received_cents)
        else:
            taxable, tax = self.inside(credit_cents)
        return credit_cents - tax, tax, taxable

    def _answer(self, switch: bool | None, question: str) -> bool:
        if switch is None:
            raise BookkeepingError(f"CARDLOT doesn't know yet {question} in {self.state}. {ASK_SOMEONE}")
        return switch


def _whole_cents(cents: Decimal) -> int:
    return int(cents.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def states(session: Session) -> list[StateTax]:
    """Every state where the business collects, or ever did."""
    row = session.get(BusinessChoice, SALES_TAX_CHOICE)
    return [_read(each) for each in row.value] if row else []


def _read(saved: dict) -> StateTax:
    return StateTax(**{**saved, "rates": [Rate(**rate) for rate in saved["rates"]]})


def home_state(session: Session) -> str:
    """Where a sale happens unless something else is said. "" while the business has no state."""
    listed = states(session)
    return business.profile(session).state or (listed[0].state if listed else "")


def rule(session: Session, state: str, day: date, place: str = "") -> TaxRule:
    """What is taxed in ``state`` on ``day``. ``place`` is a show or town with a rate of its own."""
    state = state.upper()
    tax = next((each for each in states(session) if each.state == state), None)
    if tax is None:
        return TaxRule(state)
    percent = _percent_on(tax, day, place)
    return TaxRule(state, percent, tax.shipping_taxed, tax.shows_include_tax, tax.trade_in_off)


def home_rule(session: Session, day: date) -> TaxRule:
    return rule(session, home_state(session), day)


def show_rule(session: Session, show: CardShow) -> TaxRule:
    """At a card show the tax is that of where the show is."""
    return rule(session, show.tax_state or home_state(session), show.show_date, show.tax_place)


def has_place(session: Session, state: str, place: str) -> bool:
    """If a show can be put there: any state, and one of the places typed for it."""
    if state and state not in business.STATES:
        return False
    of_state = state or home_state(session)
    typed = {rate.place for tax in states(session) if tax.state == of_state for rate in tax.rates}
    return not place or place in typed


def _percent_on(tax: StateTax, day: date, place: str) -> Decimal:
    """The newest rate that has started by ``day``. A place without one yet has the state's usual rate."""
    started = [rate for rate in tax.rates if rate.from_date <= day.isoformat()]
    of_place = [rate for rate in started if rate.place == place] or [rate for rate in started if not rate.place]
    return Decimal(max(of_place, key=lambda rate: rate.from_date).percent) if of_place else Decimal(0)


def is_taxed(session: Session, sale: Sale) -> bool:
    """If a sale of our own belongs in the taxable amount of its buyer's state. One too small for a cent of tax does."""
    if sale.tax_cents:
        return True
    tax = next((each for each in states(session) if each.state == sale.buyer_state), None)
    return tax is not None and any(_percent_on(tax, sale.sale_date, rate.place) for rate in tax.rates)


def save(session: Session, user: User | None, listed: list[StateTax]) -> list[StateTax]:
    """``listed`` replaces every state. What is booked already keeps its tax."""
    require(user, "change where sales tax is collected", Permission.BUSINESS)
    cleaned = [_checked(each) for each in listed]
    names = [each.state for each in cleaned]
    if len(set(names)) != len(names):
        raise BookkeepingError("A state is in the list twice.")
    _refuse_losing_what_is_used(session, cleaned)
    said = ", ".join(f"{each.state} {_newest(each)}%" for each in cleaned) or "none"
    if cleaned != states(session):
        business_choices.save(
            session, user, SALES_TAX_CHOICE, [asdict(each) for each in cleaned], f"sales tax we collect: {said}"
        )
    return cleaned


def _newest(tax: StateTax) -> str:
    return max((rate for rate in tax.rates if not rate.place), key=lambda rate: rate.from_date).percent


def _checked(tax: StateTax) -> StateTax:
    state = tax.state.strip().upper()
    if state not in business.STATES:
        raise BookkeepingError("Pick a state from the list.")
    if tax.files not in FILING_PERIODS:
        raise BookkeepingError(f"Say how often you file in {state}: every month, quarter or year.")
    rates = [_checked_rate(state, rate) for rate in tax.rates]
    if not any(not rate.place for rate in rates):
        raise BookkeepingError(f"Type the usual rate for {state}. A show or town can have its own next to it.")
    if len({(rate.place.lower(), rate.from_date) for rate in rates}) != len(rates):
        raise BookkeepingError(f"{state} has two rates that start on the same day. Take one out.")
    rates.sort(key=lambda rate: (rate.place, rate.from_date))
    return StateTax(state, tax.files, rates, tax.shipping_taxed, tax.shows_include_tax, tax.trade_in_off)


def _checked_rate(state: str, rate: Rate) -> Rate:
    try:
        percent = Decimal(rate.percent.strip().removesuffix("%").strip())
    except InvalidOperation as error:
        raise BookkeepingError(f"Type the rate for {state} as a number, like 7.25.") from error
    if not percent.is_finite() or not 0 <= percent <= HIGHEST_PERCENT:
        raise BookkeepingError(f"The rate for {state} has to be between 0 and {HIGHEST_PERCENT} percent.")
    if percent != round(percent, MOST_DECIMALS):
        raise BookkeepingError(f"The rate for {state} can have {MOST_DECIMALS} numbers after the point.")
    try:
        from_date = date.fromisoformat(rate.from_date).isoformat() if rate.from_date else ""
    except ValueError as error:
        raise BookkeepingError(f"Pick the day the rate for {state} starts.") from error
    place = " ".join(rate.place.split())
    if len(place) > PLACE_LENGTH:
        raise BookkeepingError(f"The name of a place can have {PLACE_LENGTH} letters.")
    return Rate(f"{percent.normalize():f}", from_date, place)


def _refuse_losing_what_is_used(session: Session, cleaned: list[StateTax]) -> None:
    kept = {each.state: {rate.place for rate in each.rates} for each in cleaned}
    for before in states(session):
        if before.state not in kept and _has_booked_tax(session, before.state):
            raise BookkeepingError(
                f"Sales tax for {before.state} is in the books, so it has to stay on the list. If you stopped "
                "collecting there, add a rate of 0 from that day."
            )
    waiting = select(CardShow).where(CardShow.closed_at.is_(None), CardShow.tax_place != "")
    for show in session.scalars(waiting):
        if show.tax_place not in kept.get(show.tax_state or home_state(session), set()):
            raise BookkeepingError(f"'{show.name}' uses the rate of {show.tax_place}. Change that show first.")


def _has_booked_tax(session: Session, state: str) -> bool:
    lines = select(JournalLine.id).where(JournalLine.tax_state == state)
    sales = select(Sale.id).where(Sale.buyer_state == state, Sale.tax_cents != 0, Sale.channel.in_(OWN_SALE_CHANNELS))
    return session.scalar(lines.limit(1)) is not None or session.scalar(sales.limit(1)) is not None


def lines_of(session: Session, state: str) -> ColumnElement[bool]:
    """Which lines on the sales tax account belong to ``state``. One that names none, such as a starting balance or a
    manual journal, belongs to the home state."""
    of_state = JournalLine.tax_state == state
    return or_(of_state, JournalLine.tax_state.is_(None)) if state == home_state(session) else of_state
