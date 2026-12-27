"""#227 step 2: a listing and a price check use the card's saved details first, and its title only where they are
blank. Made-up cards only."""

from datetime import date, timedelta

import pytest
from conftest import sign_in
from test_sabo import FakeEbay, add_card, add_photo, app_client, check, connect, list_it

from cardlot.ebay import CONNECTION_FAILED, EbayError
from cardlot.models import Card, CardStatus, Channel, EbayRequiredDetails, utcnow
from cardlot.services.card_details import GradeNotClear, listing_facts, price_facts, saved_grade
from cardlot.services.card_match import Grade

PLAIN_TITLE = "TEST card for the box"


@pytest.fixture
def ebay():
    return FakeEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    client.headers = sign_in(client, "test-approver")
    return client


def card(title=PLAIN_TITLE, **fields):
    return Card(serial="CL-000001", description=title, **{**BLANK, **fields})


BLANK = {
    "kind": "sports",
    "player": "",
    "year": "",
    "card_number": "",
    "team": "",
    "manufacturer": "",
    "set_name": "",
    "insert_name": "",
    "variation": "",
    "print_run": "",
    "is_rookie": False,
    "is_autographed": False,
    "grader": "",
    "grade": "",
    "cert_number": "",
}


def test_a_saved_detail_comes_before_the_title():
    facts = listing_facts(card("2025 TEST Chrome - Sam Testman #139", player="Sam Q. Testman", year="2024"))
    assert (facts.player, facts.year, facts.card_number) == ("Sam Q. Testman", "2024", "139")


def test_a_blank_detail_falls_back_to_the_title_and_nothing_is_guessed():
    facts = listing_facts(card("2025 TEST Chrome - Sam Testman #139 RC Auto"))
    assert (facts.player, facts.year, facts.card_number) == ("Sam Testman", "2025", "139")
    assert facts.is_rookie and facts.is_autographed and facts.grade is None
    assert (facts.team, facts.manufacturer, facts.set_name, facts.cert_number) == ("", "", "", "")
    nothing = listing_facts(card())
    assert (nothing.player, nothing.year, nothing.card_number, nothing.is_rookie) == ("", "", "", False)


def test_a_saved_card_number_loses_its_hash():
    assert listing_facts(card(card_number=" #BCP-12 ")).card_number == "BCP-12"


@pytest.mark.parametrize(
    ("grader", "grade", "expected"),
    [
        ("PSA", "10", Grade("PSA", "10")),
        ("PSA", "10.0", Grade("PSA", "10")),
        ("Beckett", "9.5", Grade("BGS", "9.5")),
        ("SGC", "9", Grade("SGC", "9")),
        ("CGC", "8.5", Grade("CGC", "8.5")),
        ("PSA", "1", Grade("PSA", "1")),
        ("", "", None),
    ],
)
def test_every_grader_choice(grader, grade, expected):
    assert saved_grade(card(grader=grader, grade=grade)) == expected


@pytest.mark.parametrize(
    ("grader", "grade", "words"),
    [
        ("Other", "10", "no choice for the grading company"),
        ("PSA", "", "fill in both"),
        ("", "9", "fill in both"),
        ("PSA", "10.5", "takes no grade"),
        ("PSA", "Gem Mint", "takes no grade"),
        ("PSA", "0", "takes no grade"),
    ],
)
def test_a_grade_ebay_cannot_be_told_is_refused(grader, grade, words):
    with pytest.raises(GradeNotClear, match=words):
        saved_grade(card(grader=grader, grade=grade))


def test_the_cert_number_goes_only_with_a_saved_grade():
    assert listing_facts(card(grader="PSA", grade="10", cert_number="00000001")).cert_number == "00000001"
    assert listing_facts(card("PSA 10 TEST card", cert_number="00000001")).cert_number == ""


def test_a_vague_title_with_saved_details_can_be_priced():
    assert not price_facts(card("Sam Testman")).clear_enough
    facts = price_facts(card("Card", player="Sam Testman", year="2025-26", card_number="#139", print_run="20/25"))
    assert facts.clear_enough
    assert (facts.year, facts.number, facts.print_run) == ("2025", "139", "25")
    assert facts.identity == {"sam", "testman"}


