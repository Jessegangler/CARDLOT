"""Decide which checks a change needs, from the names of the files it changed (Jesse, December 24).

Reads one file name per line and prints the outputs for .github/workflows/checks.yml. Notes need no tests, screens need
the frontend's, the server the backend's, and the receiver for eBay's notices and the watcher their own. Anything else,
or no list at all, runs everything.
"""

import sys

PARTS = ("frontend", "backend", "receiver", "watcher")


def checks_needed(changed_files: list[str]) -> dict[str, bool]:
    needed = dict.fromkeys(PARTS, not changed_files)
    for name in changed_files:
        if name.endswith(".md"):
            continue
        folder = name.split("/")[0]
        for part in [folder] if folder in PARTS else PARTS:
            needed[part] = True
    return needed


if __name__ == "__main__":
    for side, is_needed in checks_needed(sys.stdin.read().splitlines()).items():
        print(f"{side}={str(is_needed).lower()}")
