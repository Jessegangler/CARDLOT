"""#437: every route is named in the one list of permissions, and only who may gets through."""

from __future__ import annotations

import re

import pytest
from conftest import THIS_PC
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from cardlot import deps
from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.models import Role, User
from cardlot.permissions import READY_MADE, ROUTE_PERMISSIONS, WORDS, Permission
from cardlot.services.auth import _start_session

# The table of #437, one line per permission: approver (its Owner), partner, accountant, manager, seller, lister and
# helper. "asks" in the table is a permission of its own here, for who can't do it without a yes.
TABLE = """
                       app par acc man sel lis hel
    own                 x   x   x   x   x   x   x
    see_team            x   x   x   x   x   x   x
    team                x   x   -   x   x   x   -
    see_cards           x   x   x   x   x   x   x
    see_cost            x   x   x   x   -   -   -
    edit_cards          x   x   -   x   -   x   -
    sell                x   x   -   x   x   -   -
    sell_below_lowest   x   x   -   x   -   -   -
    ask_below_lowest    x   -   -   -   x   -   -
    refund              x   x   -   x   -   -   -
    list_on_ebay        x   x   -   x   -   x   -
    bulk_change         x   x   -   x   -   -   -
    import_cards        x   -   -   -   -   -   -
    buy                 x   x   -   x   -   -   -
    goals               x   x   -   x   -   -   -
    see_books           x   x   x   -   -   -   -
    see_owners          x   x   x   -   -   -   -
    keep_books          x   x   -   -   -   -   -
    set_up_books        x   -   -   -   -   -   -
    post                x   -   -   -   -   -   -
    see_mileage         x   x   x   x   x   x   -
    log_own             x   x   -   x   x   x   -
    export              x   x   x   x   -   -   -
    tax_documents       x   x   x   -   -   -   -
    documents           x   x   -   -   -   -   -
    connect             x   -   -   -   -   -   -
    people              x   -   -   -   -   -   -
    business            x   -   -   -   -   -   -
    update              x   x   -   -   -   -   -
    account             x   -   -   -   -   -   -
"""
ROLES = (Role.APPROVER, Role.PARTNER, Role.ACCOUNTANT, Role.MANAGER, Role.SELLER, Role.LISTER, Role.HELPER)
MAY = {
    (role, Permission(line.split()[0])): mark == "x"
    for line in TABLE.strip().splitlines()[1:]
    for role, mark in zip(ROLES, line.split()[1:], strict=True)
}

