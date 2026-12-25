"""The dashboard's Tasks card: add a task, see it listed, tick it off; the accountant only reads."""

import pytest
from conftest import session_of
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.models import Role
from cardlot.services.auth import create_user

TEST_PASSWORD = "test-password-123"
TASKS = "/api/bookkeeping/tasks"


@pytest.fixture
def client(tmp_path):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files")
    with session_scope(app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        create_user(session, "test-accountant", TEST_PASSWORD, Role.ACCOUNTANT)
    return TestClient(app)


def headers_for(client, username):
    response = client.post("/api/auth/sign-in", json={"username": username, "password": TEST_PASSWORD})
    return session_of(client, response)


def test_add_list_and_tick_off(client):
    headers = headers_for(client, "test-partner")
    first = client.post(TASKS, json={"name": "  Send the 1099s  "}, headers=headers)
    assert first.status_code == 201 and first.json()["name"] == "Send the 1099s"
    client.post(TASKS, json={"name": "Order top loaders"}, headers=headers)

    assert [task["name"] for task in client.get(TASKS, headers=headers).json()] == [
        "Send the 1099s",
        "Order top loaders",
    ]

    assert client.post(f"{TASKS}/{first.json()['id']}/done", headers=headers).status_code == 200
    assert [task["name"] for task in client.get(TASKS, headers=headers).json()] == ["Order top loaders"]
    assert client.post(f"{TASKS}/{first.json()['id']}/done", headers=headers).status_code == 404


@pytest.mark.parametrize("name", ["", "   "])
def test_blank_names_are_refused(client, name):
    assert client.post(TASKS, json={"name": name}, headers=headers_for(client, "test-partner")).status_code == 422


def test_accountant_reads_but_cannot_add(client):
    headers = headers_for(client, "test-accountant")
    assert client.get(TASKS, headers=headers).status_code == 200
    assert client.post(TASKS, json={"name": "Anything"}, headers=headers).status_code == 403
