"""Puts "blocked" and "next up" on the right issues, and writes everyone's list on the START HERE issue.

Run by .github/workflows/issue-order.yml. It works everything out again from the open issues each time, so a missed run
or a label changed by hand is put right by the next one. It never opens, closes or assigns an issue.

Only issue numbers go on the page, never a title: anyone can open an issue in this public repo.
"""

from __future__ import annotations

import json
import os
import re
import urllib.request
from dataclasses import dataclass
from urllib.parse import quote

START_HERE = 465
LISTS_START = "<!-- lists:start -->"
LISTS_END = "<!-- lists:end -->"

BLOCKED = "blocked"
NEXT_UP = "next up"
NEEDS_JESSE = "needs Jesse"
PEOPLE_ONLY = "people only"
# Pages to read, not work to do: the plan, START HERE and Jaren's testing checklist.
NOT_A_JOB = {"guide", "needs-testing"}

PRIORITIES = ["1 now", "2 next", "3 after that", "4 later"]
LUCAS, JAREN, JESSE, CODEX = "Lucas's Claude", "Jaren's Claude", "Jesse's Claude", "codex"
OWNERS = {LUCAS: LUCAS, JAREN: JAREN, JESSE: JESSE, CODEX: "Codex"}
OWNER_BY_LOGIN = {"ljshook70": LUCAS, "Jspot113": JAREN, "Jessegangler": JESSE}

STEP_IN_TITLE = re.compile(r"^Step (\d+)\b")
ISSUES_PER_PAGE = 100


@dataclass
class Job:
    number: int
    step: int  # 0 when the title has none, so older work comes before the plan's steps
    labels: set[str]
    waits_for: list[int]  # only the ones still open
    others_waiting: int

    @property
    def priority(self) -> int:
        return min(PRIORITIES.index(label) for label in self.labels if label in PRIORITIES)

    @property
    def owner(self) -> str | None:
        return next((owner for owner in OWNERS if owner in self.labels), None)

    @property
    def can_start(self) -> bool:
        return not self.waits_for and not self.labels & {NEEDS_JESSE, PEOPLE_ONLY}

    @property
    def order(self) -> tuple[int, int, int, int]:
        """Priority, then step. Within a step, what most others wait for goes first."""
        return (self.priority, self.step, -self.others_waiting, self.number)


def with_defaults(labels: set[str], logins: list[str]) -> set[str]:
    """A new issue without a priority goes last, and belongs to the Claude of whoever it is assigned to."""
    complete = set(labels)
    if not complete & set(PRIORITIES):
        complete.add(PRIORITIES[-1])
    if not complete & {*OWNERS, PEOPLE_ONLY}:
        complete.update([OWNER_BY_LOGIN[login] for login in logins if login in OWNER_BY_LOGIN][:1])
    return complete


def next_jobs(jobs: list[Job]) -> dict[str, Job]:
    """The first job each owner can start. An owner whose jobs all wait isn't in it."""
    first: dict[str, Job] = {}
    for job in sorted(jobs, key=lambda job: job.order):
        if job.owner and job.can_start:
            first.setdefault(job.owner, job)
    return first


def right_labels(job: Job, first: dict[str, Job]) -> set[str]:
    labels = job.labels - {BLOCKED, NEXT_UP}
    if job.waits_for:
        labels.add(BLOCKED)
    if job in first.values():
        labels.add(NEXT_UP)
    return labels


def _line(job: Job, first: dict[str, Job]) -> str:
    if job.waits_for:
        return f"- #{job.number} · ⛔ waits for {', '.join(f'#{number}' for number in job.waits_for)}"
    if NEEDS_JESSE in job.labels:
        return f"- #{job.number} · 🟪 needs Jesse"
    return f"- #{job.number} · ▶️ **next up**" if job in first.values() else f"- #{job.number}"


