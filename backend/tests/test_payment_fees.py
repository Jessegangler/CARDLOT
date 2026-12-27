"""#493: a card reader or an app keeps a fee too. The usual one is only for the forms; the one on the sale is booked."""

import pytest
from conftest import get_user, lines_by_account, sign_in
from test_card_shows import URL, bought, opened
from test_card_shows import sale as show_sale
from test_money_accounts import APP, DAY, buy, pay, statement_line  # noqa: F401 (pay is a fixture)

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import CardShowSale, JournalEntry, Sale
from cardlot.services import accounts as acct
from cardlot.services import completed_sales, feeds, payment_fees, problems, sales
from cardlot.services.payment_fees import UsualFee


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def sell(session, user, card, method, fee_cents):
    return sales.record_direct_sale(
        session,
        user,
        entry_date=DAY,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 10_000)],
        payment_method=method,
        buyer_state="OH",
        post_now=True,
        fee_cents=fee_cents,
    )


def test_a_sale_paid_by_card_reader_books_its_fee(session, approver, pay):  # noqa: F811
    [card] = buy(session, approver, pay(APP)).cards
    sale = sell(session, approver, card, pay(APP), 290)

    assert lines_by_account(session.get(JournalEntry, sale.entry_id)) == {
        APP: 9_710,
        "6040": 290,
        "4000": -10_000,
        "5000": 5_000,
        "1290": -5_000,
    }
    [done] = completed_sales.completed_sales(session, DAY, DAY)
    assert (done.price_cents, done.net_cents, done.fees_known) == (10_000, 9_710, True)
    paid_out = statement_line(session, APP, 9_710)
    assert feeds.suggest(session, paid_out).entry_ids == (sale.entry_id,)
    [item] = sale.items
    back = problems.refund_sale(
        session,
        approver,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(item.id, 10_000)],
        card_coming_back=False,
        fee_returned_cents=290,
        post_now=True,
    )
    assert lines_by_account(back) == {"4000": 10_000, APP: -9_710, "6040": -290}


def test_cash_keeps_no_fee(session, approver, pay):  # noqa: F811
    [card] = buy(session, approver, pay(APP)).cards
    with pytest.raises(BookkeepingError, match="keep no fee"):
        sell(session, approver, card, acct.PaymentMethod.SHOW_CASH, 100)


def test_the_usual_fee_is_kept_as_typed_and_books_nothing(session, approver, pay):  # noqa: F811
    reader = pay(APP).value
    payment_fees.save(session, approver, {reader: UsualFee("2.60", 10), "paypal": UsualFee("0", 0)})
    assert payment_fees.usual_fees(session) == {reader: UsualFee("2.6", 10)}

    [card] = buy(session, approver, pay(APP)).cards
    assert sell(session, approver, card, pay(APP), None).fee_cents is None  # never guessed by the server


@pytest.mark.parametrize(
    ("payment", "fee"),
    [
        ("show_cash", UsualFee("1")),
        ("zelle", UsualFee("1")),
        ("nonsense", UsualFee("1")),
        ("paypal", UsualFee("a lot")),
        ("paypal", UsualFee("NaN")),
        ("paypal", UsualFee("100")),
        ("paypal", UsualFee("2.9999")),
        ("paypal", UsualFee("2", -1)),
    ],
)
def test_a_fee_that_makes_no_sense_is_refused(session, approver, payment, fee):
    with pytest.raises(BookkeepingError):
        payment_fees.save(session, approver, {payment: fee})


def test_only_who_may_change_the_business_sets_them(session):
    with pytest.raises(PermissionDenied):
        payment_fees.save(session, get_user(session, "test-partner"), {"paypal": UsualFee("2")})


def test_a_card_reader_at_a_show_over_the_api(client):
    headers = sign_in(client, "test-approver")
    fees = {"paypal": {"percent": "2.29", "fixed_cents": 9}}
    saved = client.put("/api/business/usual-fees", json=fees, headers=headers).json()
    assert saved["usual_fees"] == fees
    [card_id] = bought(client, headers, "TEST card")
    path = f"{URL}/{opened(client, headers)['id']}"

    sent = client.post(f"{path}/sales", json=show_sale(card_id, paid="paypal") | {"fee_cents": 58}, headers=headers)

    assert sent.status_code in (200, 201), sent.text
    [logged] = sent.json()["sales"]
    assert (logged["total_cents"], logged["fee_cents"]) == (2_120, 58)
    with client.app.state.session_factory() as db:
        [row], [sale] = db.query(CardShowSale).all(), db.query(Sale).all()
        assert row.fee_cents == sale.fee_cents == 58
        assert lines_by_account(row.entry)["PayPal"] == 2_120 - 58
        assert sale.items[0].net_after_fees_cents == sale.items[0].price_cents - 58
