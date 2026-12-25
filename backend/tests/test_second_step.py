"""The second step at sign-in: an authenticator app, and recovery codes (#438)."""

import base64

import pytest
from conftest import TEST_PASSWORD, session_of

from cardlot.db import session_scope
from cardlot.models import RecoveryCode, SecondStep
from cardlot.services import second_step
from cardlot.services.sign_in_tries import FREE_TRIES_PER_LOGIN_AND_ADDRESS

STEP = "/api/auth/second-step"
PROOF = {"current_password": TEST_PASSWORD}
START = 1_800_000_000


@pytest.fixture
def clock(monkeypatch):
    """The time for the codes: ``clock.now += 30`` is the app's next one."""

    class Clock:
        now = START

        def time(self):
            return self.now

    clock = Clock()
    monkeypatch.setattr(second_step, "time", clock)
    return clock


def sign_in(client, code="", username="test-approver"):
    return client.post("/api/auth/sign-in", json={"username": username, "password": TEST_PASSWORD, "code": code})


def set_up(client, clock, headers):
    """Answers the app's key and the recovery codes. Its first code is used up."""
    key = client.post(f"{STEP}/start", json=PROOF, headers=headers).json()["key"]
    done = client.post(f"{STEP}/confirm", json={"code": code_now(key, clock)}, headers=headers)
    assert done.status_code == 200, done.text
    clock.now += second_step.SECONDS
    return key, done.json()["recovery_codes"]