def lists(jobs: list[Job]) -> str:
    jobs = sorted(jobs, key=lambda job: job.order)
    first = next_jobs(jobs)
    lines = ["## Next up, right now", ""]
    for owner, name in OWNERS.items():
        now = f"#{first[owner].number}" if owner in first else "nothing can start, so wait"
        lines.append(f"- **{name}:** {now}")

    for_people = [job for job in jobs if PEOPLE_ONLY in job.labels]
    from_jesse = [job for job in jobs if NEEDS_JESSE in job.labels]
    lines += ["", "## For people", "", *(f"- #{job.number}" for job in for_people)]
    if from_jesse:
        lines += ["", "**Jesse: these wait for an answer or a file from you**"]
        lines += [f"- #{job.number}" for job in from_jesse]

    for owner, name in {**OWNERS, None: "Nobody yet"}.items():
        own = [job for job in jobs if job.owner == owner and job not in for_people]
        if not own:
            continue
        lines += ["", f"## {name}"]
        for index, priority in enumerate(PRIORITIES):
            in_priority = [_line(job, first) for job in own if job.priority == index]
            if in_priority:
                lines += ["", f"**{priority}**", *in_priority]
    return "\n".join(lines)


def page_with_lists(page: str, new_lists: str) -> str:
    before, found_start, rest = page.partition(LISTS_START)
    _, found_end, after = rest.partition(LISTS_END)
    if not found_start or not found_end:
        raise ValueError(f"#{START_HERE} has lost its {LISTS_START} and {LISTS_END} marks.")
    return f"{before}{LISTS_START}\n{new_lists}\n{LISTS_END}{after}"


def _github(method: str, path: str, body: dict | None = None):
    request = urllib.request.Request(
        f"{os.environ.get('GITHUB_API_URL', 'https://api.github.com')}/repos/{os.environ['GITHUB_REPOSITORY']}/{path}",
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={
            "Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}",
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def _open_issues() -> list[dict]:
    issues, page = [], 1
    while batch := _github("GET", f"issues?state=open&per_page={ISSUES_PER_PAGE}&page={page}"):
        issues += [issue for issue in batch if "pull_request" not in issue]
        page += 1
    return issues


def _job(issue: dict) -> Job:
    links = issue["issue_dependencies_summary"]
    waits_for = []
    if links["blocked_by"]:
        blockers = _github("GET", f"issues/{issue['number']}/dependencies/blocked_by?per_page={ISSUES_PER_PAGE}")
        waits_for = sorted(blocker["number"] for blocker in blockers if blocker["state"] == "open")
    step = STEP_IN_TITLE.match(issue["title"])
    return Job(
        number=issue["number"],
        step=int(step[1]) if step else 0,
        labels=with_defaults(_labels(issue), [person["login"] for person in issue["assignees"]]),
        waits_for=waits_for,
        others_waiting=links["blocking"],
    )


def _labels(issue: dict) -> set[str]:
    return {label["name"] for label in issue["labels"]}


def main() -> None:
    issues = {issue["number"]: issue for issue in _open_issues()}
    jobs = [_job(issue) for issue in issues.values() if not _labels(issue) & NOT_A_JOB]
    first = next_jobs(jobs)
    for job in jobs:
        now, right = _labels(issues[job.number]), right_labels(job, first)
        # One label at a time, so a label someone adds during this run isn't lost.
        for label in sorted(right - now):
            _github("POST", f"issues/{job.number}/labels", {"labels": [label]})
        for label in sorted(now - right):
            _github("DELETE", f"issues/{job.number}/labels/{quote(label)}")
        if right != now:
            print(f"#{job.number}: added {sorted(right - now)}, took off {sorted(now - right)}")

    page = _github("GET", f"issues/{START_HERE}")["body"].replace("\r\n", "\n")
    new_page = page_with_lists(page, lists(jobs))
    if new_page != page:
        _github("PATCH", f"issues/{START_HERE}", {"body": new_page})
        print(f"#{START_HERE}: lists written again")


if __name__ == "__main__":
    main()
