"""Names that differ only in capitals are one name, wherever they come from. Synthetic cards only."""

from datetime import date

from conftest import sign_in
from sqlalchemy import select

from cardlot.api import create_app
from cardlot.models import AuditLog, Card
from cardlot.services.card_names import use_one_spelling
from cardlot.services.card_search import filter_choices
from cardlot.services.lots import lot_figures


def add_cards(session, *lots, **fields):
    for lot in lots:
        number = len(session.scalars(select(Card)).all()) + 1
        session.add(Card(serial=f"CL-{number:06d}", description="TEST card", lot=lot, cost_cents=100, **fields))
        session.flush()


def lots_of(session):
    return [card.lot for card in session.scalars(select(Card).order_by(Card.id))]


def test_two_spellings_become_the_one_most_cards_have(session):
    add_cards(session, "TEST EBAY", "TEST EBay", "TEST  ebay", "TEST EBay", "TEST Show", "")
    use_one_spelling(session)
    assert lots_of(session) == ["TEST EBay"] * 4 + ["TEST Show", ""]
    assert [(lot.lot, lot.cards_in_stock) for lot in lot_figures(session)] == [("TEST EBay", 4), ("TEST Show", 1)]
    details = set(session.scalars(select(AuditLog.detail).where(AuditLog.action == "card.one_spelling")))
    assert details == {'lot: "TEST EBAY" -> "TEST EBay"', 'lot: "TEST  ebay" -> "TEST EBay"'}


def test_a_tie_keeps_the_first_spelling_and_the_other_names_work_the_same(session):
    add_cards(session, "", sport="hockey", assigned_to="eBay", location="Bundle box")
    add_cards(session, "", sport="Hockey", assigned_to="EBAY", location="bundle Box")
    use_one_spelling(session)
    choices = filter_choices(session)
    assert (choices.sports, choices.assigned_to, choices.locations) == (["hockey"], ["eBay"], ["Bundle box"])


def test_the_kept_spelling_has_no_extra_spaces(session):
    add_cards(session, "TEST  Show", "TEST  Show", "TEST show", " TEST Alone ")
    use_one_spelling(session)
    assert lots_of(session) == ["TEST Show"] * 3 + ["TEST Alone"]


def test_cards_already_in_are_put_right_when_the_app_starts(client, tmp_path):
    factory = client.app.state.session_factory
    with factory() as session:
        add_cards(session, "TEST EBay", "TEST EBAY")
        session.commit()
        url = session.get_bind().url.render_as_string(hide_password=False)
    create_app(url)
    with factory() as session:
        assert lots_of(session) == ["TEST EBay", "TEST EBay"]


def test_a_purchase_or_an_edit_joins_the_lot_that_is_there(client):
    headers = sign_in(client, "test-approver")

    def buy(lot, cards):
        body = {
            "entry_date": date.today().isoformat(),
            "reference": "TEST stock",
            "lot": lot,
            "cards": [{"description": "TEST card", "price_cents": 100}] * cards,
            "cards_total_cents": 100 * cards,
            "payment": {"method": "bank"},
        }
        response = client.post("/api/bookkeeping/events/purchase", json=body, headers=headers)
        assert response.status_code == 200
        return response.json()["cards"]

    buy("TEST Show", 2)
    assert buy("test show", 1)[0]["lot"] == "TEST Show"
    other = buy("TEST Other", 1)[0]
    saved = client.put(f"/api/inventory/cards/{other['id']}", json={"lot": "TEST SHOW"}, headers=headers)
    assert saved.json()["lot"] == "TEST Show"
    assert client.get("/api/inventory/cards/filter-choices", headers=headers).json()["lots"] == ["TEST Show"]
