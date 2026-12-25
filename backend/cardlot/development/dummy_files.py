"""DEVELOPMENT TOOLS (#475): the inventory files of the made-up businesses, for testers to load and download.

They are the same files the tests use (data/made_up_businesses/README.md). A folder added there shows up by itself.
"""

from __future__ import annotations

import importlib
import json
import tempfile
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from ..errors import NotFound

FOLDER = Path(__file__).resolve().parents[1] / "data" / "made_up_businesses"
READY_MADE = "inventory.csv"
PACKAGE = "cardlot.data.made_up_businesses"


@dataclass(frozen=True)
class DummyFile:
    name: str
    business: str
    about: str
    cards: int
    cost_cents: int


def dummy_files() -> list[DummyFile]:
    return [_described(about.parent) for about in sorted(FOLDER.glob("*/about.json"))]


@cache  # an Excel file made twice is not the same file to the importer, because it has the time in it
def inventory_file(name: str) -> tuple[str, bytes]:
    """The file's name and what is in it. Some are made here, from the folder's inventory.py."""
    if name not in {file.name for file in dummy_files()}:
        raise NotFound("There is no dummy file with that name.")
    ready_made = FOLDER / name / READY_MADE
    if ready_made.exists():
        return f"{name} {READY_MADE}", ready_made.read_bytes()
    with tempfile.TemporaryDirectory() as scratch:
        built: Path = importlib.import_module(f"{PACKAGE}.{name}.inventory").build(Path(scratch))
        return built.name, built.read_bytes()


def _described(folder: Path) -> DummyFile:
    about, expected = (json.loads((folder / file).read_text("utf-8")) for file in ("about.json", "expected.json"))
    inventory = expected["inventory_file"]
    return DummyFile(
        folder.name, about["business"], about["about_the_file"], inventory["cards"], inventory["cost_cents"]
    )