def code_now(key, clock):
    return second_step.code_at(key, clock.now // second_step.SECONDS)


def wrong_code(key, clock):
    return f"{(int(code_now(key, clock)) + 1) % 10**6:06}"


def test_the_codes_are_those_of_every_authenticator_app():
    secret = base64.b32encode(b"12345678901234567890").decode()
    expected = {59: "287082", 1111111109: "081804", 20000000000: "353130"}  # RFC 6238, appendix B
    assert {at: second_step.code_at(secret, at // 30) for at in expected} == expected


def test_signing_in_takes_a_code_once_the_app_is_set_up(client, clock):
    headers = session_of(client, sign_in(client))
    new = client.post(f"{STEP}/start", json=PROOF, headers=headers).json()
    assert new["picture"].startswith("data:image/svg+xml")
    assert client.get(STEP, headers=headers).json() == {"on": False, "required": False, "codes_left": 0}
    key, _codes = set_up(client, clock, headers)

    asked = sign_in(client)
    assert asked.json() == {"user": None, "code_needed": True, "second_step_missing": False}
    assert not asked.cookies
    refused = sign_in(client, wrong_code(key, clock))
    assert refused.status_code == 400 and not refused.cookies
    code = code_now(key, clock)
    assert sign_in(client, f"{code[:3]} {code[3:]}").json()["user"]["username"] == "test-approver"
    client.cookies.clear()
    assert sign_in(client, code).status_code == 400  # someone who watched it being typed


def test_a_code_alone_or_with_a_wrong_password_is_nothing(client, clock):
    key, _codes = set_up(client, clock, session_of(client, sign_in(client)))
    body = {"username": "test-approver", "password": "not-the-password", "code": code_now(key, clock)}
    assert client.post("/api/auth/sign-in", json=body).status_code == 401


def test_each_recovery_code_works_once_and_only_for_its_owner(client, clock):
    headers = session_of(client, sign_in(client))
    _key, codes = set_up(client, clock, headers)
    others = session_of(client, sign_in(client, username="test-accountant"))
    set_up(client, clock, others)
    assert len(set(codes)) == second_step.RECOVERY_CODES

    assert sign_in(client, codes[0], username="test-accountant").status_code == 400
    assert sign_in(client, codes[0].upper()).status_code == 200
    client.cookies.clear()
    assert sign_in(client, codes[0]).status_code == 400
    assert client.get(STEP, headers=headers).json()["codes_left"] == second_step.RECOVERY_CODES - 1

    proof = PROOF | {"code": codes[1]}
    fresh = client.post(f"{STEP}/recovery-codes", json=proof, headers=headers).json()["recovery_codes"]
    assert sign_in(client, codes[2]).status_code == 400
    assert sign_in(client, fresh[0]).status_code == 200


def test_guessing_codes_has_to_wait(client, clock):
    key, codes = set_up(client, clock, session_of(client, sign_in(client)))
    for _ in range(FREE_TRIES_PER_LOGIN_AND_ADDRESS):
        assert sign_in(client).json()["code_needed"]  # asking for the code is no wrong try, and lifts no wait
        assert sign_in(client, wrong_code(key, clock)).status_code == 400
    assert sign_in(client, codes[0]).status_code == 429


def test_nothing_changes_without_the_password_and_a_code(client, clock):
    headers = session_of(client, sign_in(client))
    key, _codes = set_up(client, clock, headers)
    for change in ("start", "recovery-codes", "off"):
        for proof in ({"current_password": "not-the-password", "code": code_now(key, clock)}, PROOF):
            assert client.post(f"{STEP}/{change}", json=proof, headers=headers).status_code == 400
        # Right again, so the wrong ones above don't add up to a wait.
        client.cookies.clear()
        assert sign_in(client, code_now(key, clock)).status_code == 200
        client.cookies.clear()
        clock.now += second_step.SECONDS
    off = client.post(f"{STEP}/off", json=PROOF | {"code": code_now(key, clock)}, headers=headers)
    assert off.status_code == 200
    assert sign_in(client).json()["user"]


def test_a_new_phone_takes_over_with_its_first_code(client, clock):
    headers = session_of(client, sign_in(client))
    old, _codes = set_up(client, clock, headers)
    new = client.post(f"{STEP}/start", json=PROOF | {"code": code_now(old, clock)}, headers=headers).json()["key"]
    clock.now += second_step.SECONDS
    assert sign_in(client, code_now(old, clock)).status_code == 200
    client.cookies.clear()
    clock.now += second_step.SECONDS
    assert client.post(f"{STEP}/confirm", json={"code": code_now(new, clock)}, headers=headers).status_code == 200
    clock.now += second_step.SECONDS
    assert sign_in(client, code_now(old, clock)).status_code == 400
    assert sign_in(client, code_now(new, clock)).status_code == 200


def test_online_who_sees_the_bank_can_do_nothing_without_it(client, clock):
    client.app.state.restart = lambda: None
    answer = sign_in(client)
    assert answer.json()["second_step_missing"] is True
    headers = session_of(client, answer)
    assert client.get("/api/auth/me", headers=headers).json()["second_step_missing"] is True
    for method, path in (("GET", "/api/users"), ("PUT", "/api/auth/email"), ("GET", "/api/bookkeeping/accounts")):
        assert client.request(method, path, headers=headers).status_code == 403

    key, _codes = set_up(client, clock, headers)
    assert client.get("/api/users", headers=headers).status_code == 200
    kept = client.post(f"{STEP}/off", json=PROOF | {"code": code_now(key, clock)}, headers=headers)
    assert kept.status_code == 400
    assert client.get(STEP, headers=headers).json()["on"] is True


def test_a_copied_database_opens_nothing_and_another_computer_takes_a_recovery_code(client, clock, tmp_path):
    key, codes = set_up(client, clock, session_of(client, sign_in(client)))
    with session_scope(client.app.state.session_factory) as session:
        assert key not in session.query(SecondStep).one().secret
        assert codes[0].replace("-", "") not in [row.code_hash for row in session.query(RecoveryCode)]
    assert second_step.load_key(tmp_path) == client.app.state.second_step_key  # the same after a restart

    client.app.state.second_step_key = second_step.load_key(tmp_path / "TEST-other-computer")
    moved = sign_in(client, code_now(key, clock))
    assert moved.status_code == 400 and "another computer" in moved.json()["detail"]
    assert sign_in(client, codes[0]).status_code == 200
