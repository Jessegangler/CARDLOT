"""Deleting one person's data (#446): the name is found nowhere, and no figure changed. Everyone here is made up."""

import io
import json
from datetime import date

import pytest
from conftest import BANK, TEST_PASSWORD, account_id, get_user, sign_in
from openpyxl import Workbook, load_workbook
from sqlalchemy import select, text

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import (
    AuditLog,
    Base,
    Card,
    CardShow,
    CardShowDraft,
    Consignment,
    ConsignmentCard,
    ConsignmentDirection,
    Contact,
    ContactKind,
    EntryStatus,
    FeedLine,
    JournalEntry,
    JournalLine,
    MatchRule,
    Role,
    WaitingSale,
    utcnow,
)
from cardlot.services import bank_connections, feeds, lot_changes, lot_history, manual_journals, person_data
from cardlot.services.auth import create_user
from cardlot.services.known_names import NameKind, matching_names
from cardlot.services.ledger import LineInput

NAME = "Zoë TESTBUYER"
STATEMENT = (
    '"Date","Description","Comments","Check Number","Amount","Balance"\n'
    '"12/16/2026","ZELLE FROM ZOË  TESTBUYER 991","","","$25.00","$1,025.00"\n'
    '"12/15/2026","USPS TEST","","","-$6.00","$1,000.00"\n'
)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def sale_entry(session, user, reference, day=date(2026, 11, 10)):
    lines = [
        LineInput(account_id(session, BANK), debit_cents=2500, description=reference),
        LineInput(account_id(session, "4000"), credit_cents=2500, description=reference),
    ]
    return manual_journals.create_journal(
        session, user, entry_date=day, reference=reference, lines=lines, post_now=True
    )


def figures(session):
    entries = session.execute(select(JournalEntry.id, JournalEntry.entry_date, JournalEntry.status)).all()
    lines = session.execute(select(JournalLine.id, JournalLine.debit_cents, JournalLine.credit_cents)).all()
    bank = session.execute(select(FeedLine.id, FeedLine.line_date, FeedLine.amount_cents, FeedLine.balance_cents)).all()
    return entries, lines, bank


def everything_said(session):
    """Every column of every table, as it is saved."""
    rows = [
        row
        for table in Base.metadata.sorted_tables
        for row in session.execute(text(f'SELECT * FROM "{table.name}"')).all()  # noqa: S608
    ]
    return json.dumps([[str(value) for value in row] for row in rows], ensure_ascii=False).casefold()


def delete_all(session, user, name, files_dir=None):
    found = person_data.find(session, user, name, files_dir)
    keys = {place.key for place in found.places}
    person_data.delete_from_books(session, user, name, keys)
    person_data.delete_from_files(name, keys, files_dir)
    return found