# What the three roles from before #437 could do: recorded by sending every route, as each of them, to CARDLOT as it
# was before permissions counted. Everything that isn't named here was for the approver and the partner, and reading
# was for all three. A new route that only the approver may use is added to this list. Asking for a yes is in it too: the
# partner never needs one.
APPROVER_ONLY = """
    POST /connections/ebay-notices
    POST /connections/ebay/app-id
    POST /connections/ebay/cert-id
    POST /connections/ebay/redirect-name
    DELETE /connections/ebay/keys
    DELETE /connections/ebay
    POST /connections/bank/client-id
    POST /connections/bank/secret
    DELETE /connections/bank/keys
    POST /connections/whatnot/key
    DELETE /connections/whatnot
    POST /connections/youtube/key
    POST /connections/youtube/channel
    DELETE /connections/youtube
    POST /papers/agree
    GET /papers/agreements
    PATCH /users/{user_id}
    GET /first-start
    PUT /first-start/page
    PUT /first-start/what-we-do
    PUT /first-start/came-from
    PUT /first-start/steps/{key}
    POST /first-start/close
    POST /first-start/look-around
    PUT /business
    GET /home/roles
    PUT /home/roles/{role_key}
    DELETE /home/roles/{role_key}
    PUT /business/logo
    DELETE /business/logo
    PUT /business/sign-in-page
    PUT /business/bundle-box
    GET /business/ebay-listing-text
    PUT /business/ebay-listing-text
    PUT /business/sports
    PUT /business/kinds
    GET /business/folders
    POST /business/folders
    PATCH /business/folders
    PUT /business/home-links
    PUT /business/usual-fees
    POST /business/selling-places
    PUT /business/selling-places/{place_id}
    PUT /business/selling-places/{place_id}/on
    PUT /business/price-groups
    PUT /business/main-color
    PUT /business/sales-tax
    GET /business/features
    PUT /business/features/{key}
    PUT /performance/owners/who-sees
    PUT /performance/owners/log-hours
    POST /bookkeeping/accounts/recommended
    PUT /bookkeeping/accounts/uses
    POST /bookkeeping/accounts
    PUT /bookkeeping/accounts/{account_id}
    POST /bookkeeping/accounts/archive
    POST /bookkeeping/accounts/restore
    POST /bookkeeping/accounts/delete
    POST /bookkeeping/accounts/tax-rate
    POST /bookkeeping/accounts/import
    GET /bookkeeping/expense-kinds/accounts
    POST /bookkeeping/expense-kinds
    PATCH /bookkeeping/expense-kinds/{key}
    POST /bookkeeping/starting-balances
    POST /bookkeeping/starting-balances/preview
    POST /bookkeeping/starting-balances/undo
    POST /bookkeeping/quickbooks-history
    POST /bookkeeping/quickbooks-history/preview
    POST /note-subjects
    PUT /note-subjects/order
    PATCH /note-subjects/{subject_id}
    PUT /show-jobs
    POST /bookkeeping/entries
    PUT /bookkeeping/entries/{entry_id}
    POST /bookkeeping/entries/{entry_id}/post
    POST /bookkeeping/entries/{entry_id}/reverse
    POST /bookkeeping/events/draw
    POST /bookkeeping/payout-batch/review
    POST /bookkeeping/payout-batch/approve
    POST /bookkeeping/feed-lines/{line_id}/payout-file
    POST /bookkeeping/payouts/{payout_id}/approve
    POST /bookkeeping/feed-lines/{line_id}/match
    POST /bookkeeping/feed-lines/{line_id}/create
    POST /bookkeeping/feed-lines/{line_id}/create-split
    POST /bookkeeping/feed-lines/approve-matched
    POST /bookkeeping/rules
    PUT /bookkeeping/rules/{rule_id}
    DELETE /bookkeeping/rules/{rule_id}
    POST /bookkeeping/bank-connections/link
    POST /bookkeeping/bank-connections/finish
    POST /bookkeeping/bank-connections/{connection_id}/bank-account
    DELETE /bookkeeping/bank-connections/{connection_id}
    POST /bookkeeping/periods/{month}/lock
    POST /bookkeeping/periods/{month}/unlock
    POST /bookkeeping/sales-tax/{state}/{period}/payment
    POST /bookkeeping/year-end/{year}/profit-split
    GET /backups
    PUT /backups/second-folder
    DELETE /backups/second-folder
    POST /backups
    GET /backups/zips/{name}/download
    GET /backups/{name}/download
    POST /backups/restore/check
    GET /backups/{name}/check
    POST /backups/restore
    POST /backups/restore/undo
    DELETE /backups/restore
    GET /backups/restore
    POST /backups/restore/cards/{row_id}/settle
    DELETE /backups/restore/ebay-hold
    POST /support
    DELETE /support
    GET /download-everything
    POST /download-everything
    GET /download-everything/{name}
    POST /person-data/find
    POST /person-data/delete
    POST /inventory/imports
    PATCH /inventory/imports/{import_id}
    POST /inventory/imports/{import_id}/undo
    GET /beta-testing
    GET /beta-testing/dummy-files/{name}/download
    POST /beta-testing/clear
    POST /sabo/ebay/sign-in
    POST /sabo/ebay/finish
    PUT /sabo/ebay/listing-settings
    PUT /sabo/ebay-auto-end
    POST /bookkeeping/xero-comparison
    GET /connections/ebay-notices
    PUT /business/tax-changes/{from_day}
    DELETE /business/tax-changes/{from_day}
    GET /business/owners/shares
    PUT /business/owners/shares
    DELETE /business/owners/shares
    PUT /business/owners/{owner_id}
    GET /roles
    POST /roles
    PUT /roles/{role_id}
    DELETE /roles/{role_id}
    GET /users/{user_id}/permissions
    PUT /users/{user_id}/permissions
    POST /users/{user_id}/see-as
    GET /people
    POST /people/invitations
    POST /people/invitations/{invitation_id}/send-again
    DELETE /people/invitations/{invitation_id}
    POST /people/{user_id}/switch-off
    POST /people/{user_id}/switch-on
    PUT /people/{user_id}/last-day
    POST /people/{user_id}/hand-over
    POST /sales/below-lowest
"""
# Not reading, and the accountant could do it too.
FOR_ALL_THREE = """
    POST /auth/change-password
    POST /auth/sign-out-others
    DELETE /auth/see-as
    PUT /auth/email
    POST /auth/second-step/start
    POST /auth/second-step/confirm
    POST /auth/second-step/recovery-codes
    POST /auth/second-step/off
    POST /auth/password-again
    POST /connections/{service}/check
    PUT /users/me/views/{view}
    PUT /home
    DELETE /home
    POST /help/ask
    PATCH /users/me
    PUT /users/me/picture
    DELETE /users/me/picture
    PUT /users/me/notification-settings
    PUT /users/me/alert-emails
    PUT /users/me/alert-emails/times
    POST /users/me/alert-emails/code
    POST /users/me/alert-emails/confirm
    POST /notifications/read
    DELETE /purchase-draft/{client_id}
    POST /sabo/price-checks
    POST /sabo/table-prices
"""