def test_the_saved_player_is_not_added_to_a_title_that_names_one_already():
    facts = price_facts(card("2025 TEST - Sam Testman #1", player="Sam Testman Jr."))
    assert facts.identity == {"test", "sam", "testman"}


def test_an_unclear_saved_grade_does_not_stop_a_price_check():
    assert price_facts(card("PSA 9 2025 TEST - Sam Testman #1", grader="Other", grade="9")).grade == Grade("PSA", "9")


def test_a_psa_10_whose_title_says_nothing_of_grading_is_listed_as_graded(client, ebay):
    connect(client)
    card_id = add_card(
        client,
        "2025 TEST Chrome - Sam Testman #139",
        grader="PSA",
        grade="10",
        cert_number="00000001",
        team="TEST Team",
        manufacturer="TEST Maker",
        set_name="TEST Chrome",
        variation="Gold",
    )
    add_photo(client, card_id)
    assert list_it(client, card_id).status_code == 201
    item = ebay.items["CL-000001"]
    assert item["condition"] == "LIKE_NEW"
    assert item["conditionDescriptors"] == [
        {"name": "27501", "values": ["275010"]},
        {"name": "27502", "values": ["275020"]},
        {"name": "27503", "additionalInfo": "00000001"},
    ]
    aspects = item["product"]["aspects"]
    assert aspects["Graded"] == ["Yes"] and aspects["Team"] == ["TEST Team"]
    assert (aspects["Manufacturer"], aspects["Set"], aspects["Parallel/Variety"]) == (
        ["TEST Maker"],
        ["TEST Chrome"],
        ["Gold"],
    )


def test_a_grade_ebay_cannot_be_told_is_refused_before_anything_is_sent(client, ebay):
    connect(client)
    card_id = add_card(client, grader="Other", grade="10")
    add_photo(client, card_id)
    refused = list_it(client, card_id)
    assert refused.status_code == 400 and "grading company" in refused.json()["detail"]
    assert ebay.items == {} and ebay.offers == []


def test_a_card_with_a_vague_title_but_saved_details_gets_a_price_check(client):
    add_card(
        client,
        "2025 TEST Sam Testman #139",
        status=CardStatus.SOLD,
        sold_channel=Channel.WHATNOT,
        sheet_sold_date=date.today() - timedelta(days=3),
        sheet_sold_price_cents=2000,
    )
    card_id = add_card(client, "Sam Testman", year="2025", card_number="139")
    [result] = check(client, card_id)["checks"]
    assert not result["title_too_vague"] and result["own_sale"]["price_cents"] == 2000


def preview(client, card_id):
    response = client.get(f"/api/sabo/cards/{card_id}/listing-preview")
    assert response.status_code == 200, response.text
    return response.json()


def test_the_preview_shows_what_would_go_to_ebay_and_sends_nothing(client, ebay):
    card_id = add_card(client, "2025 TEST Chrome - Sam Testman #139 (128000000000)", grader="Beckett", grade="9.5")
    shown = preview(client, card_id)
    assert shown["title"] == "2025 TEST Chrome - Sam Testman #139" and not shown["title_was_cut"]
    assert (shown["graded"], shown["grader"], shown["grade"]) == (True, "BGS", "9.5")
    assert shown["details"]["Player/Athlete"] == "Sam Testman" and shown["details"]["Graded"] == "Yes"
    assert shown["category_id"] == "261328" and shown["photos"] == []
    assert shown["missing"] == [
        "Finish connecting eBay first.",
        "Add a photo of the front first: eBay needs at least one.",
    ]
    assert ebay.items == {} and ebay.offers == []


def test_the_preview_and_the_listing_name_the_same_problems(client):
    connect(client)
    card_id = add_card(client, grader="Other", grade="10")
    add_photo(client, card_id)
    [problem] = preview(client, card_id)["missing"]
    assert "grading company" in problem
    assert list_it(client, card_id).json()["detail"] == problem


