"""Money helpers. All amounts in the app are integer cents: never floats.

Rules from flowchart page B10 (section B):
* every split is rounded to the cent;
* any leftover cent goes to the item with the highest weight (price), so totals always match.
"""

from __future__ import annotations

from collections.abc import Sequence
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

Cents = int


class MoneyError(ValueError):
    """A value could not be read as money."""


def to_cents(value: object) -> Cents:
    """Convert '1,332.70', '-$166.05', '41.03 USD', 12.5, Decimal or None/'--'/'' to cents.

    Empty markers ('', '--', None) are 0. Anything else unreadable raises MoneyError.
    """
    if value is None:
        return 0
    if isinstance(value, bool):
        raise MoneyError(f"{value!r} is not an amount")
    if isinstance(value, int):
        return value * 100
    if isinstance(value, float):
        value = repr(value)
    text = str(value).strip()
    if text in ("", "--", "-"):
        return 0
    negative = False
    if text.startswith("(") and text.endswith(")"):
        negative, text = True, text[1:-1]
    text = text.replace("USD", "").replace("$", "").replace(",", "").strip()
    if text.startswith("-"):
        negative, text = (not negative), text[1:].strip()
    try:
        amount = Decimal(text)
    except InvalidOperation as exc:
        raise MoneyError(f"{value!r} is not an amount") from exc
    cents = int((amount * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return -cents if negative else cents


def fmt(cents: Cents | None, *, blank_zero: bool = False) -> str:
    """Format cents as 1,234.56 (negative as -1,234.56)."""
    if cents is None:
        return ""
    if blank_zero and cents == 0:
        return ""
    sign = "-" if cents < 0 else ""
    whole, part = divmod(abs(cents), 100)
    return f"{sign}{whole:,}.{part:02d}"


def dollars(cents: Cents) -> str:
    """Format cents for a sentence: $1,234.56, or -$35.05."""
    amount = fmt(abs(cents))
    return f"-${amount}" if cents < 0 else f"${amount}"


def split_proportional(total: Cents, weights: Sequence[int]) -> list[Cents]:
    """Split ``total`` across items in proportion to ``weights``.

    Each share is rounded down to the cent; leftover cents go to the item with the
    highest weight (first one on a tie), as page B10 requires. Works for negative totals.
    With all-zero weights the split is even.
    """
    if not weights:
        return []
    n = len(weights)
    if all(w == 0 for w in weights):
        weights = [1] * n
    wsum = sum(weights)
    sign = -1 if total < 0 else 1
    absolute = abs(total)
    shares = [absolute * w // wsum for w in weights]
    leftover = absolute - sum(shares)
    top = max(range(n), key=lambda i: (weights[i], -i))
    shares[top] += leftover
    return [sign * s for s in shares]


def split_even(total: Cents, count: int) -> list[Cents]:
    """Even split (grading shipping, B1 E); leftover cents go to the first item."""
    return split_proportional(total, [1] * count)
