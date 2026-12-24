"""#428: our names don't go back into code or screen text. Comments, docstrings and tests may use them."""

from __future__ import annotations

import io
import re
import tokenize
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

OUR_NAMES = re.compile(
    r"""\b(?:JLJCARDLOT|CARDLOT LLC|Jesse|Lucas|Jaren|Gangler|Shook|Sposato|Michigan)\b|(["'])MI\1""", re.I
)

SCREENS = "frontend/src/features"
EACH = {"jesse": 1, "lucas": 1, "jaren": 1}

# What is left, and how often each name is in the file. It only shrinks: take a name out of the code and you must take
# it off here too. Don't add to it.
ALLOWED: dict[str, dict[str, int]] = {
    # Our own books: account names, and the fill that keeps our name on them after the update. No account is renamed.
    "backend/cardlot/data/chart_of_accounts.csv": {
        "jljcardlot": 1,
        "jesse": 3,
        "gangler": 3,
        "lucas": 1,
        "shook": 1,
        "jaren": 1,
        "sposato": 1,
    },
    # Also who did each show job in our books: moved here from showDayLogic.ts (#517).
    "backend/cardlot/db.py": {"jljcardlot": 1, "cardlot llc": 1, "jesse": 2, "lucas": 2, "jaren": 1},
    # The business bank account is still found by its name (#428, waits for #485 and #486).
    "backend/cardlot/services/accounts.py": {"jljcardlot": 1, "jesse": 4, "lucas": 4, "jaren": 4},  # also the partners
    f"{SCREENS}/inventory/showCash/showCashApi.ts": {"jljcardlot": 1},
    # Michigan and its sales tax (the state, #428, and sales tax, #431).
    "backend/cardlot/models.py": {"mi": 1},
    "backend/cardlot/routes/events.py": {"michigan": 1},
    "backend/cardlot/routes/waiting_sales.py": {"mi": 1},
    "backend/cardlot/services/card_shows.py": {"michigan": 1},
    "backend/cardlot/services/chart.py": {"michigan": 1},
    "backend/cardlot/services/periods.py": {"michigan": 9, **EACH},  # also the profit split between the partners
    "backend/cardlot/services/purchases.py": {"michigan": 1},
    "backend/cardlot/services/sales.py": {"michigan": 4, "mi": 1},
    "backend/cardlot/services/waiting_sales.py": {"mi": 1},
    "backend/cardlot/services/year_end.py": {"michigan": 3},
    f"{SCREENS}/bookkeeping/navigation.ts": {"michigan": 1},
    f"{SCREENS}/bookkeeping/screens/SalesTaxScreen.tsx": {"michigan": 2},
    f"{SCREENS}/inventory/lowValue/PullCardModal.tsx": {"mi": 2, "michigan": 1},
    f"{SCREENS}/inventory/returns/RefundForm.tsx": {"michigan": 1},
    f"{SCREENS}/inventory/sale/NewSaleModal.tsx": {"mi": 2, "michigan": 1},
    f"{SCREENS}/inventory/sale/saleLogic.ts": {"mi": 1, "michigan": 1},
    # The three partners as fixed choices: saved values, their accounts, colors and default picks. Going away needs
    # business type and owners (#429) and workers (#434).
    "frontend/src/app/LoginView.tsx": {"jesse": 1},  # the example in the Username box
    "frontend/src/lib/partnerColors.ts": EACH,
    f"{SCREENS}/home/WeekReel.tsx": EACH,
    f"{SCREENS}/home/initialState.js": EACH,
    f"{SCREENS}/home/todosApi.ts": EACH,
    f"{SCREENS}/inventory/bulkAddLogic.ts": {"lucas": 1},
    f"{SCREENS}/inventory/grading/GradingModal.tsx": {**EACH, "lucas": 2},
    f"{SCREENS}/inventory/lowValue/AddCardsForm.tsx": {"jesse": 1},
    f"{SCREENS}/inventory/purchase/NewPurchaseModal.tsx": {**EACH, "lucas": 2},
    f"{SCREENS}/inventory/purchase/purchaseLogic.ts": {
        "jesse": 5,
        "lucas": 5,
        "jaren": 5,
        "gangler": 1,
        "shook": 1,
        "sposato": 1,
    },
    f"{SCREENS}/inventory/showMode/buyLogic.ts": {"lucas": 1},
    f"{SCREENS}/operations/expense/ExpenseModal.tsx": {**EACH, "lucas": 2},
    f"{SCREENS}/operations/history/BusinessHistory.tsx": EACH,
    f"{SCREENS}/operations/mileage/LogTheDrive.tsx": {"lucas": 1},
    f"{SCREENS}/operations/mileage/MileageLog.tsx": {"lucas": 1},
    f"{SCREENS}/operations/mileage/mileageLogic.ts": {**EACH, "lucas": 2},  # also the saved meeting place
    f"{SCREENS}/operations/partnerMoney/PartnerMoneyModal.tsx": {"lucas": 1},
    f"{SCREENS}/operations/partnerMoney/TogetherForm.tsx": EACH,
    f"{SCREENS}/operations/partnerMoney/partnerMoneyLogic.ts": {"jesse": 3, "lucas": 3, "jaren": 3},
}


def python_code(text: str) -> str:
    """The code and its strings, without comments and docstrings."""
    kept = []
    line_start = True
    for token in tokenize.generate_tokens(io.StringIO(text).readline):
        if token.type in (tokenize.COMMENT, tokenize.NL, tokenize.INDENT, tokenize.DEDENT):
            continue
        if not (line_start and token.type == tokenize.STRING):
            kept.append(token.string)
        line_start = token.type == tokenize.NEWLINE
    return "\n".join(kept)


def screen_code(text: str) -> str:
    """TypeScript without its comments. A "//" inside an address is not one."""
    return re.sub(r"/\*.*?\*/|(?<![:\\])//[^\n]*", "", text, flags=re.DOTALL)


def shipped_files():
    yield from (REPO / "backend" / "cardlot").rglob("*.py")
    yield REPO / "backend" / "cardlot" / "data" / "chart_of_accounts.csv"
    for path in (REPO / "frontend" / "src").rglob("*"):
        is_test = ".test." in path.name or "test" in path.relative_to(REPO).parts
        if path.suffix in (".ts", ".tsx", ".js", ".jsx") and not is_test:
            yield path


def names_in(path: Path) -> Counter[str]:
    text = path.read_text(encoding="utf-8")
    if path.suffix == ".py":
        text = python_code(text)
    elif path.suffix != ".csv":
        text = screen_code(text)
    return Counter(found.group().strip("\"'").lower() for found in OUR_NAMES.finditer(text))


def test_our_names_are_not_written_into_the_code():
    found = {path.relative_to(REPO).as_posix(): dict(names_in(path)) for path in shipped_files()}
    found = {name: counts for name, counts in found.items() if counts}
    assert found == ALLOWED