def test_a_ready_card_has_nothing_missing(client):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    assert preview(client, card_id)["missing"] == []
    assert preview(client, card_id)["photos"] == ["front"]


@pytest.mark.parametrize(
    ("saved", "shown"),
    [
        ("Gem Mint", "near_mint_or_better"),
        ("Mint", "near_mint_or_better"),
        ("Near Mint", "near_mint_or_better"),
        ("Excellent", "excellent"),
        ("Good", ""),
        ("Poor / damaged", "poor"),
        ("", ""),
    ],
)
def test_every_condition_choice(client, saved, shown):
    assert preview(client, add_card(client, condition=saved))["condition"] == shown


def test_a_graded_card_has_no_condition_to_pick(client):
    assert preview(client, add_card(client, condition="Mint", grader="PSA", grade="10"))["condition"] == ""


def test_one_listing_can_use_another_of_the_sellers_shipping_policies(client, ebay):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    refused = list_it(client, card_id, shipping_policy_id="TEST-not-ours")
    assert refused.status_code == 400 and "isn't one of yours" in refused.json()["detail"]
    assert ebay.items == {} and ebay.offers == []

    assert list_it(client, card_id, shipping_policy_id="TEST-fulfillment").status_code == 201
    assert ebay.offers[0]["listingPolicies"]["fulfillmentPolicyId"] == "TEST-fulfillment"


def test_the_usual_shipping_policy_stays_the_default(client, ebay):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    assert list_it(client, card_id).status_code == 201
    assert ebay.offers[0]["listingPolicies"]["fulfillmentPolicyId"] == "TEST-ship"


def test_ebays_required_details_are_named_with_where_to_fill_them_in(client, ebay):
    ebay.required = ["Sport", "Player/Athlete", "Graded", "TEST Type"]
    shown = preview(client, add_card(client, "TEST box card"))
    assert shown["required"] == ebay.required and shown["required_known"]
    assert 'eBay needs "Sport": fill in Sport on Card details.' in shown["missing"]
    assert 'eBay needs "Player/Athlete": fill in Player on Card details.' in shown["missing"]
    assert 'eBay needs "TEST Type", and Card details has no box for it yet.' in shown["missing"]
    assert not any('"Graded"' in problem for problem in shown["missing"])

    filled = preview(client, add_card(client, "TEST box card", sport="Baseball", player="Sam Testman"))
    assert not any("Sport" in problem or "Player" in problem for problem in filled["missing"])


def test_the_required_details_are_kept_for_a_day_and_used_when_ebay_cant_be_reached(client, ebay):
    card_id = add_card(client)
    ebay.required = EbayError(CONNECTION_FAILED, "TEST down")
    assert preview(client, card_id)["required_known"] is False

    ebay.required = ["TEST Type"]
    preview(client, card_id)
    preview(client, card_id)
    assert ebay.required_asked == 2  # once while down, once to fill the list; then it's kept

    with client.app.state.session_factory() as session:
        saved = session.query(EbayRequiredDetails).one()
        saved.fetched_at = utcnow() - timedelta(days=2)
        session.commit()
    ebay.required = EbayError(CONNECTION_FAILED, "TEST down")
    shown = preview(client, card_id)
    assert shown["required"] == ["TEST Type"] and shown["required_known"]


def test_a_listing_is_refused_when_ebay_requires_a_detail_left_blank(client, ebay):
    connect(client)
    ebay.required = ["Sport"]
    card_id = add_card(client)
    add_photo(client, card_id)
    refused = list_it(client, card_id)
    assert refused.status_code == 400 and 'eBay needs "Sport"' in refused.json()["detail"]
    assert ebay.items == {}


def test_a_form_can_ask_what_ebay_requires_before_the_card_is_saved(client, ebay):
    ebay.required = ["Sport", "TEST Type"]
    assert client.get("/api/sabo/ebay/required-details").json() == {"required": ["Sport", "TEST Type"]}
