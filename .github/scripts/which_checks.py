"""Decide which checks a change needs, from the names of the files it changed (Jesse, December 24).

Reads one file name per line and prints the outputs for .github/workflows/checks.yml. Notes need no tests, screens need
the frontend's and the server the backend's. Anything else, or no list at all, runs everything.
"""

import sys


def checks_needed(changed_files: list[str]) -> dict[str, bool]:
    needed = {"frontend": not changed_files, "backend": not changed_files}
    for name in changed_files:
        if name.endswith(".md"):
            continue
        in_frontend, in_backend = name.startswith("frontend/"), name.startswith("backend/")
        unclear = not in_frontend and not in_backend
        needed["frontend"] |= in_frontend or unclear
        needed["backend"] |= in_backend or unclear
    return needed


if __name__ == "__main__":
    for side, is_needed in checks_needed(sys.stdin.read().splitlines()).items():
        print(f"{side}={str(is_needed).lower()}")
