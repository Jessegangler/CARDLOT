"""Reading anyone's inventory sheet (#433). Every file here is made up and built in the test; the counts and totals
were worked out by hand."""

import io
import json
from datetime import date

import pytest
from conftest import sign_in
from openpyxl import Workbook
from test_go_live import full_sheet, workbook_bytes

from cardlot.errors import ImportRefused
from cardlot.imports import inventory_sheet
from cardlot.imports.any_sheet.drafts import fill_in_from_title
from cardlot.imports.any_sheet.preview import read_file
from cardlot.imports.spreadsheet import xlsx_rows
from cardlot.models import CardStatus, Channel

URL = "/api/inventory/import-previews"


def read_csv(text, name="TEST.csv", **choices):
    return read_file(text.encode(), name, **choices)


def workbook(**sheets):
    book = Workbook()
    book.remove(book.active)
    for name, rows in sheets.items():
        sheet = book.create_sheet(name.replace("_", " "))
        for row in rows:
            sheet.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def figures(found):
    """Cards, what they cost in cents, how many are sold, and the rows with a problem."""
    cards = found.cards
    return (
        sum(card.cards for card in cards),
        sum(card.details["cost_cents"] for card in cards),
        sum(card.cards for card in cards if card.is_sold),
        [problem.row for problem in found.problems],
    )


def fields(found, sheet=0):
    return {column.heading: column.field for column in found.sheets[sheet].match.columns}


def warnings(found):
    return " ".join([*found.warnings, *(text for each in found.sheets for text in each.result.warnings)])


def test_only_titles_and_no_headings():
    found = read_csv("2020 Panini Prizm Justin Herbert #325 PSA 10\n2018 Topps Update Juan Soto #US300 RC\n")
    assert figures(found) == (2, 0, 0, [])
    first = found.cards[0]
    fill_in_from_title(first)
    assert (first.details["player"], first.details["year"], first.details["grade"]) == ("Justin Herbert", "2020", "10")
    assert "no price paid" in warnings(found)


def test_title_rows_blank_rows_a_totals_row_and_odd_prices():
    found = read_csv(
        "TEST Cards inventory,,,,\n,,,,\n"
        "Card #,Player Name,Brand,Paid,Market Value\n"
        '12,Made Up One,Topps,"$1,234.50",$2000\n'
        ",,,,\n"
        "7,Made Up Two,Panini,N/A,$5\n"
        "8,Made Up Three,Panini,10,\n"
        'Total,,,"$1,244.50",$2005\n'
    )
    assert figures(found) == (3, 124450, 0, [])
    assert found.sheets[0].table.heading_row == 3 and found.sheets[0].result.rows_skipped == [8]
    assert fields(found)["Card #"] == "card_number" and fields(found)["Market Value"] is None
    assert found.cards[0].details["description"] == "Topps - Made Up One #12"
    assert found.cards[0].extras == {"Market Value": "$2000"}


def test_a_quantity_column_with_a_price_each():
    found = read_csv("Item,Qty,Price each\n2021 Topps Chrome lot,4,2.50\n2022 Panini Prizm lot,,3\n")
    assert figures(found) == (5, 4 * 250 + 300, 0, [])


def test_a_quantity_column_that_does_not_say_what_the_price_is_for():
    text = "Card,Qty,Cost,Total\n2021 Topps Chrome base,4,2.50,{}\n2022 Panini Prizm base,1,3,3\n"
    assert figures(read_csv(text.format("11.00")))[:2] == (5, 1300)  # 4 x $2.50, and $1 of fees
    assert figures(read_csv(text.format("3.00")))[:2] == (5, 550)  # $2.50 for the four, and 50 cents of fees
    unclear = read_csv("Card,Qty,Paid\n2021 Topps Chrome base,4,10\n")
    assert figures(unclear)[:2] == (4, 1000) and "for the whole row" in unclear.sheets[0].match.warnings[0]
    changed = read_csv("Card,Qty,Paid\n2021 Topps Chrome base,4,10\n", corrections={"TEST": {2: "cost_each_cents"}})
    assert figures(changed)[:2] == (4, 4000)


@pytest.mark.parametrize("price_on_every_row, name_on_every_row", [(True, True), (False, True), (False, False)])
def test_one_price_for_a_whole_lot(price_on_every_row, name_on_every_row):
    rows = [["Card", "Lot", "Lot price", "Cost"]]
    for place in range(3):
        lot = "TEST show box" if place == 0 or name_on_every_row else None
        rows.append([f"TEST card {place}", lot, 100 if place == 0 or price_on_every_row else None, None])
    found = read_file(workbook(Cards=[*rows, ["TEST card alone", "TEST other", None, 5]]), "TEST.xlsx")
    assert figures(found) == (4, 10500, 0, [])
    assert [card.details["cost_cents"] for card in found.cards] == [3334, 3333, 3333, 500]  # the odd cent goes first
    assert "split evenly over its 3 cards" in warnings(found) and found.cards[1].price_is_share_of_lot


