"""The teams the Team box offers for each sport (#484)."""

from conftest import sign_in


def test_each_sport_lists_its_own_teams(client):
    teams = client.get("/api/inventory/teams", headers=sign_in(client, "test-approver")).json()
    baseball = {each["team"] for each in teams["Baseball"]}
    assert "Atlanta Braves" in baseball and "Atlanta Hawks" not in baseball
