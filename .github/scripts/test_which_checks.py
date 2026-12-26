import unittest

from which_checks import checks_needed

NOTHING = {"frontend": False, "backend": False, "receiver": False, "watcher": False}
FRONTEND = {**NOTHING, "frontend": True}
BACKEND = {**NOTHING, "backend": True}
RECEIVER = {**NOTHING, "receiver": True}
EVERYTHING = dict.fromkeys(NOTHING, True)


class WhichChecks(unittest.TestCase):
    def test_a_change_runs_only_the_checks_it_needs(self):
        for changed_files, expected in [
            (["README.md", "docs/GO_LIVE.md", "backend/cardlot/development/README.md"], NOTHING),
            (["README.md", "frontend/src/main.tsx"], FRONTEND),
            (["backend/cardlot/money.py"], BACKEND),
            (["backend/cardlot/money.py", "frontend/src/main.tsx"], {**BACKEND, "frontend": True}),
            (["receiver/src/index.js", "receiver/README.md"], RECEIVER),
            (["watcher/src/index.js"], {**NOTHING, "watcher": True}),
        ]:
            with self.subTest(changed_files):
                self.assertEqual(checks_needed(changed_files), expected)

    def test_anything_unclear_runs_everything(self):
        for changed_files in [[], [".github/workflows/checks.yml"], ["README.md", "scripts/start-cardlot.bat"]]:
            with self.subTest(changed_files):
                self.assertEqual(checks_needed(changed_files), EVERYTHING)


if __name__ == "__main__":
    unittest.main()
