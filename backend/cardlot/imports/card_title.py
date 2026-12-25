"""Reads a card's details from its title: "2026 Topps Series 1 - Austin Wells #220 Purple Rainbow Foil /250 (RC)".

It only answers when it is sure. Whatever the title does not say, or says in two ways, is left out, so the field stays
blank for a person to fill in. Nothing here is a guess from how a card usually looks.

Most of our titles come from eBay's "year maker set - insert player #number parallel /run (RC)". For those, a word's
place says what it is. In the others only words the app knows are read (card_title_words.py and the lists in data/).
"""

from __future__ import annotations

import csv
import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources

from .card_title_words import (
    COLOURS_AND_LAST_NAMES,
    INSERTS,
    LAST_NAME_PREFIXES,
    MAKER_OF_SET,
    MAKERS,
    NAME_SUFFIXES,
    NOT_A_NAME,
    PARALLEL_HELPERS,
    PARALLEL_PHRASES,
    PARALLEL_WORDS,
    SETS,
    SETS_CLEAR_ANYWHERE,
)

# Put where a piece was read and taken out, so the words on each side of it do not run together.
GAP = " | "
# Put where the player's name was.
PLAYER = "¤"

REFERENCE_NUMBER = re.compile(r"\(\d{8,}\)")
GRADE = re.compile(
    r"""["(]?\b(PSA|BGS|BVG|Beckett|SGC|CGC|CSG|HGA|FCG)[\s-]*(10|[1-9](?:\.5)?)(?![\d./])[")]?""", re.IGNORECASE
)
# The names the Graded by box offers.
GRADERS = {"PSA": "PSA", "BGS": "Beckett", "BVG": "Beckett", "BECKETT": "Beckett", "SGC": "SGC", "CGC": "CGC"}
OTHER_GRADER = "Other"
DAY = re.compile(r"\b\d{1,2}/\d{1,2}/\d{2,4}\b")
PRINT_RUN = re.compile(r"(?<![\w/])#?(\d{1,4})?/(\d{1,5})(?![\w/])|(?<=[A-Za-z])/(\d{1,5})(?![\w/])")
CARD_NUMBER = re.compile(r"#\s?([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)(\.{2,})?")
YEAR = re.compile(r"(?<![\w-])((?:19|20)\d{2}(?:-(?:\d{4}|\d{2}))?)(?![\w-])")
ANNIVERSARY = re.compile(r"\b(\d+ years|anniversary|throwback|reprints?)\b", re.IGNORECASE)
TAGS = re.compile(r"\(([A-Z]{2,3}(?:,\s*[A-Z]{2,3})*),?\s*(?:\)|$)")
DASH = re.compile(r"\s+-\s*|\s*-\s+")

ROOKIE = re.compile(
    r"\bRC\b|\bRookie\b(?!\s+(?:of|debut|materials?|relics?|vision|patch|year|threads)\b)", re.IGNORECASE
)
AUTOGRAPH = re.compile(r"\b(autos?|autograph(?:s|ed)?|signatures?|signed)\b", re.IGNORECASE)
NOT_AN_AUTOGRAPH = re.compile(r"\b(facsimile|non-?auto|no auto|unsigned)\b", re.IGNORECASE)
RELIC = re.compile(r"\b(relics?|patch|memorabilia|game[- ]used|jersey|materials?|swatch)\b", re.IGNORECASE)
NOT_A_RELIC = re.compile(r"\b(new jersey|jersey (?:number|match|#))", re.IGNORECASE)
COLOR_MATCH = re.compile(r"\bcolou?r match\b", re.IGNORECASE)
NUMBER_MATCH = re.compile(r"\b(?:jersey )?number match\b", re.IGNORECASE)
FLAG_WORDS = re.compile(
    r"\b(RC|rookie card|on-?card|autos?|autograph(?:s|ed)?|signed|relics?|"
    r"(?:(?:spring training|opening day) )?patch|game[- ]used|colou?r match|"
    r"(?:jersey )?number match|numbered)\b",
    re.IGNORECASE,
)

