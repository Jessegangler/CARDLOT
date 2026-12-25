"""The to-dos on the dashboard's Tasks card: /api/bookkeeping/tasks (B11).

Anyone who can write adds and ticks off tasks; the accountant's read-only login only sees them. A ticked-off
task stays in the database with ``done_at`` set; it just leaves the list.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, StringConstraints
from sqlalchemy import select

from .. import audit
from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Task, utcnow
from ..permissions import Permission, require

router = APIRouter(prefix="/api/bookkeeping/tasks", tags=["tasks"])


class TaskIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class TaskOut(BaseModel):
    id: int
    name: str
    created_at: datetime

    @classmethod
    def of(cls, task: Task) -> TaskOut:
        return cls(id=task.id, name=task.name, created_at=task.created_at)


@router.get("")
def list_tasks(session: DbSession, _user: CurrentUser) -> list[TaskOut]:
    """Open tasks, oldest first."""
    open_tasks = select(Task).where(Task.done_at.is_(None)).order_by(Task.created_at, Task.id)
    return [TaskOut.of(task) for task in session.scalars(open_tasks)]


@router.post("", status_code=201)
def add_task(body: TaskIn, session: DbSession, user: CurrentUser) -> TaskOut:
    require(user, "add tasks", Permission.KEEP_BOOKS)
    task = Task(name=body.name, created_by_id=user.id)
    session.add(task)
    session.flush()
    audit.log(session, user, "task.add", "task", task.id, task.name)
    session.commit()
    return TaskOut.of(task)


@router.post("/{task_id}/done")
def complete_task(task_id: int, session: DbSession, user: CurrentUser) -> TaskOut:
    require(user, "tick off tasks", Permission.KEEP_BOOKS)
    task = session.get(Task, task_id)
    if task is None or task.done_at is not None:
        raise NotFound(f"No open task {task_id}.")
    task.done_at = utcnow()
    audit.log(session, user, "task.done", "task", task.id, task.name)
    session.commit()
    return TaskOut.of(task)
