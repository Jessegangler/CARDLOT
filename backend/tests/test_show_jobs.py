"""The jobs Sabo suggests for every card show (#517). Made-up names and text only."""

from __future__ import annotations

import pytest
from conftest import get_user, sign_in
from sqlalchemy import text
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import ShowJob
from cardlot.services import show_jobs
from cardlot.services.show_jobs import FIRST_JOBS, FIRST_NEEDS, JobInput


def test_every_shop_starts_with_the_usual_jobs_and_nobody_chosen(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    ShowJob.__table__.drop(engine)  # the books as an older CARDLOT left them

    init_db(engine)

    with Session(engine) as session:
        assert [(each.job, each.due_after) for each in show_jobs.jobs(session)] == FIRST_JOBS
        assert {each.owner for each in show_jobs.jobs(session)} == {""}
        for each in show_jobs.jobs(session):
            session.delete(each)
        session.commit()
    init_db(engine)  # what every start does: an emptied list stays empty
    with Session(engine) as session:
        assert show_jobs.jobs(session) == []
    engine.dispose()


def test_the_mileage_job_is_marked_also_in_a_list_saved_before_jobs_could_be(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE show_jobs DROP COLUMN needs"))  # as an older CARDLOT left it

    init_db(engine)

    with Session(engine) as session:
        assert {each.job: each.needs for each in show_jobs.jobs(session) if each.needs} == FIRST_NEEDS
    engine.dispose()


def test_a_job_can_only_be_about_a_part_there_is(session):
    approver = get_user(session, "test-approver")
    with pytest.raises(BookkeepingError):
        show_jobs.save(session, approver, [JobInput("Pack TEST table", "", 0, needs="nothing")])
    saved = show_jobs.save(session, approver, [JobInput("Pack TEST table", "", 0, needs="grading")])
    assert [each.needs for each in saved] == ["grading"]


def test_only_the_approver_changes_the_list_and_kept_jobs_keep_their_number(session):
    approver, partner = get_user(session, "test-approver"), get_user(session, "test-partner")
    first = show_jobs.jobs(session)[0]
    wanted = [JobInput(" Pack  TEST table ", "Test A", -2), JobInput(first.job, "Test B", 0, first.id)]
    with pytest.raises(PermissionDenied):
        show_jobs.save(session, partner, wanted)

    saved = show_jobs.save(session, approver, wanted)

    assert [(each.job, each.owner, each.due_after) for each in saved] == [
        ("Pack TEST table", "Test A", -2),
        (first.job, "Test B", 0),
    ]
    assert saved[1].id == first.id
    with pytest.raises(BookkeepingError):
        show_jobs.save(session, approver, [JobInput("Same", "", 0), JobInput("same", "", 1)])


def test_a_suggestion_is_added_once_whoever_has_it_now(client):
    client.app.state.sign_in_required = False
    headers = sign_in(client, "test-approver")
    body = {"owner": "Test A", "text": "TEST job", "due": "2026-12-30", "made_for": "show job 1, event 2, 2026-12-30"}
    made = client.post("/api/tasks", json=body, headers=headers).json()
    client.patch(f"/api/tasks/{made['id']}", json={"owner": "Test B", "done": True}, headers=headers)

    again = client.post("/api/tasks", json={**body, "text": "TEST job, renamed"}, headers=headers).json()

    assert (again["id"], again["owner"], again["text"]) == (made["id"], "Test B", "TEST job")
    assert again["done_at"]
    assert len(client.get("/api/tasks", headers=headers).json()) == 1


def test_a_new_job_never_gets_the_number_of_a_removed_one(session):
    """A to-do remembers its job by number, so a reused number would pass the new job off as already added."""
    approver = get_user(session, "test-approver")
    kept = [JobInput(each.job, each.owner, each.due_after, each.id) for each in show_jobs.jobs(session)]
    newest = max(kept, key=lambda each: each.id)
    show_jobs.save(session, approver, [each for each in kept if each is not newest])
    left = [each for each in kept if each is not newest]

    saved = show_jobs.save(session, approver, [*left, JobInput("Pack TEST table", "Test A", 0)])

    added = next(each for each in saved if each.job == "Pack TEST table")
    assert added.id > newest.id
