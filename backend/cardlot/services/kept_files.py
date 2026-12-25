"""Finding a file that CARDLOT kept, by the name saved in the database."""

from __future__ import annotations

from pathlib import Path


def kept_file(files_dir: Path | None, folder: str, stored_name: str | None) -> Path | None:
    """The file, or None when it isn't there. None too when the name or a link leads out of ``folder``: anyone may put
    back a backup they changed themselves, and the names in it must never open another business's files (#443)."""
    if files_dir is None or not stored_name:
        return None
    inside = (files_dir / folder).resolve()
    try:
        path = (inside / stored_name).resolve()
        return path if path.is_file() and path.is_relative_to(inside) else None
    except (OSError, ValueError):  # a name no disk can have
        return None
