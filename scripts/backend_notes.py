"""Rebuild docs/backend-notes.md from the BACKEND comments in the frontend views.

Usage (from the repo root):  python3 scripts/backend_notes.py
"""

import collections
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "src"

notes: dict[str, list[tuple[str, str]]] = collections.OrderedDict()
for path in sorted(SRC.rglob("*")):
    if path.suffix not in (".tsx", ".ts", ".js"):
        continue
    rel = path.relative_to(ROOT / "frontend")
    feature = rel.parts[2] if rel.parts[1] == "features" else "app"
    for match in re.finditer(r"/\*\s*(BACKEND.*?)\*/", path.read_text(), re.S):
        notes.setdefault(feature, []).append((str(rel), " ".join(match.group(1).split())))

lines = [
    "# Backend notes",
    "",
    "Every screen in the mockup carried a BACKEND note saying what the real server must provide.",
    "They live as comments next to the view they describe. This page indexes them by feature so the API",
    "can be planned in one place. Regenerate with `python3 scripts/backend_notes.py` after editing a note.",
    "",
]
for feature, items in notes.items():
    lines += [f"## {feature}", ""] + [f"- `{p}`: {text}" for p, text in items] + [""]
(ROOT / "docs" / "backend-notes.md").write_text("\n".join(lines))
print(f"{sum(len(v) for v in notes.values())} notes written to docs/backend-notes.md")