def test_the_name_goes_everywhere_and_no_figure_changes(session, approver, tmp_path):
    entry = sale_entry(session, approver, f"Direct sale to {NAME}")
    other = sale_entry(session, approver, "Direct sale to TESTBUYERSON")
    feeds.import_bank_file(session, approver, STATEMENT)
    contact = Contact(name=NAME, kind=ContactKind.BUYER, state="OH", reach="@test-handle")
    card = Card(serial="CL-000001", extra_fields={"Sold to": NAME, "Box": "4"})
    show = CardShow(client_id="TEST", name="TEST show", show_date=date(2026, 12, 1), start_cash_cents=0)
    typed = json.dumps({"buyer": NAME, "cents": 5})
    draft = CardShowDraft(client_id="TEST", kind="sale", content=typed, device_id="TEST", device="TEST")
    show.drafts.append(draft)
    rule = MatchRule(pattern="zoë testbuyer", account_id=account_id(session, "4000"), description="TEST")
    session.add_all([contact, card, show, rule])
    session.flush()
    for row in session.scalars(select(JournalEntry)):
        row.status = EntryStatus.LOCKED
    session.flush()
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    (uploads / "TEST.csv").write_bytes(STATEMENT.replace("\n", "\r\n").encode("cp1252"))
    book = Workbook()
    book.active.append(["Buyer", NAME, 12.5])
    book.save(uploads / "TEST.xlsx")
    before = figures(session)
    assert "zoë testbuyer" in everything_said(session)

    found = delete_all(session, approver, " zoë  testbuyer", tmp_path)

    assert {"Booked entry", "Bank line", "History", "Contacts", "Bank rule", "Card", "Uploaded file"} <= {
        place.where for place in found.places
    }
    said = everything_said(session)
    assert "zoë testbuyer" not in said and "zoë  testbuyer" not in said and "test-handle" not in said
    assert "zo\\\\u00eb" not in said
    assert figures(session) == before
    session.expire_all()
    assert entry.reference == "Direct sale to deleted customer" and other.reference == "Direct sale to TESTBUYERSON"
    assert contact.state == "OH" and card.extra_fields == {"Sold to": "deleted customer", "Box": "4"}
    assert json.loads(draft.content) == {"buyer": "deleted customer", "cents": 5}
    assert session.scalars(select(MatchRule)).all() == []
    csv = (uploads / "TEST.csv").read_bytes()
    assert b"deleted customer 991" in csv and b"$1,025.00" in csv and csv.count(b"\r\n") == 3
    sheet = load_workbook(io.BytesIO((uploads / "TEST.xlsx").read_bytes())).active
    assert [cell.value for cell in sheet[1]] == ["Buyer", "deleted customer", 12.5]
    assert person_data.find(session, approver, NAME, tmp_path).places == []
    assert matching_names(session, NameKind.BUYER, "deleted", 5) == []
    logged = session.scalars(select(AuditLog).where(AuditLog.action == "person.delete")).one()
    assert logged.detail == f"{len(found.places)} places"


def test_the_same_statement_again_adds_nothing_and_brings_no_name_back(session, approver):
    feeds.import_bank_file(session, approver, STATEMENT)
    delete_all(session, approver, NAME)
    again = feeds.import_bank_file(session, approver, STATEMENT)
    assert (again.added, again.skipped_duplicates) == ([], 2)
    # A check whose number was read later (#373) is found again too, and its words stay as they are.
    numbered = STATEMENT.replace('991","",""', '991","","101"')
    assert feeds.import_bank_file(session, approver, numbered).added == []
    assert feeds.import_bank_file(session, approver, numbered).added == []
    line = session.scalars(select(FeedLine).where(FeedLine.amount_cents == 2500)).one()
    assert line.description == "ZELLE FROM deleted customer 991"
    bank_connections._update(session, line, {"date": "2026-12-16", "amount": -25, "name": f"ZELLE {NAME}"})
    assert line.description == "ZELLE FROM deleted customer 991"


def test_a_player_with_the_same_name_stays_unless_ticked(session, approver):
    session.add(Card(serial="CL-000001", player="TEST Player", lot="TEST Player lot"))
    sold = sale_entry(session, approver, "Sold a TEST Player rookie")
    bought = sale_entry(session, approver, "Direct sale to TEST Player")
    found = person_data.find(session, approver, "test player", None)
    sure = {place.key for place in found.places if place.sure}
    assert f"journal_entries:reference:{bought.id}" in sure
    assert f"journal_entries:reference:{sold.id}" in {place.key for place in found.places} - sure
    assert found.rename_by_hand == ["TEST Player lot"]
    person_data.delete_from_books(session, approver, "test player", sure)
    session.expire_all()
    assert sold.reference == "Sold a TEST Player rookie" and bought.reference == "Direct sale to deleted customer"
    assert session.scalars(select(Card.player)).one() == "TEST Player"


@pytest.mark.parametrize("name", ["", "Al", "test-approver", "Deleted  Customer", "..."])
def test_names_that_are_refused(session, approver, name):
    with pytest.raises(BookkeepingError):
        person_data.find(session, approver, name, None)


