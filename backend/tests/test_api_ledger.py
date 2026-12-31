"""Sign-in and ledger endpoints, end to end through HTTP."""

from datetime import date

from conftest import BANK, account_id, account_ids, sign_in

from cardlot.db import session_scope
from cardlot.models import FeedLine


def test_wrong_password_and_missing_token_are_refused(client):
    response = client.post("/api/auth/sign-in", json={"username": "test-approver", "password": "nope"})
    assert response.status_code == 401
    assert client.get("/api/bookkeeping/accounts").status_code == 401


def test_sign_out_ends_the_session(client):
    headers = sign_in(client, "test-approver")
    assert client.get("/api/auth/me", headers=headers).json()["role"] == "approver"
    client.post("/api/auth/sign-out", headers=headers)
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_manual_entry_draft_post_reverse(client):
    headers = sign_in(client, "test-approver")
    ids = account_ids(client, headers)
    body = {
        "entry_date": "2026-12-15",
        "reference": "TEST manual",
        "lines": [
            {"account_id": ids["6030"], "debit_cents": 500, "description": "TEST bank fee"},
            {"account_id": ids["JLJCARDLOT LLC"], "credit_cents": 500},
        ],
    }
    draft = client.post("/api/bookkeeping/entries", json=body, headers=headers).json()
    assert draft["status"] == "draft" and draft["total_cents"] == 500

    posted = client.post(f"/api/bookkeeping/entries/{draft['id']}/post", headers=headers).json()
    assert posted["status"] == "posted"

    reversal = client.post(
        f"/api/bookkeeping/entries/{draft['id']}/reverse", json={"reversal_date": "2026-12-16"}, headers=headers
    ).json()
    assert reversal["reverses_entry_id"] == draft["id"]
    assert reversal["lines"][0]["credit_cents"] == 500

    listed = client.get("/api/bookkeeping/entries", params={"status": "posted"}, headers=headers).json()
    assert {entry["id"] for entry in listed} == {draft["id"], reversal["id"]}


def test_unbalanced_entry_returns_plain_reason(client):
    headers = sign_in(client, "test-approver")
    ids = account_ids(client, headers)
    body = {
        "entry_date": "2026-12-15",
        "reference": "TEST bad",
        "lines": [
            {"account_id": ids["6030"], "debit_cents": 500},
            {"account_id": ids["JLJCARDLOT LLC"], "credit_cents": 400},
        ],
    }
    response = client.post("/api/bookkeeping/entries", json=body, headers=headers)
    assert response.status_code == 400
    assert "two sides differ" in response.json()["detail"]


def test_accountant_reads_but_cannot_write(client):
    headers = sign_in(client, "test-accountant")
    assert client.get("/api/bookkeeping/entries", headers=headers).status_code == 200
    response = client.post(
        "/api/bookkeeping/entries", json={"entry_date": "2026-12-15", "reference": "x", "lines": []}, headers=headers
    )
    assert response.status_code == 403


def test_unknown_entry_is_404(client):
    headers = sign_in(client, "test-approver")
    assert client.get("/api/bookkeeping/entries/999", headers=headers).status_code == 404


def test_purchase_event_over_http(client):
    headers = sign_in(client, "test-approver")
    body = {
        "entry_date": "2026-05-06",
        "reference": "TEST purchase",
        "cards": [{"description": "TEST card", "price_cents": 4699}],
        "cards_total_cents": 4699,
        "shipping_cents": 600,
        "sales_tax_cents": 282,
        "payment": {"method": "bank"},
        "post_now": True,
    }
    result = client.post("/api/bookkeeping/events/purchase", json=body, headers=headers).json()
    assert result["entry"]["status"] == "posted" and result["entry"]["total_cents"] == 5581
    assert result["cards"][0]["serial"] == "CL-000001"


def test_direct_sale_and_refund_over_http(client):
    headers = sign_in(client, "test-approver")
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": "TEST card", "price_cents": 1500}],
        "cards_total_cents": 1500,
        "payment": {"method": "bank"},
    }
    card_id = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"][0]["id"]
    sale_body = {
        "entry_date": "2026-12-15",
        "reference": "TEST direct",
        "cards": [{"card_id": card_id, "price_cents": 4000}],
        "payment_method": "paypal",
        "buyer_state": "MI",
        "shipping_cents": 500,
    }
    sale = client.post("/api/bookkeeping/events/direct-sale", json=sale_body, headers=headers).json()
    assert sale["tax_cents"] == 240 and sale["entry"]["total_cents"] == 4740 + 1500
    refund_body = {
        "entry_date": "2026-12-16",
        "refunds": [{"sale_item_id": sale["sale_item_ids"][0], "amount_cents": 4000}],
    }
    refund = client.post(f"/api/bookkeeping/events/sales/{sale['sale_id']}/refund", json=refund_body, headers=headers)
    assert refund.status_code == 200


