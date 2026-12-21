"""Vendor and buyer suggestions: GET /api/names/suggestions."""

from conftest import sign_in


def expense(client, headers, reference):
    body = {
        "entry_date": "2026-12-01",
        "reference": reference,
        "category": "shipping_supplies",
        "amount_cents": 500,
        "payment": {"method": "bank"},
    }
    assert client.post("/api/bookkeeping/events/expense", json=body, headers=headers).status_code == 200


def add_contact(client, headers, name, kind):
    body = {"name": name, "kind": kind}
    assert client.post("/api/bookkeeping/contacts", json=body, headers=headers).status_code == 201


def suggested(client, headers, search, kind="vendor"):
    found = client.get("/api/names/suggestions", params={"kind": kind, "search": search}, headers=headers)
    assert found.status_code == 200
    return [(row["name"], row["times_used"]) for row in found.json()]


def test_vendors_come_from_the_forms_and_the_contacts_best_match_first(client):
    headers = sign_in(client, "test-approver")
    for reference in (
        "Purchase from TEST Pastime",
        "Trade at TEST Pastime",
        "Expense: test pastime",
        "Expense: TEST Amazon",
        "Expense: Mypastime TEST",
        "Expense: Pastor TEST",
        "Expense",
        "Paste the receipt",
    ):
        expense(client, headers, reference)
    add_contact(client, headers, "Pastel TEST", "vendor")
    add_contact(client, headers, "Pasta Buyer TEST", "buyer")

    pastel, pastor, pastime, inside = ("Pastel TEST", 0), ("Pastor TEST", 1), ("TEST Pastime", 3), ("Mypastime TEST", 1)
    assert suggested(client, headers, "past") == [pastor, pastel, pastime, inside]
    assert suggested(client, headers, " PASTI ") == [pastime, inside]
    # The words around the name in the reference are not part of it.
    assert suggested(client, headers, "purchase") == []


def test_buyers_are_kept_apart_from_vendors(client):
    headers = sign_in(client, "test-approver")
    for reference in ("Direct sale to TEST Sam", "Cash sale to TEST Sam", "Purchase from TEST Samuel"):
        expense(client, headers, reference)
    add_contact(client, headers, "TEST Sammy", "other")
    assert suggested(client, headers, "sam", kind="buyer") == [("TEST Sam", 2), ("TEST Sammy", 0)]


def test_odd_input(client):
    headers = sign_in(client, "test-approver")
    for number in range(10):
        expense(client, headers, f"Expense: TEST Shop {number}")
    assert len(suggested(client, headers, "shop")) == 8
    for search in ("", "  ", "%", "_", "zzz"):
        assert suggested(client, headers, search) == []
    unknown = client.get("/api/names/suggestions", params={"kind": "year", "search": "2017"}, headers=headers)
    assert unknown.status_code == 422
