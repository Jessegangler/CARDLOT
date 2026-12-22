"""The practice copy: a second CARDLOT for trying a month out, started by scripts/start-practice-copy.bat (issue #140).

It must never open the real books. A folder it made holds a marker file, and it refuses any other folder that already
has something in it, so a wrong CARDLOT_DATA_DIR stops it before it touches anything.
"""

from __future__ import annotations

from pathlib import Path

MARKER_FILE_NAME = "PRACTICE COPY - not the real books.txt"
MARKER_TEXT = "This folder belongs to the CARDLOT practice copy. The real books are in another folder.\n"


def open_practice_folder(data_dir: Path) -> None:
    """Make the practice copy's folder the first time, and refuse one that is not its own."""
    marker = data_dir / MARKER_FILE_NAME
    if marker.exists():
        return
    if data_dir.exists() and any(data_dir.iterdir()):
        raise ValueError(
            f"The practice copy will not open {data_dir}: the folder is not empty and the practice copy did not make "
            "it, so it could be the real books. Nothing was changed."
        )
    data_dir.mkdir(parents=True, exist_ok=True)
    marker.write_text(MARKER_TEXT, encoding="utf-8")
