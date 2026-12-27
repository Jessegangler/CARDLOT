"""The folders company papers are kept in (#151), which each business can add to, rename and hide (#494).

A hidden folder takes no new papers. It still shows while it holds any, so no paper drops out of sight. The two tax-time
folders can't be changed: they are what the accountant may open.
"""

from __future__ import annotations

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import BusinessChoice, Document, User
from ..permissions import Permission, may, require

FOLDERS_CHOICE = "document_folders"
ACCOUNTANT_FOLDERS = ("Tax and licenses", "Year-end packages")
STARTING_FOLDERS = (
    "Formation",
    "Tax and licenses",
    "Banking",
    "Insurance",
    "Partners",
    "Year-end packages",
    "Receipts",
)
MOST_FOLDERS = 20
FOLDER_NAME_LENGTH = 40  # as long as documents.folder
# Documents and "Download everything" use these for their own lists.
TAKEN_NAMES = ("All folders", "Deleted", "Earlier versions")


def all_folders(session: Session) -> list[dict]:
    """Every folder, hidden ones too, in the order to show them: ``name`` and ``hidden``."""
    row = session.get(BusinessChoice, FOLDERS_CHOICE)
    return [dict(each) for each in row.value] if row else [{"name": name, "hidden": False} for name in STARTING_FOLDERS]


def folders_for(session: Session, user: User) -> tuple[str, ...]:
    """The folders this login sees. Someone who may only open the papers for tax time, such as the accountant, sees
    two folders."""
    if not may(user, Permission.DOCUMENTS):
        return ACCOUNTANT_FOLDERS
    in_use = set(session.scalars(select(Document.folder).distinct()))
    return tuple(each["name"] for each in all_folders(session) if not each["hidden"] or each["name"] in in_use)


def hidden_folders(session: Session) -> set[str]:
    return {each["name"] for each in all_folders(session) if each["hidden"]}


def require_folder(session: Session, user: User, folder: str, *, for_a_paper: bool = False) -> None:
    """``for_a_paper``: one is about to be put there, which a hidden folder doesn't take."""
    seen = folders_for(session, user)
    hidden = hidden_folders(session)
    offered = [name for name in seen if not (for_a_paper and name in hidden)]
    if folder in offered:
        return
    if not may(user, Permission.DOCUMENTS) and folder in (each["name"] for each in all_folders(session)):
        raise PermissionDenied(f"Your login only opens {' and '.join(seen)}.")
    raise BookkeepingError(f"Pick one of these folders: {', '.join(offered)}.")


def add_folder(session: Session, user: User | None, name: str) -> list[dict]:
    require(user, "add a folder", Permission.BUSINESS)
    folders = all_folders(session)
    if len(folders) >= MOST_FOLDERS:
        raise BookkeepingError(f"There is room for {MOST_FOLDERS} folders. Rename or show one you have.")
    name = _checked_name(name, folders)
    folders.append({"name": name, "hidden": False})
    _save(session, user, folders, f"added {name}")
    return folders


def change_folder(
    session: Session, user: User | None, name: str, *, new_name: str | None = None, hidden: bool | None = None
) -> list[dict]:
    """Renaming a folder moves its papers, the earlier versions and deleted ones too, to the new name."""
    require(user, "change the folders", Permission.BUSINESS)
    folders = all_folders(session)
    folder = next((each for each in folders if each["name"] == name), None)
    if folder is None:
        raise NotFound(f"There is no folder called {name}.")
    if name in ACCOUNTANT_FOLDERS:
        raise BookkeepingError(f"{name} is what the accountant opens, so it stays as it is.")
    said = []
    if hidden is not None and hidden != folder["hidden"]:
        folder["hidden"] = hidden
        said.append(f"{'hid' if hidden else 'showed'} {name}")
    if new_name is not None and new_name != name:
        folder["name"] = _checked_name(new_name, [each for each in folders if each is not folder])
        moved = session.execute(update(Document).where(Document.folder == name).values(folder=folder["name"])).rowcount
        said.append(f"renamed {name} to {folder['name']} ({moved} files moved with it)")
    if said:
        _save(session, user, folders, "; ".join(said))
    return folders


def _checked_name(name: str, others: list[dict]) -> str:
    name = " ".join(name.split())
    if not 0 < len(name) <= FOLDER_NAME_LENGTH:
        raise BookkeepingError(f"A folder's name has 1 to {FOLDER_NAME_LENGTH} letters.")
    taken = [*TAKEN_NAMES, *(each["name"] for each in others)]
    if name.casefold() in (each.casefold() for each in taken):
        raise BookkeepingError(f"The name {name} is taken.")
    return name


def _save(session: Session, user: User | None, folders: list[dict], said: str) -> None:
    session.merge(BusinessChoice(key=FOLDERS_CHOICE, value=folders))
    session.flush()
    audit.log(session, user, "business.choice", "business", None, f"folders for company papers: {said}")
