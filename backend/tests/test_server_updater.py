"""Updating the businesses on a server in waves (#445). Real versions in git, on a pretend server. Made-up businesses."""

import json

import pytest
from test_update_steps import commit, git, repos  # noqa: F401 (repos is a fixture)

from cardlot.front_desk.versions import Versions
from cardlot.server_updater import BUILT, SETUP_CHANGED, ServerUpdater, businesses_here, one_step
from cardlot.services.update_steps import UpdateFailed, UpdateStopped


class PowerCut(BaseException):
    """Nothing in the updater may catch this."""


class PretendServer:
    """A business's books are a list of what was done in them. Opening with a new version changes them too."""

    def __init__(self, versions, code, number_of_businesses):
        self.versions, self.code = versions, code
        self.books = {number: ["entered before"] for number in range(1, number_of_businesses + 1)}
        self.running, self.saved = set(self.books), {}
        self.does_not_open = set()  # (business, version)
        self.fails, self.cut_at, self.desk_opens = set(), "", True

    def businesses(self):
        return sorted(self.books)

    def open(self, number):
        version = self.versions.of(number)
        if self.versions.is_kept_closed(number):
            return False
        if (number, version) in self.does_not_open:
            self.books[number].append("half changed")
            return False
        self._cut("open")
        self.running.add(number)
        return True

    def close(self, number):
        self.running.discard(number)

    def back_up(self, number):
        self._cut("back up")
        assert number not in self.running
        if "back up" in self.fails:
            raise UpdateFailed("TEST the disk is full.")
        file = self.code.parent / f"backup-{number}.json"
        file.write_text(json.dumps(self.books[number]))
        return file

    def restore(self, number, backup):
        assert number not in self.running and backup.name == f"backup-{number}.json"
        self._cut("restore")
        if "restore" in self.fails:
            raise UpdateFailed("TEST the backup can't be read.")
        self.books[number] = json.loads(backup.read_text())

    def build(self, version):
        folder = self.versions.folder(version)
        git(self.code, "worktree", "add", "-q", "--detach", str(folder), version)
        for assets in (folder / "frontend/dist/assets", self.versions.root / "screens/assets"):
            assets.mkdir(parents=True, exist_ok=True)
            (assets / f"{version}.js").touch()
        (folder / BUILT).touch()

    def restart_desk(self):
        self.running = {each for each in self.books if self.open(each)}
        return self.desk_opens and self.running == set(self.books)

    def _cut(self, where):
        if where == self.cut_at:
            self.cut_at = ""
            raise PowerCut


class Tried:
    """A server with some businesses on the old version, and a newer one on GitHub."""

    def __init__(self, repos, tmp_path, number_of_businesses):  # noqa: F811
        self.github, self.code = repos
        self.versions = Versions(tmp_path / "versions")
        self.versions.root.mkdir()
        self.server = PretendServer(self.versions, self.code, number_of_businesses)
        self.old = git(self.code, "rev-parse", "HEAD")
        self.server.build(self.old)
        self.versions.use_at_desk(self.old)
        self.new = self.newer("TEST newer")

    def newer(self, title):
        return commit(self.github, "backend/TEST.py", f"# {title}\n", title)

    @property
    def updater(self):
        """A new one each time, as the command is."""
        self.said = []
        return ServerUpdater(self.server, self.versions, self.code, str(self.github), self.said.append)

    def step(self, newest=False):
        one_step(self.updater, newest, lambda _question: True)

    def on(self, version):
        return [each for each in self.server.businesses() if self.versions.of(each) == version]


@pytest.fixture
def six(repos, tmp_path):  # noqa: F811
    return Tried(repos, tmp_path, 6)


def test_one_gets_it_first_then_a_few_then_all_and_the_front_desk_last(six):
    six.step()
    assert six.on(six.new) == [1] and six.versions.of_desk() == six.old
    six.newer("TEST even newer, which has to wait")
    six.step()
    assert six.on(six.new) == [1, 2, 3, 4] and six.server.running == set(range(1, 7))
    six.step()
    assert six.on(six.new) == [1, 2, 3, 4, 5, 6] and six.versions.of_desk() == six.new
    assert git(six.code, "rev-parse", "HEAD") == six.new
    six.step()
    assert six.on(six.new) == [2, 3, 4, 5, 6]  # and the newest starts at the first one again


def test_a_broken_one_stops_at_the_first_business_and_the_others_never_knew(six):
    six.server.does_not_open = {(1, six.new)}
    with pytest.raises(UpdateFailed, match="Nobody else got this version"):
        six.step()
    assert six.on(six.old) == [1, 2, 3, 4, 5, 6] and six.server.running == set(range(1, 7))
    assert six.server.books[1] == ["entered before"]

    better = six.newer("TEST that mistake is gone")
    six.step()
    assert six.on(better) == [1]