def _named(lines):
    return {(method, f"/api{path}") for method, path in (line.split() for line in lines.strip().splitlines())}


def _app(tmp_path):
    return create_app(f"sqlite:///{tmp_path / 'books.db'}")


def _routes(routes):
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "original_router"):
            yield from _routes(route.original_router.routes)


def _needs_sign_in(dependant) -> bool:
    return dependant.call in (deps.current_user, deps.person_signed_in) or any(
        _needs_sign_in(each) for each in dependant.dependencies
    )


def test_every_route_is_in_the_list_and_nothing_else_is(tmp_path):
    routes = {(method, route.path): route for route in _routes(_app(tmp_path).routes) for method in route.methods}

    assert set(routes) == set(ROUTE_PERMISSIONS)
    signed_out = {key for key, route in routes.items() if not _needs_sign_in(route.dependant)}
    assert signed_out == {key for key, permission in ROUTE_PERMISSIONS.items() if permission is Permission.OPEN}


def test_a_route_nobody_named_is_refused(tmp_path):
    app = _app(tmp_path)
    app.get("/api/forgotten")(lambda: {"seen": True})

    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        answer = client.get("/api/forgotten")

    assert answer.status_code == 403
    assert "no permission is set" in answer.json()["detail"]


def test_the_ready_made_roles_are_the_table():
    assert set(ROLES) == set(Role)
    assert {permission for _, permission in MAY} == set(Permission) - {Permission.OPEN}
    for (role, permission), allowed in MAY.items():
        assert (permission in READY_MADE[role]) == allowed, (role, permission)
    assert set(WORDS) == set(Permission) - {Permission.OPEN, Permission.OWN}


@pytest.mark.parametrize("role", ROLES)
def test_every_route_lets_in_exactly_who_the_table_says(tmp_path, role):
    """Really asked, one by one. The rows asked for aren't there, so nothing much happens to those let in."""
    app = _app(tmp_path)
    with session_scope(app.state.session_factory) as session:
        person = User(username="test-person", role=role)
        session.add(person)
        session.flush()
        headers = {"Authorization": f"Bearer {_start_session(session, person, None)}"}
    client = TestClient(app, raise_server_exceptions=False)

    wrong = []
    for (method, path), permission in ROUTE_PERMISSIONS.items():
        if permission is Permission.OPEN:
            continue
        answer = client.request(method, re.sub(r"\{\w+\}", "999", path), headers=headers)
        assert answer.status_code != 401, (method, path)
        # Beta testing is for the practice copy, so here it refuses everyone (tests/development/).
        let_in = MAY[role, permission] and not path.startswith("/api/beta-testing")
        if (answer.status_code != 403) != let_in:
            wrong.append((method, path, permission.value, answer.status_code))
    assert not wrong


def test_the_three_roles_from_before_can_do_what_they_could():
    approver_only, for_all = _named(APPROVER_ONLY), _named(FOR_ALL_THREE)
    assert approver_only | for_all <= set(ROUTE_PERMISSIONS)
    for route, permission in ROUTE_PERMISSIONS.items():
        if permission is Permission.OPEN:
            continue
        accountant = route in for_all or (route[0] == "GET" and route not in approver_only)
        could = {Role.APPROVER: True, Role.PARTNER: route not in approver_only, Role.ACCOUNTANT: accountant}
        assert {role: MAY[role, permission] for role in could} == could, route


def test_nobody_gets_in_without_signing_in(tmp_path):
    client = TestClient(_app(tmp_path), base_url=THIS_PC)
    for (method, path), permission in ROUTE_PERMISSIONS.items():
        if permission is not Permission.OPEN:
            assert client.request(method, re.sub(r"\{\w+\}", "999", path)).status_code == 401, path