def test_nobody_is_deleted_while_something_is_open_with_them(session, approver):
    waiting = WaitingSale(buyer_name=NAME, cards=[])
    session.add(waiting)
    session.flush()
    with pytest.raises(BookkeepingError, match="waits for payment"):
        delete_all(session, approver, NAME)
    waiting.cancelled_at = utcnow()
    contact, card = Contact(name=NAME), Card(serial="CL-000001")
    deal = Consignment(direction=ConsignmentDirection.IN, contact=contact, start_date=date(2026, 12, 1))
    row = ConsignmentCard(consignment=deal, card=card)
    session.add_all([deal, row])
    session.flush()
    with pytest.raises(BookkeepingError, match="consignment"):
        delete_all(session, approver, NAME)
    row.ended_date = date(2026, 12, 2)
    session.flush()
    delete_all(session, approver, NAME)
    session.expire_all()
    assert contact.name == "deleted customer"


def test_only_the_owner_and_the_ready_made_download_goes_too(client, tmp_path):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        session.add(Contact(name=NAME))
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    made = tmp_path / "downloads" / "CARDLOT-everything-2026-12-25-120000.zip"
    made.parent.mkdir(exist_ok=True)
    made.write_bytes(b"TEST")
    theirs = sign_in(client, "test-partner")
    for step in ("find", "delete"):
        body = {"name": NAME, "keys": ["TEST"]}
        assert client.post(f"/api/person-data/{step}", json=body, headers=theirs).status_code == 403
    places = client.post("/api/person-data/find", json={"name": NAME}, headers=headers).json()["places"]
    body = {"name": NAME, "keys": [place["key"] for place in places]}
    answer = client.post("/api/person-data/delete", json=body, headers=headers).json()
    assert answer == {"changed": 1, "left": {"places": [], "rename_by_hand": []}}
    assert not made.exists()


def test_a_bank_line_whose_name_is_only_in_its_key(session, approver):
    """The live feed brought it in first, in other words, and the statement gave it its key."""
    line = FeedLine(
        account_id=account_id(session, BANK),
        line_date=date(2026, 12, 16),
        description="Zelle payment",
        amount_cents=2500,
        dedup_key="plaid|TEST",
        external_id="TEST",
    )
    session.add(line)
    session.flush()
    assert len(feeds.import_bank_file(session, approver, STATEMENT).added) == 1
    found = delete_all(session, approver, NAME)
    assert [(place.where, place.text) for place in found.places] == [("Bank line", "ZELLE FROM ZOË TESTBUYER 991")]
    assert "testbuyer" not in everything_said(session)
    assert feeds.import_bank_file(session, approver, STATEMENT).added == []
    assert line.description == "Zelle payment"


def test_the_old_name_of_a_renamed_lot_goes_too(session, approver):
    cards = [
        Card(serial=f"CL-00000{n}", lot=f"{NAME} lot", cost_cents=100, purchase_date=date(2026, 12, 1)) for n in (1, 2)
    ]
    others = [
        Card(serial=f"CL-00000{n}", lot="TEST other", cost_cents=100, purchase_date=date(2026, 12, 2)) for n in (3, 4)
    ]
    session.add_all([*cards, *others])
    session.flush()
    lot_changes.split_lot(session, approver, lot=f"{NAME} lot", new_lot="TEST part", card_ids=[cards[0].id])
    before = person_data.find(session, approver, NAME, None)
    assert before.rename_by_hand == [f"{NAME} lot"]
    assert person_data.OLD_LOTS_KEY not in {place.key for place in before.places}

    # Splitting off a lot with the name writes it into History as what the row is about.
    lot_changes.split_lot(session, approver, lot="TEST other", new_lot=f"{NAME} split", card_ids=[others[0].id])
    lot_changes.rename_lot(session, approver, lot=f"{NAME} split", new_name="TEST split")
    renamed = lot_changes.rename_lot(session, approver, lot=f"{NAME} lot", new_name="TEST rest")
    delete_all(session, approver, NAME)

    assert "testbuyer" not in everything_said(session)
    assert person_data.find(session, approver, NAME, None) == person_data.Found([], [])
    origin = lot_history.came_from(session)["test part"]
    assert (origin.lot, origin.bought_cents) == ("TEST rest", 200)
    with pytest.raises(BookkeepingError, match="can't be undone"):
        lot_changes.undo_change(session, approver, renamed.id)
