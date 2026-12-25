"""#432: a statement of any bank, credit card or payment app. The six files are those of the made-up businesses, and
test_made_up_businesses.py works out what is on them without using any of CARDLOT."""

import json
from datetime import date

import pytest
from conftest import BANK, account_id, account_ids, get_user, sign_in
from sqlalchemy import select
from test_made_up_businesses import ROOT, statement_lines

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.imports.any_statement import Choices, Column
from cardlot.models import FeedLine
from cardlot.services import any_statements, chart_admin, feeds
from cardlot.services.any_statements import has_own_importer

BANK_FILE = (
    b'"Date","Description","Comments","Check Number","Amount","Balance"\n"12/17/2026","TEST","","","-$5.00","$95.00"'
)
# What a person has to say, because nothing in the file does. Of New York's days, one is the 30th: that says enough.
ANSWERS = {"ohio_one_person": Choices(plus_is_out=True)}


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def accounts(session, approver):
    def add(name, kind):
        return chart_admin.create_account(session, approver, chart_admin.AccountInput(name=name, xero_type=kind)).id

    return {"bank": add("Test Second Bank", "Bank"), "card": add("Test Credit Card", "Credit Card")}


@pytest.fixture
def bring_in(session, approver):
    def run(data, account, choices=None, name="statement.csv", **options):
        choices = choices or Choices()
        found = any_statements.preview(session, approver, data, name, account, choices)
        options = {"seen": found.seen, "bring_in_doubts": False, "files_dir": None} | options
        return any_statements.save(session, approver, data, name, account, choices, **options)

    return run


def amounts(session, account):
    lines = session.scalars(select(FeedLine).where(FeedLine.account_id == account).order_by(FeedLine.id))
    return [line.amount_cents for line in lines]


@pytest.mark.parametrize("business", sorted(folder.name for folder in ROOT.iterdir() if folder.is_dir()))
def test_six_statements_come_in_with_the_right_signs_once(session, approver, accounts, bring_in, business):
    data = (ROOT / business / "statement.csv").read_bytes()
    about = json.loads((ROOT / business / "about.json").read_text())
    account = accounts["card" if about["accounts"][0]["kind"] == "credit card" else "bank"]
    expected, balance = statement_lines(business)

    if business in ANSWERS:
        assert not any_statements.preview(session, approver, data, "x.csv", account, Choices()).statement.is_clear
    assert len(bring_in(data, account, ANSWERS.get(business)).added) == len(expected)
    assert sorted(amounts(session, account)) == sorted(expected)
    if balance is not None:
        assert feeds.reconcile_summary(session, account).statement_balance_cents == balance

    # The second time it asks nothing: the answers of the first are kept with the account.
    assert bring_in(data, account).added == []
    assert len(amounts(session, account)) == len(expected)


def test_a_pending_or_failed_payment_is_left_out_and_said(session, approver, accounts):
    data = (ROOT / "texas_couple" / "statement.csv").read_bytes()
    found = any_statements.preview(session, approver, data, "x.csv", accounts["bank"], Choices()).statement
    assert [each.reason for each in found.left_out] == ["The statement says: FAILED."]


def test_two_equal_purchases_on_one_day_both_count(session, accounts, bring_in):
    first = b"Date,Description,Amount\n2026-12-01,TEST COFFEE,-4.00\n"
    later = first + b"2026-12-01,TEST COFFEE,-4.00\n2026-12-02,TEST SHOP,-9.00\n"
    assert len(bring_in(first, accounts["bank"]).added) == 1
    assert len(bring_in(later, accounts["bank"]).added) == 2
    assert len(bring_in(later, accounts["bank"]).added) == 0


def test_the_same_payment_in_other_words_is_asked_about_never_doubled(session, approver, accounts, bring_in):
    bring_in(b"Date,Description,Amount\n2026-12-01,TEST SHOP 1,-4.00\n", accounts["bank"])
    other = b"Posted,Payee,Withdrawals,Deposits\n12/13/2026,TEST NEW,,8.00\n12/01/2026,Test Shop,4.00,\n"
    found = any_statements.preview(session, approver, other, "x.csv", accounts["bank"], Choices())
    assert ([line.amount_cents for line in found.new], [line.amount_cents for line in found.maybe_in]) == (
        [800],
        [-400],
    )
    assert len(bring_in(other, accounts["bank"]).added) == 1
    assert len(bring_in(other, accounts["bank"], bring_in_doubts=True).added) == 1


def test_a_line_the_live_feed_brought_in_is_not_added_again(session, accounts, bring_in):
    session.add(
        FeedLine(
            account_id=accounts["bank"],
            line_date=date(2026, 12, 2),
            description="Test shop",
            amount_cents=-400,
            dedup_key="plaid|1",
            external_id="1",
        )
    )
    session.flush()
    assert bring_in(b"Date,Description,Amount\n2026-12-01,TEST SHOP 1,-4.00\n", accounts["bank"]).added == []


