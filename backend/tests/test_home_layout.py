"""What is on Home (#439): your own choice, what the owner set for your role, and the lock."""

from conftest import sign_in

from cardlot.models import BusinessRole, Role, User
from cardlot.services import home_layout, roles

LAYOUT = {"hidden": ["notes"], "desktop": ["boards", "sabo"], "compact": [], "figures": ["to_ship"]}
OTHER = {"hidden": ["sabo"], "desktop": [], "compact": [], "figures": []}
STANDARD = {"hidden": [], "desktop": [], "compact": [], "figures": []}


def test_a_role_gets_what_the_owner_set_and_may_change_it_unless_locked(client):
    owner, other = sign_in(client, "test-approver"), sign_in(client, "test-accountant")

    def home():
        # Signed in again, as the next morning.
        return client.get("/api/home", headers=sign_in(client, "test-accountant")).json()

    def set_for_role(is_locked):
        body = {"layout": LAYOUT, "is_locked": is_locked}
        assert client.put("/api/home/roles/accountant", json=body, headers=owner).status_code == 200

    assert home() == {"layout": STANDARD, "is_own": False, "is_locked": False}
    set_for_role(is_locked=False)
    assert home() == {"layout": LAYOUT, "is_own": False, "is_locked": False}
    assert client.get("/api/home", headers=owner).json()["layout"] == STANDARD  # not the role of the owner

    client.put("/api/home", json=OTHER, headers=other)
    assert home() == {"layout": OTHER, "is_own": True, "is_locked": False}
    set_for_role(is_locked=True)
    assert home() == {"layout": LAYOUT, "is_own": False, "is_locked": True}
    assert client.put("/api/home", json=OTHER, headers=other).status_code == 403
    assert client.delete("/api/home", headers=other).status_code == 403

    client.delete("/api/home/roles/accountant", headers=owner)
    assert home()["layout"] == OTHER
    assert client.delete("/api/home", headers=other).json() == {"layout": STANDARD, "is_own": False, "is_locked": False}


def test_only_the_owner_sets_it_for_others_and_only_for_a_role_that_exists(client):
    owner, other = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    body = {"layout": LAYOUT, "is_locked": False}
    assert client.put("/api/home/roles/accountant", json=body, headers=other).status_code == 403
    assert client.get("/api/home/roles", headers=other).status_code == 403
    for unknown in ("boss", "99"):
        assert client.put(f"/api/home/roles/{unknown}", json=body, headers=owner).status_code == 404
    too_long = {**LAYOUT, "hidden": ["x"] * 500}
    assert client.put("/api/home", json=too_long, headers=owner).status_code == 422
    # The other screens' settings can't be used to get past a lock.
    assert client.put("/api/users/me/views/home", json=OTHER, headers=other).status_code == 400


def test_a_deleted_role_leaves_no_home_for_the_next_one_with_its_number(session):
    owner = session.query(User).filter_by(role=Role.APPROVER).one()
    role = BusinessRole(name="TEST booth", started_from=Role.SELLER, permissions=[])
    session.add(role)
    session.flush()
    home_layout.save_for_role(session, owner, str(role.id), home_layout.RoleHome(LAYOUT, is_locked=True))
    roles.delete_role(session, owner, role.id)
    assert home_layout.by_role(session) == {}