SPORT_WORDS = {
    "Baseball": r"\b(MLB|baseball)\b",
    "Basketball": r"\b(W?NBA|basketball)\b",
    "Football": r"\b(NFL|football)\b",
    "Hockey": r"\b(NHL|hockey|young guns)\b",
    "Soccer": r"\b(FIFA|UEFA|soccer|world cup)\b",
    "Boxing / MMA": r"\b(UFC|MMA|boxing)\b",
    "Wrestling": r"\b(WWE|wrestling)\b",
}
MULTI_SPORT = "Multi-sport"  # a card that shows more than one
# Every sport a card can have, as SPORTS in the frontend's cardEditLogic.ts has them.
SPORTS = (*SPORT_WORDS, "Golf", "Tennis", "Racing", MULTI_SPORT)
# Topps uses these names only for baseball.
BASEBALL_SETS = {"Series 1", "Series 2", "Update Series", "Chrome Update Series"}
SPORT_BETWEEN = r"(?:\s+(?:NFL|NBA|MLB|baseball|basketball|football))??"


@dataclass(frozen=True)
class TitleFacts:
    """The names are the columns of ``models.Card``. Empty or False means the title does not surely say."""

    player: str = ""
    sport: str = ""
    year: str = ""
    manufacturer: str = ""
    set_name: str = ""
    card_number: str = ""
    insert_name: str = ""
    variation: str = ""
    team: str = ""
    print_run: str = ""
    is_rookie: bool = False
    is_autographed: bool = False
    is_relic: bool = False
    is_color_match: bool = False
    is_number_match: bool = False
    grader: str = ""
    grade: str = ""


def read_card_title(title: str) -> TitleFacts:
    text = REFERENCE_NUMBER.sub(" ", _plain(title))
    tags = {tag.strip() for found in TAGS.findall(text) for tag in found.split(",")}
    grader, grade, rest = _take_grade(TAGS.sub(GAP, text))
    print_run, rest = _take_print_run(DAY.sub(GAP, rest))
    year = _year(rest)
    maker = _maker(rest)
    set_name, rest, in_usual_order = _take_set(rest)
    card_number = _card_number(rest)
    team, team_sport, rest = _take_team(rest)
    player, player_sport, rest = _take_known_players(rest)
    if in_usual_order and card_number and not team and not player:
        player, rest = _take_unknown_player(rest)
    insert_name, rest = _take_insert(rest, in_usual_order)
    manufacturer = _maker_of_set(set_name, year) or maker
    return TitleFacts(
        player=player,
        sport=_sport(text, manufacturer, set_name, {player_sport, team_sport}),
        year=year,
        manufacturer=manufacturer,
        set_name=set_name,
        card_number=card_number,
        insert_name=insert_name,
        variation=_variation(rest, player, in_usual_order),
        team=team,
        print_run=print_run,
        is_rookie="RC" in tags or bool(ROOKIE.search(text)),
        is_autographed=_says(text, AUTOGRAPH, NOT_AN_AUTOGRAPH) or "AU" in tags,
        is_relic=_says(text, RELIC, NOT_A_RELIC) or "MEM" in tags,
        is_color_match=bool(COLOR_MATCH.search(text)),
        is_number_match=bool(NUMBER_MATCH.search(text)),
        grader=grader,
        grade=grade,
    )


def _plain(title: str) -> str:
    """Accents off, straight quotes, single spaces."""
    text = "".join(char for char in unicodedata.normalize("NFKD", title) if not unicodedata.combining(char))
    return " ".join(text.replace("’", "'").replace("…", "...").split())


def _says(text: str, pattern: re.Pattern[str], unless: re.Pattern[str]) -> bool:
    return bool(pattern.search(text)) and not unless.search(text)


def _the_only(values: Iterable[str]) -> str:
    """The value, when there is one; "" when there is none or they disagree."""
    different = set(values) - {""}
    return different.pop() if len(different) == 1 else ""


def _take_grade(text: str) -> tuple[str, str, str]:
    grades = {(GRADERS.get(company.upper(), OTHER_GRADER), grade) for company, grade in GRADE.findall(text)}
    grader, grade = grades.pop() if len(grades) == 1 else ("", "")
    return grader, grade, GRADE.sub(GAP, text)


