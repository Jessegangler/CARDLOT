"""The first start of a new business (#441): four pages, and a list that goes by what is really there."""

import pytest
from conftest import sign_in
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from cardlot.db import init_db
from cardlot.errors import BookkeepingError
from cardlot.models import Account, BusinessProfile, Card, CardStatus, Owner, OwnerShare, Role, User
from cardlot.services import first_start, owners

FIRST = "/api/first-start"
ABOUT_US = {"legal_name": "Made-up Cards", "state": "OH", "legal_structure": "individual", "time_zone": "eastern"}


def steps_of(answer) -> dict:
    return {step["key"]: step for step in answer.json()["steps"]}


def through_the_pages(client, owner, came_from="spreadsheet"):
    assert client.put("/api/business", headers=owner, json=ABOUT_US).status_code == 200
    whole = client.get("/api/business/owners/shares", headers=owner).json()["whole"]
    shares = {"from_day": None, "shares": [{"owner_id": None, "name": "Pat", "share": whole}]}
    assert client.put("/api/business/owners/shares", headers=owner, json=shares).status_code == 200
    if came_from:
        client.put(f"{FIRST}/came-from", headers=owner, json={"came_from": came_from})
    return client.put(f"{FIRST}/page", headers=owner, json={"page": 5})


def test_the_first_two_pages_have_to_be_answered_and_the_rest_can_be_skipped(client):
    owner = sign_in(client, "test-approver")
    assert client.get("/api/business", headers=owner).json()["first_start"] == "pages"
    refused = client.put(f"{FIRST}/page", headers=owner, json={"page": 2})
    assert refused.status_code == 400 and "the name of your business" in refused.json()["detail"]
    client.put("/api/business", headers=owner, json=ABOUT_US)
    assert client.put(f"{FIRST}/page", headers=owner, json={"page": 2}).json()["page"] == 2
    assert client.get(FIRST, headers=owner).json()["page"] == 2  # where they come back to

    assert through_the_pages(client, owner, came_from="").json()["show"] == "list"


def test_a_name_typed_wrong_on_the_second_page_leaves_no_owner_behind(client):
    owner = sign_in(client, "test-approver")
    shares = "/api/business/owners/shares"
    whole = client.get(shares, headers=owner).json()["whole"]
    with client.app.state.session_factory() as session:
        session.query(Account).delete()  # as in a new business
        session.query(OwnerShare).delete()
        session.query(Owner).delete()
        session.commit()
    me = client.get("/api/auth/me", headers=owner).json()["id"]
    for name in ("Patt", "Pat"):  # Next, Back, and Next again
        body = {"from_day": None, "shares": [{"owner_id": None, "name": name, "share": whole}]}
        assert client.put(shares, headers=owner, json=body).status_code == 200
        (saved,) = client.get("/api/business/owners", headers=owner).json()
        assert (saved["name"], saved["user_id"]) == (name, None)
        linked = client.put(f"/api/business/owners/{saved['id']}", headers=owner, json={"name": name, "user_id": me})
        assert linked.status_code == 200


def test_what_isnt_ticked_is_hidden_and_what_wasnt_asked_stays(client):
    owner = sign_in(client, "test-approver")
    assert client.get(FIRST, headers=owner).json()["used"] == []
    body = {"used": ["whatnot", "workers"], "sells_sports": False, "other_cards": ["Pokémon"]}
    answer = client.put(f"{FIRST}/what-we-do", headers=owner, json=body)
    assert answer.json()["used"] == ["whatnot", "workers"]
    business = client.get("/api/business", headers=owner).json()
    assert sorted(business["features_off"]) == ["consignment", "direct", "ebay", "grading", "in_person", "youtube"]
    assert business["sports"]["added"] == ["Pokémon"] and "Baseball" in business["sports"]["hidden"]
    assert "ebay" not in steps_of(answer)
    nothing = {"used": [], "sells_sports": False, "other_cards": []}
    assert client.put(f"{FIRST}/what-we-do", headers=owner, json=nothing).status_code == 400


def test_the_list_goes_by_what_is_there(client):
    owner = sign_in(client, "test-approver")
    before = steps_of(client.get(FIRST, headers=owner))
    assert not before["cards"]["is_done"] and not before["sale"]["is_done"]
    with client.app.state.session_factory() as session:
        session.add(Card(serial="CL-9001", description="Made-up card", cost_cents=100, status=CardStatus.HOLD))
        session.commit()
    assert steps_of(client.get(FIRST, headers=owner))["cards"]["is_done"]

    later = client.put(f"{FIRST}/steps/bank", headers=owner, json={"put": "later"})
    assert steps_of(later)["bank"] == {"key": "bank", "is_done": False, "put": "later"}
    assert client.put(f"{FIRST}/steps/taxes", headers=owner, json={"put": "later"}).status_code == 404


def test_closing_the_list_keeps_it_for_settings(client):
    owner = sign_in(client, "test-approver")
    assert client.post(f"{FIRST}/close", headers=owner).status_code == 400  # the pages come first
    through_the_pages(client, owner)
    assert client.post(f"{FIRST}/close", headers=owner).json()["show"] == "closed"
    assert client.get("/api/business", headers=owner).json()["first_start"] == "closed"


def test_only_who_may_change_the_business_sets_it_up(client):
    other = sign_in(client, "test-accountant")
    assert client.get(FIRST, headers=other).status_code == 403
    assert client.put(f"{FIRST}/page", headers=other, json={"page": 1}).status_code == 403


def test_a_new_business_gets_its_accounts_but_one_from_xero_brings_its_own(tmp_path):
    for came_from, gets_accounts in (("nothing", True), ("xero", False)):
        engine = create_engine(f"sqlite:///{tmp_path / came_from}.db")
        init_db(engine)
        with Session(engine) as session:
            user = _business_without_owners(session)
            with pytest.raises(BookkeepingError, match="who owns"):
                first_start.go_to(session, user, 3)
            everything = [owners.NewShare(owner_id=None, name="Pat", share=owners.WHOLE)]
            owners.save_change(session, user, owners.SINCE_THE_START, everything)
            first_start.save_came_from(session, user, came_from)
            first_start.go_to(session, user, 5)
            assert (session.query(Account).count() > 0) == gets_accounts


def _business_without_owners(session) -> User:
    user = User(username="pat", display_name="Pat", role=Role.APPROVER)
    profile = BusinessProfile(id=1, legal_name="Made-up Cards", state="OH", legal_structure="llc")
    session.add_all([user, profile])
    session.flush()
    return user


def test_a_cardlot_that_was_there_already_never_shows_it(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'old'}.db")
    init_db(engine)
    with engine.begin() as connection:
        connection.execute(text("DELETE FROM business_choices"))  # as every one from before this has it
    init_db(engine)
    with Session(engine) as session:
        assert first_start.shown(session) == ""