def test_expense_and_mileage_over_http(client):
    headers = sign_in(client, "test-approver")
    expense = {
        "entry_date": "2026-12-15",
        "reference": "TEST supplies",
        "category": "shipping_supplies",
        "amount_cents": 2000,
        "payment": {"method": "bank"},
    }
    assert (
        client.post("/api/bookkeeping/events/expense", json=expense, headers=headers).json()["entry"]["total_cents"]
        == 2000
    )
    mileage = {
        "entry_date": "2026-12-31",
        "partner": "lucas",
        "trips": [{"trip_date": "2026-12-10", "miles": "10", "rate_cents_per_mile": "72.5"}],
    }
    assert (
        client.post("/api/bookkeeping/events/mileage", json=mileage, headers=headers).json()["entry"]["total_cents"]
        == 725
    )


def test_upload_ebay_payout_over_http(client, tmp_path):
    from test_ebay_payouts import CASE_1

    headers = sign_in(client, "test-approver")
    purchase = {
        "entry_date": "2026-11-01",
        "reference": "TEST stock",
        "cards": [{"description": "2023 TEST Rookie", "price_cents": 5000}],
        "cards_total_cents": 5000,
        "payment": {"method": "bank"},
        "post_now": True,
    }
    client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers)
    files = [("files", ("TEST payout.csv", CASE_1.encode(), "text/csv"))]
    (uploaded,) = client.post("/api/bookkeeping/uploads", files=files, headers=headers).json()
    (summary,) = uploaded["payouts"]
    assert uploaded["kind"] == "ebay_payout" and summary["status"] == "posted"
    assert any((tmp_path / "files" / "uploads").iterdir())
    payout = client.get(f"/api/bookkeeping/payouts/{summary['id']}", headers=headers).json()
    assert payout["lines"][0]["card"]["serial"] == "CL-000001"
    assert payout["lines"][0]["profit_cents"] == 5000 + 563 - 819 - 563 - 5000
    again = client.post("/api/bookkeeping/uploads", files=files, headers=headers)
    assert again.status_code == 400 and "already booked" in again.json()["detail"]
    other = client.post(
        "/api/bookkeeping/uploads", files=[("files", ("x.csv", b"a,b\n1,2\n", "text/csv"))], headers=headers
    )
    assert other.status_code == 400


def test_upload_form_refuses_a_file_of_another_kind(client):
    from test_ebay_payouts import CASE_1

    headers = sign_in(client, "test-approver")
    files = [("files", ("TEST payout.csv", CASE_1.encode(), "text/csv"))]
    response = client.post(
        "/api/bookkeeping/uploads", files=files, data={"expected_kind": "bank_statement"}, headers=headers
    )
    assert response.status_code == 400
    assert "is an eBay payout CSV, not a bank statement CSV" in response.json()["detail"]
    assert client.get("/api/bookkeeping/payouts", headers=headers).json() == []


BANK_STATEMENT = (
    '"Date","Description","Comments","Check Number","Amount","Balance"\n'
    '"12/16/2026","USPS TEST","","","-$6.00","$994.00"\n'
)
PAYPAL_STATEMENT = (
    "Date,Type,Status,Currency,Gross,Fee,Net,Transaction ID,Balance Impact\n"
    "12/16/2026,Mobile Payment,Completed,USD,50.00,-2.00,48.00,TEST1,Credit\n"
)
VENMO_STATEMENT = (
    "Transaction ID,Date,Time (UTC),Type,Status,Amount (total),Amount (net),Amount (fee)\n"
    "4000000000000000001,12/16/2026,18:00:00,Payment,Complete,+ $50.00,$48.95,$1.05\n"
)
PERSONAL_VENMO = (
    "Account Statement - (@test),,,\nAccount Activity,,,\n"
    ",ID,Datetime,Type,Status,Note,From,To,Amount (total)\n"
    ",4000000000000000001,2026-12-16T18:00:00,Payment,Complete,TEST,TEST,TEST,+ $50.00\n"
)


def upload_statement(client, headers, text, account_name):
    return client.post(
        "/api/bookkeeping/uploads",
        files=[("files", ("TEST.csv", text.encode(), "text/csv"))],
        data={"expected_kind": "bank_statement", "account_name": account_name},
        headers=headers,
    )