def _take_print_run(text: str) -> tuple[str, str]:
    """How many were made: "/399", or "20/25" with the number stamped on this card. Not the card's own number."""
    runs = []
    for match in PRINT_RUN.finditer(text):
        stamped, made = match.group(1), match.group(2) or match.group(3)
        if stamped and int(stamped) > int(made):
            return "", text
        runs.append(f"{stamped or ''}/{made}")
    return _the_only(runs), PRINT_RUN.sub(GAP, text)


def _card_number(text: str) -> str:
    """After the #. A number the title cuts off ("#89BA-JWA...") is not whole, so it is left out."""
    return _the_only("" if cut_off else number for number, cut_off in CARD_NUMBER.findall(text))


def _year(text: str) -> str:
    """The first one when the title opens with it. Later years name an old design ("1991 Topps Chrome")."""
    years = YEAR.findall(text)
    opening = OPENING_YEAR.match(text)
    if opening:
        return opening.group(1)
    return "" if ANNIVERSARY.search(text) else _the_only(years)


def _maker(text: str) -> str:
    named = [maker for maker in MAKERS if _phrase(maker).search(text)]
    # "Panini Donruss": Donruss is one of Panini's sets now, and was its own maker before.
    return _the_only(named if len(named) == 1 else [maker for maker in named if maker != "Donruss"])


def _maker_of_set(set_name: str, year: str) -> str:
    for word, (maker, first_year, last_year) in MAKER_OF_SET.items():
        if word in set_name.casefold() and year and first_year <= int(year[:4]) <= last_year:
            return maker
    return ""


def _take_set(text: str) -> tuple[str, str, bool]:
    """The set, the title without it, and whether the title is in the usual "year maker set - ..." order."""
    usual = USUAL_ORDER.match(text)
    if usual and not _player_pattern().search(usual["set"]) and "#" not in usual["set"]:
        name = usual["set"].strip(" |")
        # "Bowman Inception AQUA - ...": the parallel is written after the set.
        known_set, _, last_word = name.rpartition(" ")
        if known_set.casefold() in SETS and last_word.casefold() in PARALLEL_WORDS:
            return SETS[known_set.casefold()], last_word + GAP + usual["rest"], True
        return SETS.get(name.casefold(), name), usual["rest"], True
    for pattern in (SET_AFTER_MAKER, SET_ANYWHERE):
        found = pattern.search(text)
        if found:
            name = SETS[found["set"].casefold()]
            return name, text[: found.start("set")] + GAP + text[found.end("set") :], False
    return "", text, False


def _take_team(text: str) -> tuple[str, str, str]:
    teams = _teams()
    found = {teams[match.casefold()] for match in _team_pattern().findall(text)}
    team, sport = found.pop() if len(found) == 1 else ("", "")
    return team, sport, _team_pattern().sub(GAP, text)


def _take_known_players(text: str) -> tuple[str, str, str]:
    """Every player in the title that the app knows, with commas between them, and their sport."""
    known = _players()
    names, sports = [], set()
    for match in _player_pattern().finditer(text):
        name, sport = known[_name_key(match.group("name"))]
        suffix = (match.group("suffix") or "").strip().rstrip(".")
        name_suffix = name.split()[-1].rstrip(".") if _has_suffix(name) else ""
        if suffix and suffix.casefold() != name_suffix.casefold():
            return "", "", text  # "Gary Payton II" is not Gary Payton
        if name_suffix and not suffix:
            name = name.rsplit(" ", 1)[0]
        if name not in names:
            names.append(name)
        sports.add(sport)
    sport = sports.pop() if len(sports) == 1 else ""
    return ", ".join(names), sport, _player_pattern().sub(PLAYER, text)


def _take_unknown_player(text: str) -> tuple[str, str]:
    """A name the app does not know, when it is all that stands between the set (or a known insert) and the #."""
    before, after = text.split("#", 1)
    before = _inserts_at_start().sub("", before)
    name = before.strip(" |")
    if not _reads_as_a_name(name):
        return "", text
    return name, text[: text.index(name)] + PLAYER + " #" + after


def _reads_as_a_name(text: str) -> bool:
    words = text.split()
    if words and words[-1].casefold() in NAME_SUFFIXES:
        words = words[:-1]
    core = [word for word in words if word.casefold() not in LAST_NAME_PREFIXES]
    return len(core) == 2 and all(NAME_WORD.match(word) and not _is_card_word(word) for word in core)


