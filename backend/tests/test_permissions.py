"""#437: every route is named in the one list of permissions, and one that isn't is refused."""

from __future__ import annotations

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from cardlot import deps
from cardlot.api import create_app
from cardlot.permissions import ROUTE_PERMISSIONS, Permission


def _app(tmp_path):
    return create_app(f"sqlite:///{tmp_path / 'books.db'}")


def _routes(routes):
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "original_router"):
            yield from _routes(route.original_router.routes)


def _needs_sign_in(dependant) -> bool:
    return dependant.call is deps.current_user or any(_needs_sign_in(each) for each in dependant.dependencies)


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
