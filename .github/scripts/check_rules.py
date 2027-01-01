"""Keep the pages that every AI reads short and true (#669): the start page and the skills.

Fails when one is over 100 lines, a link or path in it leads nowhere, or a skill has no name or description. Run it from
the top folder of the repo.
"""

import re
import sys
from pathlib import Path

MOST_LINES = 100
LINK = re.compile(r"\]\(([^)#\s]+)[^)]*\)")
SKILL_PATH = re.compile(r"`(\.claude/skills/[^`]+)`")


def problems(top: Path) -> list[str]:
    skills = sorted((top / ".claude" / "skills").glob("*/SKILL.md"))
    found = []
    for page in [top / "AGENTS.md", *skills]:
        name = page.relative_to(top).as_posix()
        text = page.read_text(encoding="utf-8")
        if (lines := len(text.splitlines())) > MOST_LINES:
            found.append(f"{name} has {lines} lines. At most {MOST_LINES}: take something out first.")
        for link in LINK.findall(text):
            if "://" not in link and not (page.parent / link).exists():
                found.append(f"{name} links to {link}, which isn't there.")
        for path in SKILL_PATH.findall(text):
            if not (top / path).exists():
                found.append(f"{name} names {path}, which isn't there.")
        if page in skills:
            found += [f"{name} {problem}" for problem in _top_problems(text, page.parent.name)]
    return found


def _top_problems(text: str, folder: str) -> list[str]:
    top = re.match(r"---\n(.*?)\n---\n", text, re.DOTALL)
    fields = dict(re.findall(r"^(\w+): *(\S.*)$", top.group(1), re.MULTILINE)) if top else {}
    found = [f"has no {field}." for field in ("name", "description") if field not in fields]
    if fields.get("name", folder) != folder:
        found.append(f"is called {fields['name']}, and its folder {folder}.")
    return found


if __name__ == "__main__":
    found = problems(Path.cwd())
    print("\n".join(found) or "The start page and the skills are fine.")
    sys.exit(bool(found))