def _is_card_word(word: str) -> bool:
    word = word.casefold()
    return word in NOT_A_NAME or word in PARALLEL_WORDS or word in PARALLEL_HELPERS or word in SETS


def _take_insert(text: str, in_usual_order: bool) -> tuple[str, str]:
    """In the usual order it is what stands before the player. Otherwise only inserts the app knows are read."""
    if in_usual_order and PLAYER in text:
        before, after = text.split(PLAYER, 1)
        name = before.strip(" |")
        # "Pink Speckle Ketel Marte #220" names the parallel there, not an insert.
        if name and "|" not in name and "#" not in name and _parallels(name) != [name]:
            return name, PLAYER + after
        return "", text
    found = [match.group() for match in _insert_pattern().finditer(text)]
    name = found[0] if len({each.casefold() for each in found}) == 1 else ""
    return name, _insert_pattern().sub(GAP, text)


def _variation(text: str, player: str, in_usual_order: bool) -> str:
    """The one parallel the title names. A cut off or doubtful ("ICE?") title may not give all of its name."""
    if "?" in text:
        return ""
    if in_usual_order and not player and "#" in text:
        text = text[text.index("#") :]  # the words before it have a name the app could not read
    text = FLAG_WORDS.sub(GAP, CARD_NUMBER.sub(GAP, text)).strip(" |")
    cut_off = text.endswith("..")
    text = text.rstrip(". ")
    names = _parallels(text)
    if len({name.casefold() for name in names}) != 1 or (cut_off and text.endswith(names[-1])):
        return ""
    if not player and names[0].casefold() in COLOURS_AND_LAST_NAMES and not in_usual_order:
        return ""
    return names[0]


def _parallels(text: str) -> list[str]:
    """Each run of parallel words, such as "Purple Rainbow Foil"."""
    return [
        match.group().strip()
        for match in _parallel_pattern().finditer(text)
        if PARALLEL_WORDS & set(match.group().casefold().split()) or _parallel_phrase_pattern().search(match.group())
    ]


def _sport(text: str, manufacturer: str, set_name: str, sports: set[str]) -> str:
    said = {sport for sport, words in SPORT_WORDS.items() if re.search(words, text, re.IGNORECASE)}
    if manufacturer == "Topps" and set_name in BASEBALL_SETS:
        said.add("Baseball")
    return _the_only(said | sports)


def _any_of(phrases: Iterable[str]) -> str:
    """A pattern for any of the phrases as whole words, longest first so "Bowman Chrome" wins over "Bowman"."""
    longest_first = sorted(set(phrases), key=len, reverse=True)
    return r"(?<![\w'-])(?:" + "|".join(re.escape(phrase) for phrase in longest_first) + r")(?![\w'])"


def _phrase(phrase: str) -> re.Pattern[str]:
    return re.compile(_any_of([phrase]), re.IGNORECASE)


ANY_MAKER = _any_of(MAKERS)
OPENING_YEAR = re.compile(rf"^[\s|!]*(?:{ANY_MAKER}\s+)?{YEAR.pattern}", re.IGNORECASE)
USUAL_ORDER = re.compile(
    rf"^[\s|!]*{YEAR.pattern}\s+(?:{ANY_MAKER}|(?={_any_of(SETS_CLEAR_ANYWHERE)}))(?P<set>.*?)(?:{DASH.pattern})(?P<rest>.+)$",
    re.IGNORECASE,
)
SET_AFTER_MAKER = re.compile(
    rf"(?:{ANY_MAKER}|^[\s|!]*{YEAR.pattern})(?:\s+{YEAR.pattern})?{SPORT_BETWEEN}\s+(?P<set>{_any_of(SETS)})",
    re.IGNORECASE,
)
SET_ANYWHERE = re.compile(rf"(?P<set>{_any_of(SETS_CLEAR_ANYWHERE)})", re.IGNORECASE)
NAME_WORD = re.compile(r"^[A-Z][A-Za-z.'-]+$")


@lru_cache
def _insert_pattern() -> re.Pattern[str]:
    return re.compile(_any_of(INSERTS), re.IGNORECASE)


