"""#432: a chart of accounts with codes of its own. CARDLOT books to the account that is meant, whatever its code."""

from datetime import date

import pytest
import test_big_scenario as big_scenario
from conftest import get_user, sign_in
from sqlalchemy import select

from cardlot.errors import BookkeepingError
from cardlot.models import Account
from cardlot.services import accounts as acct
from cardlot.services import chart_admin, chart_matching, expenses, owner_accounts
from cardlot.services.chart import NOT_OURS, recommended_chart

ask = big_scenario.ask  # the same fixture, on the chart below
USES = "/api/bookkeeping/accounts/uses"


def give_it_other_codes(session):
    """1290 becomes A1290, and an account of the same kind that means something else gets 1290. Not the owners' own
    accounts: CARDLOT made those itself and knows their codes."""
    owners = owner_accounts.codes(session)
    for account in session.scalars(select(Account).where(Account.code.is_not(None), Account.code.not_in(owners))).all():
        ours, account.code = account.code, f"A{account.code}"
        session.flush()
        decoy = Account(code=ours, name=f"TEST not {account.name}", kind=account.kind, xero_type=account.xero_type)
        session.add(decoy)
    session.flush()


@pytest.fixture
def client(client):
    """The app of the HTTP tests with such a chart, matched on the screen."""
    with client.app.state.session_factory() as session:
        give_it_other_codes(session)
        session.commit()
    signed_in = sign_in(client, "test-approver")
    theirs = {each["code"]: each["id"] for each in client.get("/api/bookkeeping/accounts", headers=signed_in).json()}
    uses = client.get(USES, headers=signed_in).json()
    picked = {use["code"]: theirs[f"A{use['code']}"] for use in uses}
    answer = client.put(USES, json={"accounts": picked}, headers=signed_in)
    assert answer.status_code == 200, answer.text
    assert {use["code"]: use["account_id"] for use in answer.json()} == picked
    return client


def test_the_big_scenario_comes_out_the_same(client, ask):
    big_scenario.test_two_weeks_at_cardlot(client, ask, ("jesse", big_scenario.OUR_THIRDS))
    with client.app.state.session_factory() as session:
        booked = chart_admin.accounts_with_activity(session)
        assert not [each for each in session.scalars(select(Account)) if each.id in booked and "not" in each.name]


def test_adding_what_is_missing_leaves_their_own_code_alone(session, approver, own_chart):
    rent, _inventory = own_chart
    chart_admin.add_recommended(session, approver, posting_rule_accounts_only=True)
    assert chart_admin.missing_posting_rule_accounts(session) == []
    assert (rent.code, rent.books_as) == ("1290", NOT_OURS)
    assert session.get(Account, acct.account_id(session, acct.CARD_INVENTORY)).name == "Card Inventory"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def add(session, approver, code, name, xero_type):
    data = chart_admin.AccountInput(code=code, name=name, xero_type=xero_type)
    return chart_admin.create_account(session, approver, data)


@pytest.fixture
def own_chart(session, approver):
    """Someone else's chart: their 1290 is an expense, and their cards are in 140 Inventory Asset."""
    for account in session.scalars(select(Account).where(Account.code.is_not(None))).all():
        session.delete(account)
    session.flush()
    rent = add(session, approver, "1290", "Rent", "Expense")
    return rent, add(session, approver, "140", "Inventory Asset", "Current Asset")


def test_what_is_missing_is_listed_suggested_and_made(session, approver, own_chart):
    rent, inventory = own_chart
    uses = {use.code: use for use in chart_matching.uses(session)}
    assert all(use.account is None for use in uses.values())
    assert "1290 Card Inventory" in chart_admin.missing_posting_rule_accounts(session)
    assert uses["1290"].suggested == inventory

    chart_matching.match(session, approver, {code: inventory.id if code == "1290" else None for code in uses})
    assert chart_admin.missing_posting_rule_accounts(session) == []
    assert acct.account_id(session, acct.CARD_INVENTORY) == inventory.id
    assert (rent.books_as, inventory.books_as) == (NOT_OURS, "1290")
    # In use now: it can be renamed, but not put away.
    renamed = chart_admin.AccountInput(code="141", name="Cards", xero_type="Current Asset")
    chart_admin.update_account(session, approver, inventory.id, renamed)
    assert acct.account_id(session, acct.CARD_INVENTORY) == inventory.id
    with pytest.raises(BookkeepingError, match="can't be archived"):
        chart_admin.archive_accounts(session, approver, [inventory.id])


def test_a_new_account_never_takes_a_code_or_name_that_is_in_use(session, approver, own_chart):
    add(session, approver, "77", "Card Inventory", "Current Asset")
    chart_matching.match(session, approver, {"1290": None})
    made = session.get(Account, acct.account_id(session, acct.CARD_INVENTORY))
    assert (made.code, made.name) == ("1291", "Card Inventory (CARDLOT)")


def test_the_wrong_kind_or_one_account_for_two_things_is_refused(session, approver, own_chart):
    rent, inventory = own_chart
    with pytest.raises(BookkeepingError, match="pick one that is asset"):
        chart_matching.match(session, approver, {"1290": rent.id})
    with pytest.raises(BookkeepingError, match="used for something else"):
        chart_matching.match(session, approver, {"1290": inventory.id, "1200": inventory.id})


def test_our_own_chart_needs_nothing_and_what_is_booked_stays(session, approver):
    uses = chart_matching.uses(session)
    assert all(use.account.code == use.code for use in uses)
    assert {use.code for use in uses} <= {row.code for row in recommended_chart()}
    expenses.record_expense(
        session,
        approver,
        entry_date=date(2026, 12, 1),
        reference="TEST",
        category=expenses.ExpenseCategory.POSTAGE_AND_LABELS,
        amount_cents=500,
        payment_method=acct.PaymentMethod.BANK,
    )
    with pytest.raises(BookkeepingError, match="stays there"):
        chart_matching.match(session, approver, {"5300": None})
