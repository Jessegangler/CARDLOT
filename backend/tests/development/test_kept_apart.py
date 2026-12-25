"""DEVELOPMENT TOOLS (#258, #475: the Beta testing page of the practice copy): nothing outside the development folders may use them, except the lines marked
"DEVELOPMENT TOOLS", so deleting the folders and those lines leaves CARDLOT whole."""

import re
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2] / "cardlot"
FRONTEND = Path(__file__).resolve().parents[3] / "frontend" / "src"
MARK = "DEVELOPMENT TOOLS"


def uses_outside(root: Path, inside: Path, pattern: str, suffixes: tuple[str, ...]) -> list[str]:
    found = []
    for path in root.rglob("*"):
        if path.suffix not in suffixes or inside in path.parents:
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            if re.search(pattern, line) and MARK not in line:
                found.append(f"{path.relative_to(root)}:{number}")
    return found


def test_the_server_uses_the_development_folder_only_on_marked_lines():
    assert (
        uses_outside(BACKEND, BACKEND / "development", r"\bdevelopment\b.*import|import.*\bdevelopment\b", (".py",))
        == []
    )


def test_the_screens_use_the_development_folder_only_on_marked_lines():
    if not FRONTEND.is_dir():
        return  # a copy without the frontend
    outside = uses_outside(
        FRONTEND, FRONTEND / "features" / "development", r"""from\s+["'][^"']*/development/""", (".ts", ".tsx")
    )
    assert outside == []


def test_the_marked_lines_are_few():
    marked = [
        path
        for root in (BACKEND, FRONTEND)
        if root.is_dir()
        for path in root.rglob("*")
        if path.suffix in (".py", ".ts", ".tsx")
        and "development" not in path.parts
        and MARK in path.read_text(encoding="utf-8")
    ]
    assert sorted(path.name for path in marked) == ["SettingsView.tsx", "api.py", "pageAddress.ts"]