def test_a_statement_goes_to_the_account_it_is_for_or_is_refused(client):
    headers = sign_in(client, "test-approver")
    for text, account_name, reason in [
        (BANK_STATEMENT, "PayPal", "It belongs to JLJCARDLOT LLC"),
        (PAYPAL_STATEMENT, BANK, "It belongs to PayPal"),
        ("Date,Description,Amount\n12/16/2026,TEST,1.00\n", "PayPal", "CARDLOT doesn't know this file"),
        ("Date,Description,Amount\n12/16/2026,TEST,1.00\n", "Venmo", "CARDLOT doesn't know this file"),
        (BANK_STATEMENT, "Cash-on-Hand", "can't read Cash-on-Hand statements yet"),
        (VENMO_STATEMENT, BANK, "It belongs to Venmo"),
        (VENMO_STATEMENT, "PayPal", "It belongs to Venmo"),
        (PAYPAL_STATEMENT, "Venmo", "It belongs to PayPal"),
        (PERSONAL_VENMO, BANK, "This is a personal Venmo statement"),
        (PERSONAL_VENMO, "Venmo", "This is a personal Venmo statement"),
        ("Date,Description,Amount\n12/16/2026,TEST,1.00\n", BANK, "CARDLOT doesn't know this file"),
    ]:
        refused = upload_statement(client, headers, text, account_name)
        assert refused.status_code == 400 and reason in refused.json()["detail"]
    assert client.get("/api/bookkeeping/feed-lines", headers=headers).json() == []

    assert upload_statement(client, headers, BANK_STATEMENT, BANK).json()[0]["feed_lines_added"] == 1
    (line,) = client.get("/api/bookkeeping/feed-lines", headers=headers).json()
    assert line["account_id"] == account_ids(client, headers)[BANK]


def test_a_paypal_statement_lands_in_paypal_even_when_no_account_is_chosen(client):
    headers = sign_in(client, "test-approver")
    files = [("files", ("TEST.csv", PAYPAL_STATEMENT.encode(), "text/csv"))]
    (uploaded,) = client.post("/api/bookkeeping/uploads", files=files, headers=headers).json()
    assert uploaded["kind"] == "paypal_statement" and uploaded["feed_lines_added"] == 2
    lines = client.get("/api/bookkeeping/feed-lines", headers=headers).json()
    assert {line["account_name"] for line in lines} == {"PayPal"}


def test_bank_upload_and_reconcile_over_http(client):
    headers = sign_in(client, "test-approver")
    (uploaded,) = client.post(
        "/api/bookkeeping/uploads",
        files=[("files", ("bank.csv", BANK_STATEMENT.encode(), "text/csv"))],
        headers=headers,
    ).json()
    assert uploaded["kind"] == "bank_statement" and uploaded["feed_lines_added"] == 1
    assert client.get("/api/bookkeeping/summary", headers=headers).json()["feed_lines_unmatched"] == 1
    (line,) = client.get("/api/bookkeeping/feed-lines", params={"status": "unmatched"}, headers=headers).json()
    ids = account_ids(client, headers)
    body = {"account_id": ids["5300"], "description": "TEST postage", "save_rule_pattern": "USPS"}
    assert (
        client.post(f"/api/bookkeeping/feed-lines/{line['id']}/create", json=body, headers=headers).json()["status"]
        == "reconciled"
    )
    assert client.get("/api/bookkeeping/rules", headers=headers).json()[0]["pattern"] == "USPS"
    reconcile = client.get(f"/api/bookkeeping/accounts/{line['account_id']}/reconcile", headers=headers).json()
    assert reconcile["book_balance_cents"] == -600 and reconcile["unmatched_lines"] == []


