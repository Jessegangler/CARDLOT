"""Four people's inventory files, each laid out in its own way (#433). The six businesses of #442 are the other ones.

Every file is made up. The cards, the cost and what is sold were added up by hand from the rows below, and never taken
from what the reader said. ``changes`` are the columns a person has to set first: none, for all four.
"""

from dataclasses import dataclass, field
from datetime import date

import pytest
from test_any_sheet import figures, workbook

from cardlot.imports.any_sheet.preview import read_file
from cardlot.models import CardStatus

# Buys in lots: a row is a kind of card, and the price is on the first row of its lot.
LOTS = workbook(
    Stock=[
        ["TEST Garage Cards"],
        ["Updated 12/1/2026"],
        [],
        ["What we bought", "Lot #", "# of cards", "Paid for the lot", "Got it on", "Kept in"],
        ["2023 Topps Series 2 base", "A1", 400, 60, date(2026, 1, 9), "Bin 3"],
        ["2022 Panini Prizm silvers", "A2", 12, 90, date(2026, 2, 14), "Safe"],
        ["2022 Panini Prizm rookies", "A2", 8, None, date(2026, 2, 14), "Safe"],
        ["2019 Topps Heritage Juan Soto #100", "A3", 1, 35, date(2026, 3, 1), "Safe"],
        [],
        ["2021 Bowman Chrome prospects", "A4", 150, 187.5, date(2026, 3, 7), "Bin 4"],
        ["Totals", None, 571, 372.5],
    ]
)

# Everything about the card in one column, and money and dates as they came to mind.
ONE_COLUMN = b"""\
My cards,$ paid,When,Sold?
2020 Prizm Justin Herbert RC PSA 10,"US$ 1,250.00",3/5/26,
2018 Topps Update Juan Soto #US300 RC,$ 35,"Mar 5, 2026",yes
"2003 Topps Chrome LeBron James #111, BGS 9.5",2100,2026-03-07,
1989 Upper Deck Ken Griffey Jr #1,.99,12 April 2026,yes
2021 Bowman Chrome Jasson Dominguez,N/A,,no
2017 Donruss Optic Patrick Mahomes 177,12.5,Tue 4/14/2026,
"""

# What is here on one sheet, in their words, what was sold on the next, and a sheet that is not about cards.
TWO_SHEETS = workbook(
    My_collection=[
        ["Player", "Year & Set", "#", "Slab", "I paid", "Status"],
        ["Shohei Ohtani", "2018 Topps Update", "US1", "PSA 10", 310, "up on eBay"],
        ["Mike Trout", "2011 Topps Update", "US175", "SGC 9", 640.25, "in the safe"],
        ["Luka Doncic", "2018 Panini Prizm", 280, None, 95, "sent to PSA"],
        ["Connor McDavid", "2015 Upper Deck", 201, "raw", 505.75, "PC, not for sale"],
    ],
    Sold_in_2026=[
        ["Player", "Year & Set", "#", "I paid", "Sold for", "When", "Where"],
        ["Joe Burrow", "2020 Panini Select", 46, 40, 72.5, date(2026, 5, 2), "eBay"],
        ["Aaron Judge", "2017 Topps", 287, 18.4, 55, date(2026, 5, 9), "card show"],
    ],
    Year=[["Month", "Profit"], ["May", 69.1]],
)

# A card app set to a European country: semicolons, decimal commas, the day first, and accents in the old Windows way.
EUROPEAN_APP = """\
Quantity;Name;Series;Card No.;Condition;Purchase Price;Purchase Total;Date Added;Market Price
1;José Ramírez;2014 Topps Update;US178;Near Mint;1.012,50;1.012,50;25.04.2026;1.300,00
4;Ronald Acuña Jr.;2018 Topps Update;US250;Mint;21,75;87,00;03.05.2026;40,00
10;Julio Rodríguez;2022 Topps;659;Near Mint;0,80;8,00;03.05.2026;2,10
2;Luis Robert;2020 Topps Chrome;60;Good;;;04.05.2026;3,00
""".encode("cp1252")


@dataclass(frozen=True)
class Layout:
    file_name: str
    data: bytes
    cards: int
    cost_cents: int
    sold: int
    changes: dict = field(default_factory=dict)


LAYOUTS = {
    # 400 + 12 + 8 + 1 + 150 cards, for 60 + 90 + 35 + 187.50
    "lots": Layout("TEST stock.xlsx", LOTS, 571, 372_50, 0),
    # 1,250 + 35 + 2,100 + 0.99 + nothing + 12.50
    "one column": Layout("TEST cards.csv", ONE_COLUMN, 6, 3_398_49, 2),
    # 310 + 640.25 + 95 + 505.75 is 1,551, and 40 + 18.40 is 58.40
    "two sheets": Layout("TEST collection.xlsx", TWO_SHEETS, 6, 1_609_40, 2),
    # 1,012.50 + 4 x 21.75 + 10 x 0.80 + nothing
    "European app": Layout("TEST export.csv", EUROPEAN_APP, 17, 1_107_50, 0),
}


def read(name):
    layout = LAYOUTS[name]
    return read_file(layout.data, layout.file_name, corrections=layout.changes)


@pytest.mark.parametrize("name", LAYOUTS)
def test_the_right_cards_and_cost_without_changing_a_column(name):
    layout = LAYOUTS[name]
    assert figures(read(name)) == (layout.cards, layout.cost_cents, layout.sold, [])


def test_the_details_are_right_too():
    bought = {name: [card.details["purchase_date"] for card in read(name).cards] for name in ("lots", "one column")}
    assert bought["lots"][-1] == date(2026, 3, 7)
    march_5, april_12, april_14 = date(2026, 3, 5), date(2026, 4, 12), date(2026, 4, 14)
    assert bought["one column"] == [march_5, march_5, date(2026, 3, 7), april_12, None, april_14]
    statuses = [card.details["status"] for card in read("two sheets").cards]
    here = [CardStatus.LISTED, CardStatus.HOLD, CardStatus.AT_GRADER, CardStatus.HOLD]
    assert statuses == [*here, CardStatus.SOLD, CardStatus.SOLD]
    first, sold = read("two sheets").cards[0].details, read("two sheets").cards[-1].details
    assert first["description"] == "2018 Topps Update - Shohei Ohtani #US1"
    assert (sold.get("purchase_date"), sold["sheet_sold_date"]) == (None, date(2026, 5, 9))
    app = read("European app").cards[0]
    assert app.details["description"] == "2014 Topps Update - José Ramírez #US178"
    assert app.details["purchase_date"] == date(2026, 4, 25) and app.extras == {"Market Price": "1.300,00"}