@lru_cache
def _inserts_at_start() -> re.Pattern[str]:
    return re.compile(rf"^[\s|]*{_any_of(INSERTS)}", re.IGNORECASE)


@lru_cache
def _parallel_phrase_pattern() -> re.Pattern[str]:
    return re.compile(_any_of(PARALLEL_PHRASES), re.IGNORECASE)


@lru_cache
def _parallel_pattern() -> re.Pattern[str]:
    word = _any_of([*PARALLEL_PHRASES, *PARALLEL_WORDS, *PARALLEL_HELPERS])
    return re.compile(rf"{word}(?:\s+{word})*", re.IGNORECASE)


def _data_rows(file_name: str) -> list[dict[str, str]]:
    text = resources.files("cardlot.data").joinpath(file_name).read_text(encoding="utf-8")
    return list(csv.DictReader(text.splitlines()))


def _name_key(name: str) -> str:
    """ "De'Aaron", "CJ" and "Gilgeous-Alexander" are written many ways."""
    return re.sub(r"[^a-z]", "", name.casefold())


def _has_suffix(name: str) -> bool:
    return name.split()[-1].casefold() in NAME_SUFFIXES


def _without_suffix(name: str) -> str:
    return name.rsplit(" ", 1)[0] if _has_suffix(name) else name


@lru_cache
def _players() -> dict[str, tuple[str, str]]:
    """Name without its Jr. or III -> the name as the list has it, and the sport ("" when they played two)."""
    return {
        _name_key(_without_suffix(row["player"])): (row["player"], row["sport"]) for row in _data_rows("players.csv")
    }


@lru_cache
def _player_pattern() -> re.Pattern[str]:
    names = sorted((_without_suffix(name) for name, _sport in _players().values()), key=len, reverse=True)
    suffixes = "|".join(sorted((suffix for suffix in NAME_SUFFIXES if "." not in suffix), key=len, reverse=True))
    return re.compile(
        rf"(?<![\w'-])(?P<name>{'|'.join(map(_loosely, names))})(?P<suffix>\s+(?:{suffixes})\b\.?)?(?![\w'-])",
        re.IGNORECASE,
    )


def _loosely(name: str) -> str:
    """The name with or without its dots and apostrophes, and with a space for a hyphen."""
    letters = re.sub(r"[.']", "", name)
    return "".join(r"[\s-]+" if char in " -" else rf"{char}[.']?" for char in letters)


@lru_cache
def _teams() -> dict[str, tuple[str, str]]:
    """Full names, and the nicknames only one team has and that mean nothing else on a card."""
    named = {}
    for row in _data_rows("teams.csv"):
        for name in (row["team"], row["nickname"]):
            if name:
                named[name.casefold()] = (row["team"], row["sport"])
    return named


def teams_by_sport() -> dict[str, list[dict[str, str]]]:
    """Each sport's teams as the Team box offers them (#484), from the same file titles are read with."""
    found: dict[str, list[dict[str, str]]] = {}
    for row in _data_rows("teams.csv"):
        found.setdefault(row["sport"], []).append({"team": row["team"], "nickname": row["nickname"] or ""})
    return {sport: sorted(teams, key=lambda each: each["team"]) for sport, teams in found.items()}


def sport_named(words: str) -> str:
    """The sport that a cell with only a sport or a league means: "MLB" is Baseball. "" when it isn't a clear one."""
    for sport in SPORTS:
        league = SPORT_WORDS.get(sport)
        if words.casefold() == sport.casefold() or (league and re.fullmatch(league, words, re.IGNORECASE)):
            return sport
    return ""


def sport_of_team(team: str) -> str:
    """ "" for a team that isn't in the file, such as an old or a local one."""
    return _teams().get(team.strip().casefold(), ("", ""))[1]


def is_wrong_sport(sport: str, team: str) -> bool:
    """A team that belongs to another sport. ``wrongSport`` in the frontend's teams.ts says the same (#484)."""
    if sport not in SPORTS or sport == MULTI_SPORT:
        return False
    return sport_of_team(team) not in ("", sport)


@lru_cache
def _team_pattern() -> re.Pattern[str]:
    return re.compile(_any_of(_teams()), re.IGNORECASE)
