"""Small files that CARDLOT keeps for itself, outside the database."""

from __future__ import annotations

import os
from pathlib import Path


def write_whole(path: Path, text: str) -> None:
    """Written in full before it gets its name, so a power cut never leaves half a file. Only for our own user."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    started = path.with_name(f"{path.name}.new")
    started.unlink(missing_ok=True)
    with open(os.open(started, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as file:
        file.write(text)
        file.flush()
        os.fsync(file.fileno())
    started.replace(path)
