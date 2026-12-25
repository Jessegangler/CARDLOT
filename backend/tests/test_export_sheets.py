"""The spreadsheets of "Download everything" (#446): the cards come back in, and the books add up. All made up."""

import io
import zipfile
from datetime import date

import openpyxl
from conftest import BANK, account_id, get_user
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import (
    Card,
    CardStatus,
    Consignment,
    ConsignmentDirection,
    Contact,
)
from cardlot.services import export_sheets, inventory_imports, ledger, manual_journals, statements
from cardlot.services.inventory_imports import Choices
from cardlot.services.ledger import LineInput


def rows_of(archive, name, sheet):
    """Read as Excel shows it: a cell that is a formula would come back empty."""
    book = openpyxl.load_workbook(io.BytesIO(archive.read(name)), data_only=True)
    headings, *rows = book[sheet].iter_rows(values_only=True)
    return [dict(zip(headings, row, strict=True)) for row in rows]


def journal(session, day, debit, credit, cents, post_now=True):
    lines = [
        LineInput(account_id(session, debit), debit_cents=cents, description="=TEST line"),
        LineInput(account_id(session, credit), credit_cents=cents),
    ]
    user = get_user(session, "test-approver")
    return manual_journals.create_journal(
        session, user, entry_date=day, reference="TEST", lines=lines, post_now=post_now
    )


def add_awkward_cards(session):
    """Every kind of card that could be lost, or cost something else, on its way back in."""
    owner = Contact(name="TEST Owner")
    theirs = Consignment(
        direction=ConsignmentDirection.IN, contact=owner, start_date=date(2026, 5, 1), fee_basis_points=1
    )
    ours = Consignment(
        direction=ConsignmentDirection.OUT, contact=owner, start_date=date(2026, 5, 1), fee_basis_points=1
    )
    trap = {"Shipping": "9.99", "Price paid": "not a price", "Mood": "=1+1", "Date sold": "1/2/2026", "Profit": "7"}
    cards = [
        Card(
            description="2020 Panini Prizm Made Up Player #1",
            cost_cents=1010,
            purchase_fees_cents=505,
            extra_fields=trap,
        ),
        Card(description="=HYPERLINK(1)", cost_cents=5, notes="@TEST", year="2025-26", purchase_date=date(1026, 1, 2)),
        Card(description="+1 TEST card", group_count=4, cost_cents=803, lot="-lot", condition="Near mint"),
        Card(description="", cost_cents=100),
        Card(description="Total cards", cost_cents=200, print_run="12/99", numbered_answer="No"),
        Card(description="TEST graded", cost_cents=300, grader="PSA", grade="10", graded_answer="No"),
        Card(description="TEST back again", cost_cents=400, sheet_sold_date=date(2026, 1, 1), sheet_sold_price_cents=1),
        Card(description="TEST sold", cost_cents=500, status=CardStatus.SOLD, sheet_sold_date=date(2026, 1, 1)),
        Card(description="TEST with a seller", cost_cents=600, status=CardStatus.WITH_SELLER, consignment=ours),
        Card(description="TEST at the grader", cost_cents=700, status=CardStatus.AT_GRADER),
        Card(description="TEST lost", cost_cents=800, status=CardStatus.LOST),
        Card(description="TEST given away", cost_cents=900, status=CardStatus.GIVEN_AWAY),
        Card(description="TEST listed", cost_cents=1, status=CardStatus.LISTED, listed_price_cents=5000),
        Card(description="TEST not ours", consignment=theirs, notes="TEST theirs"),
    ]
    for number, card in enumerate(cards, start=1):
        card.serial = f"CL-{number:06}"
    session.add_all(cards)
    session.flush()
    return cards


def test_the_cards_come_in_again_with_the_same_counts_and_costs(client, session, tmp_path):
    cards = [card for card in add_awkward_cards(session) if not card.is_someone_elses]
    path = tmp_path / "cards.xlsx"
    assert export_sheets.write_book(path, export_sheets.own_cards(session)) == {"Cards": len(cards)}

    with session_scope(client.app.state.session_factory) as empty:
        reading = inventory_imports.read(empty, path.read_bytes(), path.name, Choices())
        assert reading.file.problems == []
        columns = reading.file.sheets[0].match.columns
        assert {column.field for column in columns if column.heading.startswith("Extra value")} == {None}
        made = inventory_imports.save(
            empty,
            get_user(empty, "test-approver"),
            path.read_bytes(),
            path.name,
            Choices(),
            seen_cards=inventory_imports.total_cards(reading.cards),
            seen_cost_cents=inventory_imports.total_cost_cents(reading.cards),
            seen=reading.seen,
        )
        assert (made.cards, made.cost_cents) == (sum(c.group_count for c in cards), sum(c.cost_cents for c in cards))
        back = list(empty.scalars(select(Card).order_by(Card.id)))

    def money(card):
        return card.group_count, card.cost_cents, card.purchase_fees_cents or 0, card.purchase_date

    assert [money(card) for card in back] == [money(card) for card in cards]
    came_back_on_hold = {CardStatus.WITH_SELLER: CardStatus.HOLD}  # who has it is handed over again by a person
    assert [card.status for card in back] == [came_back_on_hold.get(card.status, card.status) for card in cards]
    assert (back[1].description, back[1].notes, back[2].description) == ("=HYPERLINK(1)", "@TEST", "+1 TEST card")
    assert back[0].extra_fields["Extra value: Mood"] == "=1+1" and back[0].extra_fields["Profit"] == "7"


def test_every_booked_line_is_there_and_they_add_up_to_the_trial_balance(session, tmp_path):
    today = date.today()
    journal(session, today, BANK, "4000", 30001)
    journal(session, today, "5000", "1290", 12000)
    undone = journal(session, today, "6000", BANK, 450)
    ledger.reverse_entry(session, get_user(session, "test-approver"), undone, today)
    journal(session, today, "6000", BANK, 99999, post_now=False)
    path = tmp_path / "booked-lines.xlsx"
    export_sheets.write_book(path, export_sheets.booked_lines(session))

    with zipfile.ZipFile(tmp_path / "TEST.zip", "w") as archive:
        archive.write(path, path.name)
    with zipfile.ZipFile(tmp_path / "TEST.zip") as archive:
        lines = rows_of(archive, path.name, "Booked lines")
        totals = rows_of(archive, path.name, "Totals by account")
        drafts = rows_of(archive, path.name, "Drafts, not booked")
    balances = {}
    for line in lines:
        cents = round((line["Debit"] or 0) * 100) - round((line["Credit"] or 0) * 100)
        balances[line["Account"]] = balances.get(line["Account"], 0) + cents
    trial = {
        row.label: (row.amounts[0] or 0) - (row.amounts[1] or 0)
        for row in statements.trial_balance(session, today).rows
        if row.label != "Total"
    }
    assert trial and {name: cents for name, cents in balances.items() if cents} == trial
    assert {row["Account"]: round(row["Debits less credits"] * 100) for row in totals} == balances
    assert len(drafts) == 2 and lines[0]["Description"] == "=TEST line"
