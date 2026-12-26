"""eBay with several businesses on one server (#444): real businesses and front desk, a stand-in for eBay. Made-up
sellers only."""

from argparse import Namespace

import pytest
from sqlalchemy import select
from test_closed_ebay_accounts import FakeEbay as KeysOfEbay
from test_closed_ebay_accounts import FakeReceiver, signed
from test_front_desk import ADDRESS, PAT, SAM, desk, two  # noqa: F401 (fixtures)

from cardlot.db import session_scope
from cardlot.ebay import EBAY_OFF, EbayClient, EbayError
from cardlot.ebay_limits import LISTING_SEARCH
from cardlot.errors import BookkeepingError
from cardlot.front_desk.__main__ import run
from cardlot.front_desk.ebay_for_all import EbayForAll
from cardlot.models import AuditLog, EbayConnection

SELLERS = {1: "TEST-seller-1", 2: "TEST-seller-2"}


class Ebay(EbayClient):
    """Everyone's sign-in is their own. The limits are the real ones."""

    def __init__(self):
        super().__init__("TEST-id", "TEST-secret", "TEST-name", "production")
        self.limits.share()
        self.notice_key = KeysOfEbay().notice_key

    def exchange_code(self, code):
        return f"refresh of {code}"

    def seller_token(self, refresh_token, _scopes=()):
        return refresh_token

    def signed_in_user(self, refresh_token):
        return refresh_token.removeprefix("refresh of ")


@pytest.fixture
def ebays(two):  # noqa: F811
    for app in two.server.apps.values():
        app.state.ebay = Ebay()
    return {number: app.state.ebay for number, app in two.server.apps.items()}


@pytest.fixture
def for_all(two, ebays):  # noqa: F811
    return EbayForAll(two.app.state.businesses, two.server, FakeReceiver())


def start(browser):
    answer = browser.post("/api/sabo/ebay/sign-in", json={})
    assert answer.status_code == 200, answer.text
    return answer.json()["url"].split("state=")[1].split("&")[0]


def finish(browser, state, seller):
    address = f"{ADDRESS}/ebay-connected?state={state}&code={seller}"
    return browser.post("/api/sabo/ebay/finish", json={"address": address})


def connected(desk, number):  # noqa: F811
    with session_scope(desk.server.apps[number].state.session_factory) as session:
        return list(session.scalars(select(EbayConnection.ebay_user_id)))


@pytest.fixture
def both(two, ebays):  # noqa: F811
    """Both sellers are on eBay's page at the same moment."""
    sam, pat = two.sign_in(SAM), two.sign_in(PAT)
    sams, pats = start(sam), start(pat)
    assert finish(sam, pats, SELLERS[2]).status_code == 400  # someone else's way back connects nothing
    assert finish(pat, pats, SELLERS[2]).status_code == 200
    assert finish(sam, sams, SELLERS[1]).status_code == 200
    return two


def test_two_sellers_who_connect_at_once_each_get_their_own_account(both):
    assert {number: connected(both, number) for number in SELLERS} == {number: [who] for number, who in SELLERS.items()}


def test_a_closed_account_goes_from_its_own_business_only(both, for_all):
    receiver = for_all._receiver
    receiver.add(*signed(SELLERS[1]))
    receiver.add(*signed("TEST-stranger"))
    both.server.fails = ["ebay-notices"]
    for_all.hand_over_notices()
    assert len(receiver.notices) == 2  # nobody looked yet, so they stay
    both.server.fails = ""
    for_all.hand_over_notices()
    assert (connected(both, 1), connected(both, 2), receiver.notices) == ([], [SELLERS[2]], {})


def test_one_business_using_its_calls_up_leaves_the_others_theirs(ebays, for_all):
    for_all.share_calls()
    busy, quiet = ebays[1].limits, ebays[2].limits
    while busy.before_call(LISTING_SEARCH) is None:
        pass
    for_all.share_calls()
    assert busy.before_call(LISTING_SEARCH) and quiet.before_call(LISTING_SEARCH) is None
    busy.slow_down("/sell/analytics/v1/traffic_report", None)
    for_all.share_calls()
    for_all.share_calls()
    assert "slow down" in quiet.before_call("/sell/analytics/v1/traffic_report")


def test_cutting_one_business_off_from_ebay(two, ebays, for_all):  # noqa: F811
    for_all.share_calls()

    def switch(command, number=1):
        return run(
            Namespace(command=command, number=number),
            two.session_factory,
            two.app.state.businesses,
            two.server,
            ADDRESS,
        )

    assert switch("ebay-off") == "eBay is off for business 1."
    with pytest.raises(EbayError, match="switched off for this business") as refused:
        ebays[1].offers_for("TEST-token", "TEST-sku")
    assert refused.value.code == EBAY_OFF
    assert ebays[2].limits.before_call(LISTING_SEARCH) is None
    for_all.share_calls()
    assert ebays[1].limits.switched_off and not ebays[2].limits.switched_off
    two.server.fails = ["ebay-switch"]
    assert "hears it within a minute" in switch("ebay-on")
    for_all.share_calls()
    assert ebays[1].limits.before_call(LISTING_SEARCH) is None
    with session_scope(two.server.apps[1].state.session_factory) as session:
        said = session.scalars(select(AuditLog.action).where(AuditLog.action.like("ebay.switched%")))
        assert list(said) == ["ebay.switched_off", "ebay.switched_on"]
    with pytest.raises(BookkeepingError, match="no business 9"):
        switch("ebay-off", 9)