def test_one_that_can_not_have_it_keeps_its_own_and_the_rest_go_on(six):
    six.server.does_not_open = {(3, six.new)}
    for _ in range(3):
        six.step()
    assert six.on(six.old) == [3] and six.versions.of_desk() == six.new
    assert six.server.books[3] == ["entered before"] and six.server.running == set(range(1, 7))
    assert any("stay on the version they had" in line and "3" in line for line in six.said)
    assert six.versions.folder(six.old).exists()  # still used


def test_without_a_backup_nothing_changes(six):
    six.server.fails = {"back up"}
    with pytest.raises(UpdateFailed, match="The backup failed"):
        six.step()
    assert six.on(six.old) == [1, 2, 3, 4, 5, 6] and six.server.running == set(range(1, 7))


@pytest.mark.parametrize("where", ["back up", "open"])
def test_cut_off_halfway_it_goes_on_the_next_time(six, where):
    six.server.cut_at = where
    with pytest.raises(PowerCut):
        six.step()
    six.step()
    six.step()
    assert six.on(six.new) == ([1, 2, 3, 4] if where == "back up" else [1, 2, 3, 4, 5, 6])
    assert six.server.running == set(range(1, 7))
    assert all(books == ["entered before"] for books in six.server.books.values())


def test_what_was_entered_after_an_update_only_goes_when_asked(six):
    six.step()
    six.server.books[1].append("entered since")
    with pytest.raises(UpdateStopped, match="no version from before"):
        six.updater.go_back(2)
    six.updater.go_back(1)
    assert six.on(six.old) == [1, 2, 3, 4, 5, 6] and six.server.books[1] == ["entered before"]


def test_going_back_that_was_cut_off_or_failed_can_be_done_again(six):
    six.step()
    six.server.books[1].append("changed by the new version")
    six.server.cut_at = "restore"
    with pytest.raises(PowerCut):
        six.updater.go_back(1)
    six.server.fails = {"restore"}
    with pytest.raises(UpdateFailed, match="--go-back 1"):
        six.updater.settle()
    six.server.fails = set()
    six.updater.go_back(1)
    assert six.server.books[1] == ["entered before"] and 1 in six.server.running


def test_what_was_entered_after_going_back_was_cut_off_is_never_lost(six):
    """The server starts again halfway, so the front desk opens everything it may."""
    six.step()
    six.server.cut_at = "restore"
    with pytest.raises(PowerCut):
        six.updater.go_back(1)
    six.server.restart_desk()
    assert six.server.running == {2, 3, 4, 5, 6}  # nobody can work in books that are about to be replaced
    six.updater.settle()
    assert six.server.running == set(range(1, 7)) and six.server.books[1] == ["entered before"]
    six.server.books[1].append("entered since")
    six.step()
    assert "entered since" in six.server.books[1]


def test_nothing_newer_starts_while_a_business_waits_for_its_books(six):
    six.server.does_not_open, six.server.fails = {(1, six.new)}, {"restore"}
    with pytest.raises(UpdateFailed, match="--go-back 1"):
        six.step()
    six.newer("TEST that mistake is gone")
    with pytest.raises(UpdateStopped, match="waits for its books"):
        six.step()
    six.server.fails = set()
    six.updater.go_back(1)
    assert six.server.books[1] == ["entered before"] and six.server.running == set(range(1, 7))
    six.step()


def test_without_the_backup_going_back_closes_nothing(six):
    six.step()
    (six.code.parent / "backup-1.json").unlink()
    with pytest.raises(UpdateStopped, match="is gone. Nothing was changed"):
        six.updater.go_back(1)
    assert six.on(six.new) == [1] and 1 in six.server.running


def test_leaving_a_version_with_a_mistake_for_the_newest(six):
    six.step()
    better = six.newer("TEST that mistake is gone")
    six.step(newest=True)
    assert six.on(better) == [1] and six.on(six.old) == [2, 3, 4, 5, 6]


def test_a_front_desk_that_does_not_open_gets_its_version_back(repos, tmp_path):  # noqa: F811
    one = Tried(repos, tmp_path, 1)
    one.server.desk_opens = False
    with pytest.raises(UpdateFailed, match="front desk did not open"):
        one.step()
    assert one.on(one.new) == [1] and one.versions.of_desk() == one.old
    one.server.desk_opens = True
    one.step()
    assert one.versions.of_desk() == one.new


def test_versions_nobody_needs_are_deleted(repos, tmp_path):  # noqa: F811
    one = Tried(repos, tmp_path, 1)
    commit(one.github, "scripts/server/TEST.service", "TEST\n", "TEST a service")
    one.step()
    assert SETUP_CHANGED in one.said and one.versions.folder(one.old).exists()  # the way back
    middle = one.versions.of(1)
    newest = one.newer("TEST newest")
    one.step()
    kept = {middle, newest}
    assert not one.versions.folder(one.old).exists()
    assert {file.stem for file in (one.versions.root / "screens/assets").iterdir()} == kept


def test_a_server_without_businesses_updates_the_front_desk(repos, tmp_path):  # noqa: F811
    none = Tried(repos, tmp_path, 0)
    none.step()
    assert none.versions.of_desk() == none.new
    assert businesses_here(tmp_path / "not there") == []
