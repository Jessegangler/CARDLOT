"""Where the second copy of the backups goes, picked in Settings › Backups (#256) instead of with a Windows command.

The places offered are the ones found on this computer: OneDrive, Google Drive for desktop and plugged-in drives. Any
other folder can be typed in. A "CARDLOT-backups" folder is made in the place picked, a file is written there to be
sure it works, and the choice is saved in the backups folder. Nothing needs a restart. Kept apart from the rest so the
online version (#81) can swap it for a place off the server.
"""

from __future__ import annotations

import os
import string
import sys
from dataclasses import dataclass
from pathlib import Path

from ..config import REPO_DIR
from ..errors import BookkeepingError
from .backups import SECOND_COPY_MARK, SECOND_FOLDER_CHOICE, BackupPlan

FOLDER_NAME = "CARDLOT-backups"
TEST_FILE = "cardlot-write-test.tmp"
DRIVE_REMOVABLE = 2  # GetDriveTypeW


@dataclass(frozen=True)
class Place:
    name: str  # "OneDrive", "Google Drive", "Drive E:"
    kind: str  # onedrive, google_drive, drive
    path: str


def places() -> list[Place]:
    """The places found on this computer that the second copy could go to."""
    found: list[Place] = []
    for variable in ("OneDrive", "OneDriveConsumer", "OneDriveCommercial"):
        folder = os.environ.get(variable, "").strip()
        if folder and Path(folder).is_dir() and all(place.path != folder for place in found):
            found.append(Place("OneDrive", "onedrive", folder))
    for folder in _google_drive_folders():
        found.append(Place("Google Drive", "google_drive", str(folder)))
    for drive in _removable_drives():
        found.append(Place(f"Drive {drive[:2]}", "drive", drive))
    return found


def choose(plan: BackupPlan, folder_text: str) -> Path:
    """Make CARDLOT-backups in the folder given, check a file can be written there, and save the choice. Returns the
    folder the copies go to. The caller copies the newest backup there straight away."""
    if not plan.choice_allowed:
        raise BookkeepingError("The second place for backups can't be picked in this CARDLOT.")
    text = folder_text.strip().strip('"')
    if not text:
        raise BookkeepingError("Pick a place, or type the folder.")
    place = Path(text).expanduser()
    if not place.is_absolute():
        raise BookkeepingError("Type the whole folder, starting with the drive, such as E:\\ or C:\\Users\\…")
    if not place.is_dir():
        raise BookkeepingError(f"That folder can't be found: {place}. Is the drive plugged in?")
    target = place if place.name == FOLDER_NAME else place / FOLDER_NAME
    target = target.resolve()
    # Bank and buyer details would be one commit away from the public repo, or the "second" copy on top of the first.
    data_dir = plan.backups_dir.parent.resolve()
    for taken, name in ((REPO_DIR, "the CARDLOT code folder"), (data_dir, "CARDLOT's data folder")):
        if target.is_relative_to(taken):
            raise BookkeepingError(f"The second copy can't go inside {name}. Pick a place outside it.")
    try:
        target.mkdir(exist_ok=True)
        test = target / TEST_FILE
        test.write_bytes(b"CARDLOT checks it can save backups here.")
        test.unlink()
    except OSError as error:
        raise BookkeepingError(f"CARDLOT can't save files in {target}: {error.strerror or error}.") from error
    _save_choice(plan, str(target))
    return target


def forget(plan: BackupPlan) -> None:
    """Go back to the folder set with CARDLOT_BACKUP_DIR, or to none."""
    (plan.backups_dir / SECOND_FOLDER_CHOICE).unlink(missing_ok=True)
    (plan.backups_dir / SECOND_COPY_MARK).unlink(missing_ok=True)


def _save_choice(plan: BackupPlan, folder: str) -> None:
    plan.backups_dir.mkdir(parents=True, exist_ok=True)
    (plan.backups_dir / SECOND_FOLDER_CHOICE).write_text(folder + "\n", encoding="utf-8")
    # "Last outside copy" was about the old place.
    (plan.backups_dir / SECOND_COPY_MARK).unlink(missing_ok=True)


def _google_drive_folders() -> list[Path]:
    """Google Drive for desktop shows up as its own drive (often G:) holding "My Drive", or as a folder in the home
    folder on older versions."""
    candidates = [Path.home() / "Google Drive", Path.home() / "My Drive"]
    if sys.platform == "win32":
        candidates += [Path(f"{letter}:\\My Drive") for letter in string.ascii_uppercase[3:]]
    return [folder for folder in candidates if folder.is_dir()]


def _removable_drives() -> list[str]:
    if sys.platform != "win32":
        return []
    import ctypes

    kernel = ctypes.windll.kernel32  # type: ignore[attr-defined]
    drives = []
    for letter in string.ascii_uppercase[3:]:
        root = f"{letter}:\\"
        if kernel.GetDriveTypeW(root) == DRIVE_REMOVABLE and Path(root).is_dir():
            drives.append(root)
    return drives