def test_plus_and_minus_the_wrong_way_round_never_double_a_card_statement(session, accounts, bring_in):
    data = (ROOT / "ohio_one_person" / "statement.csv").read_bytes()
    bring_in(data, accounts["card"], Choices(plus_is_out=True))
    with pytest.raises(ImportRefused, match="the other way round"):
        bring_in(data, accounts["card"], Choices(plus_is_out=False))


def test_what_a_card_owes_is_a_minus_in_the_books(session, accounts, bring_in):
    data = b"Date,Description,Amount,Balance\n12/14/2026,TEST A,10.00,110.00\n12/15/2026,TEST PAID,-60.00,50.00\n"
    bring_in(data, accounts["card"], Choices(plus_is_out=True))
    assert amounts(session, accounts["card"]) == [6000, -1000]
    assert feeds.reconcile_summary(session, accounts["card"]).statement_balance_cents == -5000


@pytest.mark.parametrize(
    ("data", "expected"),
    [
        # The balance proves that a plus is money out here.
        (b"Date,Memo,Amount,Balance\n12/14/2026,A,10.00,90.00\n12/15/2026,B,20.00,70.00\n", [-2000, -1000]),
        # A word says it instead of a sign, and minus signs in a column of their own say nothing new.
        (b"Date,Memo,Amount,Type\n12/14/2026,A,10.00,Debit\n12/15/2026,B,20.00,Credit\n", [2000, -1000]),
        (b"Date;Memo;Debit;Credit\n14.12.2026;A;-10,00;\n15.12.2026;B;;1.020,00\n", [102000, -1000]),
        # Newest first stays newest first, and titles above and totals below are no lines.
        (b"TEST BANK\nDate,Memo,Amount\n12/15/2026,B,20.00\n12/14/2026,A,-10.00\nTotal,,10.00\n", [2000, -1000]),
    ],
)
def test_other_ways_to_write_the_same(session, accounts, bring_in, data, expected):
    bring_in(data, accounts["bank"])
    assert amounts(session, accounts["bank"]) == expected


def test_without_headings_a_person_says_what_each_column_is(session, approver, accounts, bring_in):
    data = b'"12/14/2026","-10.00","*","","TEST A"\n"12/15/2026","20.00","*","","TEST B"\n'
    found = any_statements.preview(session, approver, data, "x.csv", accounts["bank"], Choices())
    assert found.statement.missing == ["the date", "the amount, or money out and money in"]
    columns = {0: Column.DATE, 1: Column.AMOUNT, 4: Column.DESCRIPTION}
    assert [line.description for line in bring_in(data, accounts["bank"], Choices(columns)).added] == [
        "TEST B",
        "TEST A",
    ]


def test_only_what_was_looked_at_is_saved(session, accounts, bring_in):
    data = b"Date,Description,Amount\n2026-12-01,TEST,-4.00\n"
    with pytest.raises(BookkeepingError, match="Look at it once more"):
        bring_in(data, accounts["bank"], seen="something else")


def test_the_importers_of_today_keep_their_files(session, accounts):
    assert has_own_importer(session, BANK_FILE, account_id(session, BANK))
    assert has_own_importer(session, b"anything", account_id(session, "PayPal"))
    assert not has_own_importer(session, BANK_FILE, accounts["bank"])  # a second account at the same bank


def test_over_http_the_preview_saves_nothing_and_the_import_keeps_the_file(client, tmp_path):
    signed_in = sign_in(client, "test-approver")
    new = {"name": "Test Second Bank", "xero_type": "Bank"}
    client.post("/api/bookkeeping/accounts", json=new, headers=signed_in)
    bank = account_ids(client, signed_in)["Test Second Bank"]
    url, file = "/api/bookkeeping/statements", {"file": ("s.csv", b"When,Memo,Amount\n3/4/2026,TEST,-4.00\n")}

    def send(path, **data):
        return client.post(path, files=file, data={"account_id": bank} | data, headers=signed_in).json()

    assert send(f"{url}/preview")["missing"]
    answers = {"columns": '{"0": "date", "1": "description", "2": "amount"}', "day_first": "true"}
    found = send(f"{url}/preview", **answers)
    assert found["new"]["lines"][0] == {
        "row": 2,
        "line_date": "2026-04-03",
        "description": "TEST",
        "amount_cents": -400,
    }
    assert client.get("/api/bookkeeping/feed-lines", headers=signed_in).json() == []
    assert send(url, **answers, seen=found["seen"]) == {"added": 1, "already_in": 0}
    assert len(list((tmp_path / "files" / "uploads").iterdir())) == 1
