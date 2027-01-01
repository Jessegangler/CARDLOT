"""The purchases summary for the Performance tab: GET /api/performance/purchases."""

from conftest import sign_in

URL = "/api/performance/purchases"


def buy(
    client,
    headers,
    entry_date,
    cards,
    channel="none",
    vendor_id=None,
    post=True,
    shipping=0,
    tax=0,
    reference="TEST buy",
):
    body = {
        "entry_date": entry_date,
        "reference": reference,
        "cards": cards,
        "cards_total_cents": sum(card["price_cents"] for card in cards),
        "shipping_cents": shipping,
        "sales_tax_cents": tax,
        "payment": {"method": "bank"},
        "vendor_id": vendor_id,
        "channel": channel,
        "post_now": post,
    }
    response = client.post("/api/bookkeeping/events/purchase", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["entry"]


def test_purchases_are_summed_by_period_vendor_and_channel(client):
    headers = sign_in(client, "test-approver")
    vendor = client.post(
        "/api/bookkeeping/contacts", json={"name": "TEST Card Shop", "kind": "vendor"}, headers=headers
    )
    shop = vendor.json()["id"]
    lot = [{"description": "TEST commons", "price_cents": 2000, "group_count": 50}]
    buy(client, headers, "2026-10-03", [{"description": "TEST Rookie", "price_cents": 1500}], "ebay", shipping=400)
    buy(
        client,
        headers,
        "2026-10-20",
        lot + [{"description": "TEST Auto", "price_cents": 3000}],
        "in_person",
        shop,
        tax=300,
    )
    buy(client, headers, "2026-10-25", [{"description": "TEST Relic", "price_cents": 1000}], "in_person", shop)
    buy(client, headers, "2026-11-02", [{"description": "TEST Draft", "price_cents": 9900}], "ebay", post=False)
    reversed_entry = buy(client, headers, "2026-11-05", [{"description": "TEST Mistake", "price_cents": 700}], "ebay")
    reverse = client.post(
        f"/api/bookkeeping/entries/{reversed_entry['id']}/reverse",
        json={"reversal_date": "2026-11-05"},
        headers=headers,
    )
    assert reverse.status_code == 200

    rows = client.get(URL, params={"date_from": "2026-10-01", "date_to": "2026-12-31"}, headers=headers).json()
    assert rows == [
        {
            "period": "2026-10",
            "vendor_id": None,
            "vendor": "",
            "channel": "ebay",
            "purchases": 1,
            "cards": 1,
            "cards_cents": 1500,
            "shipping_cents": 400,
            "sales_tax_cents": 0,
            "total_cents": 1900,
        },
        {
            "period": "2026-10",
            "vendor_id": shop,
            "vendor": "TEST Card Shop",
            "channel": "in_person",
            "purchases": 2,
            "cards": 52,
            "cards_cents": 6000,
            "shipping_cents": 0,
            "sales_tax_cents": 300,
            "total_cents": 6300,
        },
    ]
    by_quarter = client.get(
        URL, params={"date_from": "2026-01-01", "date_to": "2026-12-31", "period": "quarter"}, headers=headers
    ).json()
    assert [(row["period"], row["total_cents"]) for row in by_quarter] == [("2026-Q4", 1900), ("2026-Q4", 6300)]


def test_bad_range_is_refused_and_the_accountant_can_read(client):
    headers = sign_in(client, "test-accountant")
    assert client.get(URL, params={"date_from": "2026-12-01", "date_to": "2026-12-31"}, headers=headers).json() == []
    backwards = client.get(URL, params={"date_from": "2026-12-31", "date_to": "2026-12-01"}, headers=headers)
    assert backwards.status_code == 400


def test_a_vendor_typed_on_the_purchase_screen_shows_by_name(client):
    headers = sign_in(client, "test-approver")
    for reference in ("Purchase from TEST Table 9", "Purchase from test table 9"):
        buy(client, headers, "2026-12-01", [{"description": "TEST card", "price_cents": 100}], reference=reference)
    rows = client.get(URL, params={"date_from": "2026-12-01", "date_to": "2026-12-31"}, headers=headers).json()
    assert [(row["vendor"], row["purchases"]) for row in rows] == [("TEST Table 9", 2)]