def test_reports_and_close_over_http(client):
    headers = sign_in(client, "test-approver")
    params = {"date_from": "2026-12-01", "date_to": "2026-12-31"}
    pnl = client.get("/api/bookkeeping/reports/profit-and-loss", params=params, headers=headers)
    assert pnl.status_code == 200 and pnl.json()["rows"][-1]["label"] == "Net Income"
    csv_report = client.get(
        "/api/bookkeeping/reports/trial-balance", params={"as_of": "2026-12-31", "format": "csv"}, headers=headers
    )
    assert csv_report.headers["content-type"].startswith("text/csv") and "Trial Balance" in csv_report.text
    checks = client.get("/api/bookkeeping/periods/2026-12/close-checks", headers=headers).json()
    assert {check["key"] for check in checks} >= {"feeds_matched", "clearing_empty"}
    without_statement = client.post("/api/bookkeeping/periods/2026-12/lock", headers=headers)
    assert (
        without_statement.status_code == 400 and "agree with the bank statement" in without_statement.json()["detail"]
    )
    with session_scope(client.app.state.session_factory) as session:
        session.add(
            FeedLine(
                account_id=account_id(session, "JLJCARDLOT LLC"),
                line_date=date(2026, 11, 30),
                description="TEST statement",
                amount_cents=0,
                balance_cents=0,
                dedup_key="TEST",
            )
        )
    assert client.post("/api/bookkeeping/periods/2026-12/lock", headers=headers).json()["status"] == "locked"
    assert client.get("/api/bookkeeping/sales-tax/MI/2026-Q4", headers=headers).json()["tax_owed_cents"] == 0
    assert client.get("/api/bookkeeping/periods/2026-13/close-checks", headers=headers).status_code == 400
    package = client.get("/api/bookkeeping/year-end/2026/package", headers=headers)
    assert package.headers["content-type"] == "application/zip"
    assert "cardlot-year-end-2026.zip" in package.headers["content-disposition"]


def test_card_lookup_and_buying_show_cash_count(client):
    headers = sign_in(client, "test-approver")
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [
            {"description": "TEST Rookie", "price_cents": 1500},
            {"description": "TEST Base", "price_cents": 500},
        ],
        "cards_total_cents": 2000,
        "payment": {"method": "bank"},
    }
    client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers)
    card = client.get("/api/inventory/cards/by-serial/cl-000002", headers=headers).json()
    assert card["description"] == "TEST Base" and card["status"] == "hold"
    assert client.get("/api/inventory/cards/by-serial/CL-999999", headers=headers).status_code == 404
    found = client.get(
        "/api/inventory/cards", params={"status": ["hold", "listed"], "search": "rookie"}, headers=headers
    ).json()
    assert [c["serial"] for c in found] == ["CL-000001"]
    page = client.get("/api/inventory/cards", params={"limit": 1}, headers=headers)
    assert len(page.json()) == 1 and page.headers["X-Total-Count"] == "2"
    detail = client.get(f"/api/inventory/cards/{card['id']}", headers=headers).json()
    assert detail["purchase_date"] == "2026-12-01" and detail["times_shown"] == 0 and detail["location"] == ""
    assert client.get("/api/inventory/cards/999", headers=headers).status_code == 404
    count = {
        "entry_date": "2026-12-05",
        "reference": "TEST show",
        "expected_cash_cents": 66000,
        "counted_cash_cents": 65000,
    }
    short = client.post("/api/bookkeeping/events/show-cash-count", json=count, headers=headers).json()
    assert {line["account_code"] for line in short["entry"]["lines"]} == {"9000", "1280"}
    count["counted_cash_cents"] = 66000
    assert client.post("/api/bookkeeping/events/show-cash-count", json=count, headers=headers).json() is None


def test_contacts_add_find_and_edit(client):
    headers = sign_in(client, "test-approver")
    created = client.post(
        "/api/bookkeeping/contacts", headers=headers, json={"name": " TEST Card Shop ", "kind": "vendor", "state": "mi"}
    )
    assert created.status_code == 201
    contact = created.json()
    assert contact["name"] == "TEST Card Shop" and contact["state"] == "MI"
    client.post("/api/bookkeeping/contacts", headers=headers, json={"name": "TEST Buyer 100%", "kind": "buyer"})

    vendors = client.get("/api/bookkeeping/contacts?kind=vendor", headers=headers).json()
    assert [c["name"] for c in vendors] == ["TEST Card Shop"]
    assert [c["name"] for c in client.get("/api/bookkeeping/contacts?search=0%", headers=headers).json()] == [
        "TEST Buyer 100%"
    ]

    edited = client.put(
        f"/api/bookkeeping/contacts/{contact['id']}",
        headers=headers,
        json={"name": "TEST Card Shop", "kind": "vendor", "state": "OH", "accepts_resale_certificate": True},
    )
    assert edited.json()["state"] == "OH" and edited.json()["accepts_resale_certificate"]
    assert client.put("/api/bookkeeping/contacts/999", headers=headers, json={"name": "x"}).status_code == 404

    accountant = sign_in(client, "test-accountant")
    assert client.get("/api/bookkeeping/contacts", headers=accountant).status_code == 200
    assert client.post("/api/bookkeeping/contacts", headers=accountant, json={"name": "x"}).status_code == 403
