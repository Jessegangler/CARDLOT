"""Reconcile's Find & Match and Discuss endpoints, through HTTP."""

from datetime import date

from conftest import sign_in

from cardlot.db import session_scope
from cardlot.models import Account, FeedLine


def add_bank_line(client, amount_cents):
    with session_scope(client.app.state.session_factory) as session:
        bank = session.query(Account).filter_by(name="JLJCARDLOT LLC").one()
        line = FeedLine(
            account_id=bank.id,
            line_date=date(2026, 12, 16),
            description="TEST LINE",
            amount_cents=amount_cents,
            dedup_key=f"test|{amount_cents}",
        )
        session.add(line)
        session.flush()
        return line.id


def test_candidates_and_note(client):
    headers = sign_in(client, "test-approver")
    line_id = add_bank_line(client, -2500)

    assert client.get(f"/api/bookkeeping/feed-lines/{line_id}/candidates", headers=headers).json() == []

    response = client.put(f"/api/bookkeeping/feed-lines/{line_id}/note", json={"note": "Ask Lucas"}, headers=headers)
    assert response.status_code == 200 and response.json()["note"] == "Ask Lucas"

    accountant = sign_in(client, "test-accountant")
    refused = client.put(f"/api/bookkeeping/feed-lines/{line_id}/note", json={"note": "x"}, headers=accountant)
    assert refused.status_code == 403
