"""#443: two businesses run the same code, and one never sees or touches what the other has.

Each has its own database, files and backups. On a server each is also a program of its own, but here both run in one,
so something kept in the program's memory for everyone would show too. Every row and file of B's says so.
"""

from __future__ import annotations

import re
import warnings
from datetime import UTC, date, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from conftest import TEST_PASSWORD, THIS_PC, THIS_PC_ADDRESS, session_of
from fastapi.testclient import TestClient
from sqlalchemy import JSON, Date, DateTime, Enum, Numeric, String, insert, select, text
from sqlalchemy.exc import SAWarning

from cardlot.api import create_app
from cardlot.config import Settings
from cardlot.db import session_scope
from cardlot.manage import backup_database, restore_backup
from cardlot.models import Base, BusinessProfile, Channel, ChannelColumn, Document, Role, User
from cardlot.permissions import ROUTE_PERMISSIONS, Permission
from cardlot.services.auth import create_user
from cardlot.services.chart import add_recommended_accounts

ONLY_BS = "TEST-ONLY-BS"
BS_NUMBER = 7001  # the number of every row of B's; A has none that high
BS_FILE = f"{ONLY_BS}.pdf"
FILE_FOLDERS = ("card-photos", "receipts", "documents", "profile-pictures", "business-logo", "uploads")
# These tables hold who may sign in, which the test makes itself, and one more row in them would end that.
FILLED_BY_CARDLOT = {"users", "auth_tokens", "business_profile"}
ENDS_THE_SESSION = {
    ("POST", "/api/auth/sign-out"),
    ("POST", "/api/auth/sign-out-others"),
}


def business(folder: Path, owner: str) -> SimpleNamespace:
    settings = Settings(data_dir=folder, db_url=f"sqlite:///{folder / 'cardlot.db'}", sign_in_required=True)
    folder.mkdir()
    app = create_app(settings.db_url, settings.files_dir, backups_dir=settings.backups_dir)
    with session_scope(app.state.session_factory) as session:
        add_recommended_accounts(session)
        create_user(session, owner, TEST_PASSWORD, Role.APPROVER)
    client = TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS, raise_server_exceptions=False)
    return SimpleNamespace(folder=folder, settings=settings, app=app, client=client, owner=owner)


@pytest.fixture
def two(tmp_path):
    ours, theirs = business(tmp_path / "a", "test-a"), business(tmp_path / "b", "test-b")
    fill(theirs)
    yield ours, theirs
    for each in (ours, theirs):
        each.app.state.session_factory.kw["bind"].dispose()


def signed_in(each: SimpleNamespace) -> dict[str, str]:
    answer = each.client.post("/api/auth/sign-in", json={"username": each.owner, "password": TEST_PASSWORD})
    assert answer.status_code == 200
    return session_of(each.client, answer)


def fill(each: SimpleNamespace) -> None:
    """One row in every table and one file in every folder, all with B's mark. The rows needn't make sense together."""
    with each.app.state.session_factory.kw["bind"].connect() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SAWarning)  # tables that point at each other can't be put in order
            tables = Base.metadata.sorted_tables
        for table in tables:
            if table.name not in FILLED_BY_CARDLOT:
                connection.execute(insert(table).values({each.name: _made_up(each) for each in table.columns}))
        connection.commit()
    with session_scope(each.app.state.session_factory) as session:
        session.add(BusinessProfile(legal_name=ONLY_BS, display_name=ONLY_BS, logo_name=BS_FILE))
        session.scalar(select(User)).picture_name = BS_FILE
    for folder in FILE_FOLDERS:
        (each.settings.files_dir / folder).mkdir(parents=True)
        (each.settings.files_dir / folder / BS_FILE).write_bytes(ONLY_BS.encode())
    each.backup = backup_database(each.settings).name


def _made_up(column) -> object:
    kind = column.type
    if any(key.column.table is column.table for key in column.foreign_keys):
        return None  # a row that comes after itself would go round for ever
    if isinstance(kind, ChannelColumn):
        return Channel.EBAY
    if isinstance(kind, Enum):
        return list(kind.enum_class or kind.enums)[0]
    if isinstance(kind, DateTime):
        return datetime(2026, 12, 1, 12, tzinfo=UTC)
    if isinstance(kind, Date):
        return date(2026, 12, 1)
    if isinstance(kind, JSON):
        return [ONLY_BS]
    if isinstance(kind, String):
        if column.name in ("stored_name", "file_key"):
            return BS_FILE
        return ONLY_BS[: kind.length or None]
    if kind.python_type is bool:
        return False
    return 1 if isinstance(kind, Numeric) else BS_NUMBER


