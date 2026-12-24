"""Run with: python3 -m unittest discover .github/scripts"""

import unittest

from issue_order import (
    BLOCKED,
    CODEX,
    LUCAS,
    NEEDS_JESSE,
    NEXT_UP,
    PEOPLE_ONLY,
    Job,
    lists,
    next_jobs,
    page_with_lists,
    right_labels,
    with_defaults,
)


def job(number, *labels, step=0, waits_for=(), others_waiting=0):
    return Job(number, step, set(labels), list(waits_for), others_waiting)


class IssueOrderTest(unittest.TestCase):
    def test_closing_the_blocker_moves_next_up_on(self):
        waiting = job(320, "2 next", LUCAS, BLOCKED, waits_for=[300])
        blocker = job(300, "2 next", LUCAS, NEXT_UP)
        first = next_jobs([waiting, blocker])
        self.assertEqual(right_labels(waiting, first), {"2 next", LUCAS, BLOCKED})
        self.assertEqual(right_labels(blocker, first), {"2 next", LUCAS, NEXT_UP})

        waiting.waits_for = []  # 300 was closed, so it isn't among the open issues any more
        self.assertEqual(right_labels(waiting, next_jobs([waiting])), {"2 next", LUCAS, NEXT_UP})

    def test_priority_then_step_then_what_most_others_wait_for(self):
        jobs = [
            job(1, "3 after that", CODEX, step=1),
            job(2, "2 next", CODEX, step=2, others_waiting=9),
            job(3, "2 next", CODEX, step=1),
            job(4, "2 next", CODEX, step=1, others_waiting=2),
        ]
        self.assertEqual([each.number for each in sorted(jobs, key=lambda each: each.order)], [4, 3, 2, 1])
        self.assertEqual(next_jobs(jobs)[CODEX].number, 4)

    def test_waiting_for_jesse_or_a_person_is_never_next_up(self):
        jobs = [job(1, "1 now", LUCAS, NEEDS_JESSE), job(2, "1 now", PEOPLE_ONLY), job(3, "4 later", LUCAS)]
        self.assertEqual(next_jobs(jobs)[LUCAS].number, 3)

    def test_a_new_issue_goes_last_and_to_whoever_it_is_assigned_to(self):
        self.assertEqual(with_defaults(set(), ["ljshook70"]), {"4 later", LUCAS})
        self.assertEqual(with_defaults({CODEX, "2 next"}, ["Jessegangler"]), {CODEX, "2 next"})
        self.assertIn("## Nobody yet", lists([job(9, *with_defaults(set(), []))]))

    def test_only_the_lists_on_the_page_change(self):
        page = "top\n<!-- lists:start -->\nold\n<!-- lists:end -->\nrules"
        self.assertEqual(page_with_lists(page, "new"), "top\n<!-- lists:start -->\nnew\n<!-- lists:end -->\nrules")
        with self.assertRaises(ValueError):
            page_with_lists("no marks", "new")


if __name__ == "__main__":
    unittest.main()
