"""One cell as money, a date, a count or text. Nothing here guesses: what can't be read raises ValueError."""

from __future__ import annotations

import math
import re
from collections.abc import Iterable
from datetime import date, datetime, timedelta

from ...money import Cents, MoneyError, to_cents

NOT_THERE = {"", "-", "--", "—", "–", "n/a", "na", "none", "null", "nil", "#n/a"}
CURRENCY = re.compile(r"US\s?\$|USD|\$", re.IGNORECASE)
# At most nine digits: longer is an eBay item number, not a price.
PLAIN_AMOUNT = re.compile(r"-?(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})?(?:\.\d+)?")
DECIMAL_COMMA = re.compile(r"-?\d{1,3}(?:\.?\d{3})*,\d{1,2}")
COUNT = re.compile(r"x?\s*(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.0+)?\s*(?:x|pcs?|cards?)?", re.IGNORECASE)

TIME = r"(?:[T,\s]+\d{1,2}:\d{2}.*)?$"
YEAR_FIRST = re.compile(rf"(\d{{4}})[-/.](\d{{1,2}})[-/.](\d{{1,2}}){TIME}")
WEEKDAY = r"(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?"
YEAR_LAST = re.compile(rf"{WEEKDAY}(\d{{1,2}})[-/.](\d{{1,2}})[-/.](\d{{4}}|\d{{2}}){TIME}", re.I)
MONTH_NAMES = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
MONTH = rf"({'|'.join(MONTH_NAMES)})[a-z]*\.?"
NAMED_MONTH_FIRST = re.compile(
    rf"{WEEKDAY}{MONTH}[\s-]*(\d{{1,2}})(?:st|nd|rd|th)?[,\s-]+(\d{{4}}|\d{{2}}){TIME}", re.I
)
NAMED_MONTH_SECOND = re.compile(
    rf"{WEEKDAY}(\d{{1,2}})(?:st|nd|rd|th)?[\s-]*{MONTH}[,\s-]*(\d{{4}}|\d{{2}}){TIME}", re.I
)
# Excel counts days from here. A CSV saved from it sometimes has the count instead of the date.
EXCEL_DAY_ZERO = date(1899, 12, 30)
EXCEL_DAYS = range(25_000, 65_000)  # 1968 to 2077


def text_of(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, datetime):
        return value.date().isoformat()
    return " ".join(str(value).replace("\ufeff", "").split())


def is_blank(value: object) -> bool:
    return value is None or (isinstance(value, str) and value.strip().casefold() in NOT_THERE)


def read_money(value: object) -> Cents | None:
    """None when the cell is empty. Reads $1,234.50, (12.00), 12.50- and 1.234,50."""
    if is_blank(value):
        return None
    if isinstance(value, int | float) and not isinstance(value, bool):
        if not math.isfinite(value) or abs(value) >= 1e9:
            raise MoneyError("not money")
        return to_cents(value)
    text = CURRENCY.sub("", str(value)).replace(" ", "").replace("\u00a0", "")
    in_brackets = text.startswith("(") and text.endswith(")")
    if in_brackets:
        text = "-" + text[1:-1]
    elif text.endswith("-"):
        text = "-" + text[:-1]
    if DECIMAL_COMMA.fullmatch(text):
        text = text.replace(".", "").replace(",", ".")
    if not PLAIN_AMOUNT.fullmatch(text) or not any(char.isdigit() for char in text):
        raise MoneyError("not money")
    return to_cents(text)


def read_count(value: object) -> int | None:
    if is_blank(value):
        return None
    found = COUNT.fullmatch(text_of(value))
    if not found:
        raise ValueError("not a count")
    return int(found.group(1).replace(",", ""))


def read_date(value: object, day_first: bool) -> date | None:
    """``day_first`` settles 3/4/2026. A date that can only be read one way (25/4/2026) is read that way."""
    if is_blank(value):
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = text_of(value)
    if text.isdigit() and int(text) in EXCEL_DAYS:
        return EXCEL_DAY_ZERO + timedelta(days=int(text))
    if found := YEAR_FIRST.match(text):
        year, month, day = map(int, found.groups())
    elif found := YEAR_LAST.match(text):
        first, second, year = map(int, found.groups())
        day, month = (first, second) if (day_first and second <= 12) or first > 12 else (second, first)
    elif found := NAMED_MONTH_FIRST.match(text):
        month, day, year = _month(found.group(1)), int(found.group(2)), int(found.group(3))
    elif found := NAMED_MONTH_SECOND.match(text):
        day, month, year = int(found.group(1)), _month(found.group(2)), int(found.group(3))
    else:
        raise ValueError("not a date")
    return date(year + 2000 if year < 100 else year, month, day)


def _month(name: str) -> int:
    return MONTH_NAMES.index(name.casefold()) + 1


def day_order(values: Iterable[object]) -> set[str]:
    """What a column's dates show about which number is the day: "day", "month", both when they disagree, or "unclear"
    when 3/4/2026 is all there is. Empty when no date needs it."""
    shown = set()
    for value in values:
        found = YEAR_LAST.match(value.strip()) if isinstance(value, str) else None
        if found:
            first, second = int(found.group(1)), int(found.group(2))
            shown.add("day" if first > 12 else "month" if second > 12 else "same" if first == second else "unclear")
    shown.discard("same")
    return shown - {"unclear"} or shown