def walk(each: SimpleNamespace, backup: str) -> dict[tuple[str, str], str]:
    """Asks for every route with B's numbers and names, as the owner of ``each``. Answers all that came back."""
    headers = signed_in(each)
    spec = each.app.openapi()
    answers = {}
    # What reads comes first, so nothing is changed or deleted before it was asked for.
    for method, path in sorted(ROUTE_PERMISSIONS, key=lambda route: (route[0] != "GET", route[0] == "DELETE")):
        if ROUTE_PERMISSIONS[method, path] is Permission.OPEN or (method, path) in ENDS_THE_SESSION:
            continue
        operation = spec["paths"][path][method.lower()]
        address = re.sub(r"\{\w+\}", str(BS_NUMBER), path.replace("{name}", backup))
        needed = operation.get("requestBody", {}).get("content", {}).get("application/json")
        answer = each.client.request(
            method,
            address,
            headers=headers,
            json=_value(needed["schema"], spec) if needed else None,
        )
        assert answer.status_code != 401, (method, path)
        answers[method, path] = f"{answer.status_code} {answer.headers} {answer.content!r}"
    return answers


def _value(schema: dict, spec: dict, deep: int = 0) -> object:
    """Something that fits, with B's number wherever a number goes."""
    if "$ref" in schema:
        schema = spec["components"]["schemas"][schema["$ref"].rsplit("/", 1)[1]]
    if "anyOf" in schema:
        return _value(schema["anyOf"][0], spec, deep)
    if "enum" in schema:
        return schema["enum"][0]
    kind = schema.get("type")
    if kind == "object":
        return {name: _value(each, spec, deep + 1) for name, each in schema.get("properties", {}).items() if deep < 4}
    if kind == "array":
        return [_value(schema.get("items", {}), spec, deep + 1)] if deep < 4 else []
    if kind == "string":
        return "2026-12-01" if schema.get("format") == "date" else "TEST"
    return {"integer": BS_NUMBER, "number": BS_NUMBER, "boolean": False}.get(kind)


def everything_in(folder: Path) -> dict[str, bytes]:
    return {str(path.relative_to(folder)): path.read_bytes() for path in folder.rglob("*") if path.is_file()}


def test_no_route_gives_one_business_anything_of_the_other(two):
    ours, theirs = two
    # First that this would notice: the same walk by B's own owner finds B's mark all over.
    assert sum(ONLY_BS in answer for answer in walk(theirs, theirs.backup).values()) > 60

    before = everything_in(theirs.folder)
    assert [route for route, answer in walk(ours, theirs.backup).items() if ONLY_BS in answer] == []
    assert everything_in(theirs.folder) == before


def test_signed_in_at_one_is_signed_in_nowhere_else(two):
    ours, theirs = two
    assert theirs.client.get("/api/auth/me", headers=signed_in(ours)).status_code == 401


def test_restoring_one_leaves_the_other_as_it_was_to_the_byte(two):
    ours, theirs = two
    backup = backup_database(ours.settings)
    before = everything_in(theirs.folder)
    ours.app.state.session_factory.kw["bind"].dispose()

    assert restore_backup(ours.settings, backup).startswith("Restored")

    assert everything_in(theirs.folder) == before


@pytest.mark.parametrize("way_out", ["../../../b/files/{folder}/" + BS_FILE, "{b}/files/{folder}/" + BS_FILE])
def test_a_backup_someone_changed_opens_no_file_of_another_business(two, way_out):
    """An owner may put back any backup, also one with other names in it than CARDLOT gave."""
    ours, theirs = two
    headers = signed_in(ours)

    def leading_to(folder: str) -> str:
        return way_out.format(folder=folder, b=theirs.folder)

    with session_scope(ours.app.state.session_factory) as session:
        owner = session.scalar(select(User))
        owner.picture_name = leading_to("profile-pictures")
        session.add(BusinessProfile(logo_name=leading_to("business-logo")))
        document = {"name": "TEST.pdf", "folder": "Receipts", "size": 1, "content_type": "application/pdf"}
        session.add(Document(**document, file_key=leading_to("documents"), uploaded_by=owner))
        session.execute(text("PRAGMA foreign_keys=OFF"))
    for path in ("/api/users/1/picture", "/api/business/logo", "/api/documents/1/file"):
        answer = ours.client.get(path, headers=headers)
        assert (answer.status_code, ONLY_BS in answer.text) == (404, False), path


def test_a_backup_someone_changed_opens_nothing_as_a_web_page(two):
    """Its script could act as whoever opens it, such as an accountant who works for two businesses."""
    _, theirs = two
    with session_scope(theirs.app.state.session_factory) as session:
        session.execute(text("UPDATE receipts SET content_type = 'text/html'"))
        session.execute(text("UPDATE card_photos SET content_type = 'image/svg+xml'"))
    headers = signed_in(theirs)
    for path in (f"/api/bookkeeping/receipts/{BS_NUMBER}/file", f"/api/sabo/cards/{BS_NUMBER}/photos/front"):
        sent = theirs.client.get(path, headers=headers).headers
        assert (sent["content-type"], sent["x-content-type-options"]) == ("application/octet-stream", "nosniff"), path


def test_online_nobody_picks_a_folder_of_the_server(two, tmp_path):
    _, theirs = two
    folder = tmp_path / "c"
    folder.mkdir()
    app = create_app(
        f"sqlite:///{folder / 'cardlot.db'}", folder / "files", backups_dir=folder / "backups", online=True
    )
    assert not app.state.backup_plan.choice_allowed
    app.state.session_factory.kw["bind"].dispose()