def test_a_sold_sheet_a_summary_sheet_and_a_card_on_two_sheets():
    data = workbook(
        Inventory=[["Card", "Cost", "Status"], ["TEST A", 10, "on eBay"], ["TEST B", 20, "in the safe"]],
        Sold_2026=[["Card", "Cost", "Price", "Date", "Platform"], ["TEST A", 10, 25, date(2026, 3, 5), "eBay"]],
        Summary=[["Month", "Profit"], ["March", 15]],
    )
    found = read_file(data, "TEST.xlsx")
    assert figures(found) == (3, 4000, 1, [])
    assert [sheet.kind.value for sheet in found.sheets] == ["inventory", "sold", "not_inventory"]
    listed, safe, sold = (card.details for card in found.cards)
    assert (listed["status"], safe["status"], safe["location"]) == (CardStatus.LISTED, CardStatus.HOLD, "in the safe")
    assert (sold["sheet_sold_price_cents"], sold["sheet_sold_date"], sold["sold_channel"]) == (
        2500,
        date(2026, 3, 5),
        Channel.EBAY,
    )
    assert "count twice" in found.warnings[0]
    assert figures(read_file(data, "TEST.xlsx", chosen_sheets=["Inventory"])) == (2, 3000, 0, [])


def test_day_first_dates_other_separators_and_encodings():
    text = "Player;Set;Bought;Paid\nMade Üp;Prizm;03/04/2026;1.234,50\nMade Up Two;Prizm;25/04/2026;(12,00)\n"
    found = read_file(text.encode("utf-16"), "TEST.csv")
    assert [card.details["purchase_date"] for card in found.cards] == [date(2026, 4, 3)]
    assert figures(found) == (1, 123450, 0, [3]) and "below zero" in found.problems[0].reason

    unclear = read_csv("Player,Set,Bought\nMade Up,Prizm,03/04/2026\n")
    assert unclear.cards[0].details["purchase_date"] == date(2026, 3, 4)
    assert "don't show which number is the day" in warnings(unclear)
    answered = read_csv("Player,Set,Bought\nMade Up,Prizm,03/04/2026\n", day_first=True)
    assert answered.cards[0].details["purchase_date"] == date(2026, 4, 3) and "which number" not in warnings(answered)


def test_a_bad_row_does_not_stop_the_rest():
    found = read_csv(
        "Card,Paid,Shipping,Tax,Bought,Grade\n"
        "TEST A,10,1.50,0.50,3/25/2026,PSA 10\n"
        "TEST B,ten dollars,,,3/26/2026,\n"
        ",5,,,3/26/2026,\n"
        "TEST C,7,,,sometime,Gem\n"
    )
    assert figures(found) == (2, 1700, 0, [3, 4])
    assert found.problems[0].reason == '"ten dollars" in the column "Paid" is not a price.'
    assert found.problems[0].values["Card"] == "TEST B"
    good, slip = found.cards
    assert (good.details["purchase_fees_cents"], good.details["grader"], good.details["grade"]) == (200, "PSA", "10")
    assert slip.extras == {"Bought": "sometime", "Grade": "Gem"} and slip.details["purchase_date"] is None


def test_two_columns_never_share_a_field_quietly():
    found = read_csv("Card,Paid,Purchase price\nTEST A,10,12\n")
    assert fields(found) == {"Card": "description", "Paid": None, "Purchase price": "cost_cents"}
    assert "both look like Price paid" in found.sheets[0].match.warnings[0]
    with pytest.raises(ImportRefused, match="Two columns are set to Price paid"):
        read_csv("Card,Paid,Cost\nTEST A,1,2\n", corrections={"TEST": {1: "cost_cents", 2: "cost_cents"}})


def test_ebay_active_listings():
    found = read_csv(
        "Item number,Title,Custom label (SKU),Available quantity,Start price,Current price,Start Date,Buyer note\n"
        "123456789012,2020 Panini Prizm Justin Herbert #325,A-1,2,9.99,12.00,Mar-05-26 10:22:33 PST,TEST\n"
    )
    card = found.cards[0]
    assert found.sheets[0].match.export.name == "eBay active listings"
    assert (card.own_number, card.cards, card.details["status"]) == ("A-1", 2, CardStatus.LISTED)
    assert (card.details["listed_price_cents"], card.details["listed_date"]) == (1200, date(2026, 3, 5))
    assert card.details["ebay_item_id"] == "123456789012" and card.extras == {"Start price": "9.99"}


def test_our_own_sheet_gives_the_same_cards_and_cost():
    data = workbook_bytes(full_sheet())
    before = inventory_sheet.parse(xlsx_rows(data))
    found = read_file(data, "TEST.xlsx")
    assert figures(found)[:2] == (len(before), sum(card.cost_cents for card in before)) == (5, 900)
    assert [card.details["lot"] for card in found.cards] == [card.lot for card in before]
    assert [card.details["sheet_sold_net_cents"] for card in found.cards] == [card.sold_net_cents for card in before]


