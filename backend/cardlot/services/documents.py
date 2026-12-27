"""The company's papers (issue 151): kept by folder, and never lost. Deleting only hides a file, and a new version
keeps the one before it.

Files are stored under ``files/documents`` with a server-chosen name, so nothing a user types reaches the file system
and the backups cover them. ``Document.replaces_id`` points at the version before. The newest version is the one that
is listed, renamed, moved, deleted and restored. The older ones always follow it to its folder, because the folder
decides what the accountant may see.
"""

from __future__ import annotations

import io
import secrets
import unicodedata
import zipfile
from collections.abc import Sequence
from pathlib import Path

from sqlalchemy import ColumnElement, Select, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import Document, User, utcnow
from ..permissions import Permission, may, require
from .kept_files import kept_file
from .text_search import contains_text

DOCUMENTS_FOLDER = "documents"
MAX_DOCUMENT_BYTES = 50 * 1024 * 1024
LONGEST_NAME = 200

FOLDERS = (
    "Formation",
    "Tax and licenses",
    "Banking",
    "Insurance",
    "Partners",
    "Year-end packages",
    "Receipts",
)
ACCOUNTANT_FOLDERS = ("Tax and licenses", "Year-end packages")

PICTURE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic")
PICTURE_SIGNATURES = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", "image/png"), (b"GIF8", "image/gif"))
HEIC_BRANDS = (b"heic", b"heix", b"heim", b"mif1", b"msf1")
# The older .doc and .xls files, and the newer kind once it has a password.
OLD_OFFICE_SIGNATURE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
OLD_OFFICE_TYPES = {".doc": "application/msword", ".xls": "application/vnd.ms-excel"}
# The newer Office files are ZIPs: extension -> (the folder inside that gives the kind away, content type).
NEW_OFFICE_TYPES = {
    ".docx": ("word/", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ".xlsx": ("xl/", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
}
PDF_MARK = b"%PDF-"
PDF_MARK_WITHIN = 1024  # some banks' PDFs have a few stray bytes before the mark
UTF16_MARKS = (b"\xff\xfe", b"\xfe\xff")
EXPIRY_COLUMNS = ("expires_on", "renews_every_months", "renewal_cost_cents", "renew_at", "reminded_days_before")
COST_COLUMNS = ("cost_account_id", "renewed_on", "cost_entry_id", "cost_paid_another_way", "cost_asked")
ALLOWED_EXTENSIONS = (".pdf", *PICTURE_EXTENSIONS, *OLD_OFFICE_TYPES, *NEW_OFFICE_TYPES, ".csv", ".zip")


def folders_for(user: User) -> tuple[str, ...]:
    """Someone who may only open the papers for tax time, such as the accountant, sees two folders."""
    return FOLDERS if may(user, Permission.DOCUMENTS) else ACCOUNTANT_FOLDERS


def newest_versions() -> Select[tuple[Document]]:
    """The documents people see: not deleted, and not replaced by a newer version."""
    return select(Document).where(Document.id.not_in(_replaced_ids()), Document.deleted_at.is_(None))


def _replaced_ids() -> Select[tuple[int | None]]:
    return select(Document.replaces_id).where(Document.replaces_id.is_not(None))


def documents(
    session: Session, user: User, *, folder: str = "", search: str = "", deleted: bool = False
) -> list[Document]:
    """The newest version of each document, or the deleted ones, latest first."""
    if folder:
        _require_folder(user, folder)
    wanted: list[ColumnElement[bool]] = [
        Document.folder.in_([folder] if folder else folders_for(user)),
        Document.id.not_in(_replaced_ids()),
        Document.deleted_at.is_not(None) if deleted else Document.deleted_at.is_(None),
    ]
    if search.strip():
        wanted.append(contains_text(search.strip(), Document.name))
    latest = Document.deleted_at if deleted else Document.uploaded_at
    return list(session.scalars(select(Document).where(*wanted).order_by(latest.desc(), Document.id.desc())))


def earlier_versions(document: Document) -> list[Document]:
    """Newest first."""
    earlier = []
    while document.replaces is not None:
        document = document.replaces
        earlier.append(document)
    return earlier


def document_to_open(session: Session, user: User, document_id: int) -> Document:
    """Any version, and deleted ones too: nothing is lost."""
    document = _find(session, document_id)
    _require_folder(user, document.folder)
    return document


def document_path(document: Document, files_dir: Path | None) -> Path:
    path = kept_file(files_dir, DOCUMENTS_FOLDER, document.file_key)
    if path is None:
        raise NotFound(f"The file of {document.name} is missing from CARDLOT's folder. A backup may still have it.")
    return path


def save_document(
    session: Session, user: User, folder: str, file_name: str, data: bytes, files_dir: Path | None
) -> Document:
    require(user, "add documents", Permission.DOCUMENTS)
    _require_folder(user, folder)
    document = _store(session, user, folder, file_name, data, files_dir)
    audit.log(session, user, "document.add", "document", document.id, f"{document.name} in {folder}")
    return document


def add_version(
    session: Session, user: User, document_id: int, file_name: str, data: bytes, files_dir: Path | None
) -> Document:
    """Puts a newer file in the document's place. The one before stays under "Earlier versions"."""
    old, new = put_in_place(session, user, document_id, file_name, data, files_dir)
    detail = f"{new.name} in {new.folder}, in place of {old.name}"
    audit.log(session, user, "document.version", "document", new.id, detail)
    return new


def put_in_place(
    session: Session, user: User, document_id: int, file_name: str, data: bytes, files_dir: Path | None
) -> tuple[Document, Document]:
    """The old version and the new one. When it expires (#234) carries on, with the reminders already given. The
    caller writes the History line."""
    require(user, "replace documents", Permission.DOCUMENTS)
    old = document_to_change(session, document_id)
    new = _store(session, user, old.folder, file_name, data, files_dir, replaces=old)
    for kept in EXPIRY_COLUMNS + COST_COLUMNS:
        setattr(new, kept, getattr(old, kept))
    return old, new


def rename_document(session: Session, user: User, document_id: int, name: str) -> Document:
    """The ending (.pdf) always stays, so the file still opens in the right program."""
    require(user, "rename documents", Permission.DOCUMENTS)
    document = document_to_change(session, document_id)
    old_name = document.name
    new_name = _clean(name)
    ending = Path(old_name).suffix
    if new_name.lower() in ("", ending.lower()):
        raise BookkeepingError("Give the document a name.")
    if not new_name.lower().endswith(ending.lower()):
        new_name += ending
    new_name = _shortened(new_name)
    if new_name != old_name:
        document.name = new_name
        detail = f"{old_name} is now {new_name}, in {document.folder}"
        audit.log(session, user, "document.rename", "document", document.id, detail)
    return document


def move_document(session: Session, user: User, document_id: int, folder: str) -> Document:
    """Its earlier versions move along."""
    require(user, "move documents", Permission.DOCUMENTS)
    document = document_to_change(session, document_id)
    _require_folder(user, folder)
    old_folder = document.folder
    if folder != old_folder:
        for version in (document, *earlier_versions(document)):
            version.folder = folder
        detail = f"{document.name} from {old_folder} to {folder}"
        audit.log(session, user, "document.move", "document", document.id, detail)
    return document


def delete_document(session: Session, user: User, document_id: int) -> Document:
    """Only hides it, with its earlier versions. The files stay on disk."""
    require(user, "delete documents", Permission.DOCUMENTS)
    document = document_to_change(session, document_id)
    document.deleted_at, document.deleted_by_id = utcnow(), user.id
    audit.log(session, user, "document.delete", "document", document.id, f"{document.name} from {document.folder}")
    return document


def restore_document(session: Session, user: User, document_id: int) -> Document:
    require(user, "restore documents", Permission.DOCUMENTS)
    document = _find(session, document_id)
    if document.deleted_at is None:
        raise BookkeepingError(f"{document.name} isn't deleted.")
    document.deleted_at = document.deleted_by_id = None
    audit.log(session, user, "document.restore", "document", document.id, f"{document.name} in {document.folder}")
    return document


def _find(session: Session, document_id: int) -> Document:
    document = session.get(Document, document_id)
    if document is None:
        raise NotFound(f"There is no document number {document_id}.")
    return document


def document_to_change(session: Session, document_id: int) -> Document:
    """The document, if it can still be changed: an earlier version or a deleted one can't."""
    document = _find(session, document_id)
    if document.deleted_at is not None:
        raise BookkeepingError(f"{document.name} is deleted. Restore it first.")
    if session.scalar(select(Document.id).where(Document.replaces_id == document.id)) is not None:
        raise _already_replaced(document.name)
    return document


def _already_replaced(name: str) -> BookkeepingError:
    return BookkeepingError(f"{name} already has a newer version. Open Documents again and use that one.")


def _require_folder(user: User, folder: str) -> None:
    if folder not in FOLDERS:
        raise BookkeepingError(f"Pick one of these folders: {', '.join(FOLDERS)}.")
    if folder not in folders_for(user):
        raise PermissionDenied(f"Your login only opens {' and '.join(folders_for(user))}.")


def _store(
    session: Session,
    user: User,
    folder: str,
    file_name: str,
    data: bytes,
    files_dir: Path | None,
    replaces: Document | None = None,
) -> Document:
    if files_dir is None:
        raise BookkeepingError("This server has no folder for files, so documents cannot be kept.")
    # Some browsers send the whole path, a Windows one too.
    name = _shortened(_clean(file_name.replace("\\", "/").rsplit("/", 1)[-1]))
    content_type = _checked_type(name, data)
    replaced_name = replaces.name if replaces else ""
    document = Document(
        name=name,
        folder=folder,
        file_key=f"{secrets.token_hex(16)}{Path(name).suffix.lower()}",
        size=len(data),
        content_type=content_type,
        uploaded_by=user,
        replaces=replaces,
    )
    session.add(document)
    try:
        session.flush()
    except IntegrityError as error:  # two people replaced it at the same moment (replaces_id is unique)
        raise _already_replaced(replaced_name) from error
    stored_in = files_dir / DOCUMENTS_FOLDER
    stored_in.mkdir(parents=True, exist_ok=True)
    (stored_in / document.file_key).write_bytes(data)
    return document


def _clean(name: str) -> str:
    """Without line breaks and invisible characters, which could make a file's name read as something else."""
    visible = "".join(" " if unicodedata.category(each).startswith("C") else each for each in name)
    return " ".join(visible.replace("/", "-").replace("\\", "-").split())


def _shortened(name: str) -> str:
    ending = Path(name).suffix
    return name if len(name) <= LONGEST_NAME else name[: LONGEST_NAME - len(ending)].rstrip() + ending


def _checked_type(name: str, data: bytes) -> str:
    """The content type, once both the name's ending and the content say it is a kind we keep."""
    if len(data) > MAX_DOCUMENT_BYTES:
        raise BookkeepingError(f"{name} is larger than {MAX_DOCUMENT_BYTES // (1024 * 1024)} MB.")
    extension = Path(name).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise BookkeepingError(f"Documents keeps PDF, picture, Word, Excel, CSV and ZIP files. {name} isn't one.")
    if not data:
        raise BookkeepingError(f"{name} is empty.")
    content_type = _type_by_content(extension, data)
    if content_type is None:
        raise BookkeepingError(f"{name} isn't really a {extension[1:].upper()} file, or it is damaged.")
    return content_type


def _type_by_content(extension: str, data: bytes) -> str | None:
    """What the content is, or None when it doesn't fit the name's ending."""
    if extension == ".pdf":
        return "application/pdf" if PDF_MARK in data[:PDF_MARK_WITHIN] else None
    if extension in PICTURE_EXTENSIONS:
        return _picture_type(data)
    if extension == ".csv":
        return "text/csv" if b"\0" not in data or data.startswith(UTF16_MARKS) else None
    if extension in OLD_OFFICE_TYPES:
        return OLD_OFFICE_TYPES[extension] if data.startswith(OLD_OFFICE_SIGNATURE) else None
    if extension in NEW_OFFICE_TYPES:
        inside, content_type = NEW_OFFICE_TYPES[extension]
        fits = data.startswith(OLD_OFFICE_SIGNATURE) or any(each.startswith(inside) for each in _zip_names(data) or ())
        return content_type if fits else None
    return "application/zip" if _zip_names(data) is not None else None


def _picture_type(data: bytes) -> str | None:
    for signature, content_type in PICTURE_SIGNATURES:
        if data.startswith(signature):
            return content_type
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:8] == b"ftyp" and data[8:12] in HEIC_BRANDS:
        return "image/heic"
    return None


def _zip_names(data: bytes) -> Sequence[str] | None:
    """Only the list of what is inside; nothing is unpacked. None when it isn't a ZIP that opens."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return archive.namelist()
    except (zipfile.BadZipFile, NotImplementedError, ValueError):
        return None
