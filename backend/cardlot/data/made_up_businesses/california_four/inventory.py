"""Builds the four friends' workbook: cards on hand on one tab, sold ones moved to another with other columns."""

from datetime import date
from pathlib import Path

from openpyxl import Workbook

# our number, player, year, set, card number, grade, who bought it, cost, date in, where it is
BINDERS = [
    ("FB-001", "Aaron Judge", 2017, "Topps", "287", "PSA 10", "Arlo", 40.00, date(2026, 1, 9), "Binder 1"),
    ("FB-002", "Stephen Curry", 2009, "Topps", "321", "BGS 8.5", "Bexley", 600.00, date(2026, 1, 20), "Safe"),
    ("FB-003", "Ja Morant", 2019, "Prizm", "249", "", "Cato", 55.00, date(2026, 2, 3), "Binder 1"),
    ("FB-004", "Anthony Edwards", 2020, "Prizm", "258", "", "Arlo", 90.00, date(2026, 2, 3), "Binder 1"),
    ("FB-005", "Elly De La Cruz", 2023, "Topps", "US175", "", "Cato", 8.00, date(2026, 3, 1), "Binder 2"),
    ("FB-006", "Jayson Tatum", 2017, "Donruss", "198", "", "Bexley", 35.00, date(2026, 3, 1), "Binder 2"),
    ("FB-007", "Bobby Witt Jr.", 2022, "Bowman", "BCP-1", "", "Arlo", 22.50, date(2026, 3, 18), "Binder 2"),
    ("FB-008", "C.J. Stroud", 2023, "Prizm", "339", "PSA 9", "Cato", 70.00, date(2026, 4, 4), "Binder 3"),
    ("FB-009", "Caitlin Clark", 2024, "Prizm", "22", "", "Bexley", 48.00, date(2026, 4, 4), "Binder 3"),
    ("FB-010", "Mookie Betts", 2014, "Bowman", "BP-109", "", "Arlo", 27.00, date(2026, 5, 2), "Binder 3"),
    ("FB-011", "Corbin Carroll", 2023, "Topps Chrome", "41", "", "Arlo", 6.00, date(2026, 5, 2), "Binder 3"),
    ("FB-012", "Shai Gilgeous-Alexander", 2018, "Prizm", "184", "", "Cato", 120.00, date(2026, 5, 30), "Show case"),
]
# our number, player, sold on, sold for, cost
GONE = [
    ("FB-013", "Gunnar Henderson", date(2026, 4, 11), 30.00, 15.00),
    ("FB-014", "Tyrese Maxey", date(2026, 5, 6), 22.00, 9.00),
]


def build(folder: Path) -> Path:
    book = Workbook()
    binders = book.active
    binders.title = "Binders"
    binders.append(["Our #", "Player", "Year", "Set", "Card No", "Grade", "Who bought it", "Cost", "Date in", "Where"])
    for row in BINDERS:
        binders.append(list(row))
    gone = book.create_sheet("Gone (sold)")
    gone.append(["Our #", "Player", "Sold on", "Sold for", "What we paid"])
    for row in GONE:
        gone.append(list(row))
    path = folder / "Four Binders inventory.xlsx"
    book.save(path)
    return path