@pytest.mark.parametrize(
    "text",
    [
        "Date,Description,Amount,Balance\n1/5/2026,TEST rent,-500,100\n1/6/2026,TEST lunch,-12.50,87.50\n",
        "Name,Email,Phone\nTEST One,one@example.com,555-0100\n",
        "Dear all,\n\nthis is a letter.\n",
        "",
    ],
)
def test_a_file_that_is_not_an_inventory_is_refused(text):
    with pytest.raises(ImportRefused, match="couldn't find any cards"):
        read_csv(text)


def test_the_call_saves_nothing_and_is_not_for_the_accountant(client):
    headers = sign_in(client, "test-approver")
    lines = "\n".join(f"TEST card {number},1.10" for number in range(60))
    upload = {"file": ("TEST.csv", f"Card,Paid\n{lines}\nTEST bad,?!\n".encode(), "text/csv")}
    response = client.post(URL, headers=headers, files=upload)
    assert response.status_code == 200, response.text
    answer = response.json()
    assert (answer["totals"]["cards"], answer["totals"]["cost_cents"], answer["totals"]["problem_rows"]) == (
        60,
        6600,
        1,
    )
    assert (len(answer["cards"]), answer["more_cards"]) == (50, 10)
    assert answer["sheets"][0]["columns"][1]["field"] == "cost_cents"
    assert client.get("/api/inventory/cards", headers=headers).json() == []

    skip_price = json.dumps([{"sheet": "TEST", "column": 1, "field": None}])
    changed = client.post(URL, headers=headers, files=upload, data={"corrections": skip_price}).json()
    assert changed["totals"]["cost_cents"] == 0 and changed["cards"][0]["extras"] == {"Paid": "1.10"}

    refused = client.post(URL, headers=headers, files={"file": ("TEST.csv", b"a,b\n1,2\n", "text/csv")})
    assert refused.status_code == 400 and "couldn't find any cards" in refused.json()["detail"]
    assert client.post(URL, headers=sign_in(client, "test-accountant"), files=upload).status_code == 403
    assert client.post(URL, files=upload).status_code == 401


def test_subtotals_thousands_and_a_last_row_that_only_counts():
    """What the made-up businesses of #442 showed: none of these rows is a card."""
    found = read_csv(
        "Category,Item,SKU,On Hand,Unit Cost\n"
        "Singles,2018 Optic Josh Allen RC,T-1,1,140.00\n"
        "Singles,2020 Select Joe Burrow RC,T-2,1,65.00\n"
        "Total Singles,,,2,205.00\n"
        'Bins,Quarter bin,T-3,"1,500",0.10\n'
        ',All cards,,"1,502",\n'
    )
    assert sum(card.cards for card in found.cards) == 1502
    assert sum(card.details["cost_cents"] for card in found.cards) == 14000 + 6500 + 15000
    assert found.sheets[0].result.rows_skipped == [4, 6]


def test_who_bought_a_card_is_not_where_it_was_bought():
    found = read_csv(
        "Our #,Player,Card No,Who bought it,Cost\n7,Mike Trout,175,TEST Ann,20\n9,Juan Soto,200,TEST Bo,30\n"
    )
    assert fields(found)["Who bought it"] is None
    assert fields(found)["Our #"] == "own_number"


def test_a_typed_value_that_is_still_wrong_says_so():
    text = "Card,Paid,Bought,Status,Sold for\nTEST A,ten,3/25/2026,here,\nTEST B,5,sometime,listed,\n"

    def typing(**cells):
        columns = {"card": 0, "paid": 1, "bought": 2, "status": 3, "sold": 4}
        found = read_csv(text, typed={"TEST": {2: {columns[name]: value for name, value in cells.items()}}})
        return figures(found), [(problem.reason, problem.columns) for problem in found.problems]

    assert typing(paid="10") == ((2, 1500, 0, []), [])
    assert typing(paid="") == ((2, 500, 0, []), [])  # taken away on purpose: no price
    assert typing(paid="elf")[1] == [('"elf" in the column "Paid" is not a price.', [1])]
    # In the file these only leave the field blank. A person who types one hears about it.
    assert "is not a date" in typing(paid="10", bought="soon")[1][0][0]
    assert "is not a status we know" in typing(paid="10", status="hmm")[1][0][0]
    assert "It has a sale" in typing(paid="10", status="on hold", sold="20")[1][0][0]
    # Never dropped as a row of totals.
    assert typing(card="Total", paid="10")[0] == (2, 1500, 0, [])

    blank = read_csv(text).left_blank
    assert [(row.row, row.columns) for row in blank] == [(3, [2])] and "date that can't be read" in blank[0].reason
    with pytest.raises(ImportRefused, match="no row 9"):
        read_csv(text, typed={"TEST": {9: {0: "TEST"}}})


def test_a_typed_value_does_not_change_how_the_others_are_read():
    text = "Card,Paid,Bought\nTEST A,-5,3/4/2026\nTEST B,-?,3/5/2026\n"
    found = read_csv(text, typed={"TEST": {3: {1: "7", 2: "25/4/2026"}}})
    assert [card.details["purchase_date"] for card in found.cards] == [date(2026, 3, 4), date(2026, 4, 25)]
    assert figures(found) == (2, 1200, 0, [])
