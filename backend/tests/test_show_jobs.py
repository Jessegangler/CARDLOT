"""The jobs Sabo suggests for every card show (#517). Made-up names and text only."""

from __future__ import annotations

import pytest
from conftest import get_user, sign_in
from sqlalchemy.orm import Session

from cardlot.db import OUR_SHOW_JOB_OWNERS, init_db, make_engine
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import BusinessProfile, ShowJob
from cardlot.services import show_jobs
from cardlot.services.show_jobs import FIRST_JOBS, JobInput


def test_our_books_keep_who_did_each_job_and_a_new_shop_has_nobody_yet(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    with Session(engine) as session:
        assert [(each.job, each.due_after) for each in show_jobs.jobs(session)] == FIRST_JOBS
        assert {each.owner for each in show_jobs.jobs(session)} == {""}
    # The books as an older CARDLOT left them.
    ShowJob.__table__.drop(engine)
    BusinessProfile.__table__.drop(engine)

    init_db(engine)

    with Session(engine) as session:
        assert [each.owner for each in show_jobs.jobs(session)] == OUR_SHOW_JOB_OWNERS
        for each in show_jobs.jobs(session):
            session.delete(each)
        session.commit()
    init_db(engine)  # what every start does: an emptied list stays empty
    with Session(engine) as session:
        assert show_jobs.jobs(session) == []
    engine.dispose()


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
