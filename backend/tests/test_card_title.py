"""Reading card titles. The rule under test: a detail the title does not surely give stays blank."""

import csv
from dataclasses import asdict
from importlib import resources

import pytest

from cardlot.imports.card_title import read_card_title


def said(title):
    """Only what the title gave."""
    return {name: value for name, value in asdict(read_card_title(title)).items() if value}


def test_the_usual_listing_title_is_read_in_full():
    assert said("2025-26 Topps Chrome - Go Time LeBron James #GT-3 Magenta Refractor 12/399 (RC)") == {
        "player": "LeBron James",
        "sport": "Basketball",
        "year": "2025-26",
        "manufacturer": "Topps",
        "set_name": "Chrome",
        "card_number": "GT-3",
        "insert_name": "Go Time",
        "variation": "Magenta Refractor",
        "print_run": "12/399",
        "is_rookie": True,
    }


def test_a_title_in_any_order_gives_only_the_words_the_app_knows():
    assert said("Stephen Curry Golden State Warriors 2025 Topps Finest Mystery Words Blue /150 PSA 9") == {
        "player": "Stephen Curry",
        "sport": "Basketball",
        "year": "2025",
        "manufacturer": "Topps",
        "set_name": "Finest",
        "variation": "Blue",
        "team": "Golden State Warriors",
        "print_run": "/150",
        "grader": "PSA",
        "grade": "9",
    }


@pytest.mark.parametrize("title", ["", "TEST mystery card", "PLACEHOLDER", "Mike White auto?"])
def test_an_unclear_title_gives_no_names(title):
    assert not {"player", "sport", "year", "manufacturer", "set_name", "variation"} & said(title).keys()


@pytest.mark.parametrize(
    ("title", "field", "value"),
    [
        # The set's year, not the old design's.
        ("2026 Topps Series 1 - 1991 Topps Chrome Silver Pack Mike Trout", "year", "2026"),
        ("75 Years 1991 Topps Mike Trout /91", "year", ""),
        # A player the app does not know is read only where the name stands alone.
        ("2025 Topps Chrome - Sam Testman #12 (RC)", "player", "Sam Testman"),
        ("2025 Topps Chrome - Mystery Insert Sam Testman #12", "player", ""),
        ("2025 Topps Series 1 - Los Angeles Dodgers #256", "player", ""),
        ("2025 Topps Series 1 - Los Angeles Dodgers #256", "team", "Los Angeles Dodgers"),
        ("2026 Topps Heritage - League Leaders Mike Trout, Aaron Judge #2", "player", "Mike Trout, Aaron Judge"),
        ("LUKA DONČIĆ RC", "player", "Luka Doncic"),
        ("Shai Gilgeous Alexander RC", "player", "Shai Gilgeous-Alexander"),
        # Another person than the Gary Payton on the list.
        ("Gary Payton II auto", "player", ""),
        # Played two sports.
        ("Bo Jackson 1990 Score", "sport", ""),
        ("Bo Jackson MLB", "sport", "Baseball"),
        # A last name is not a parallel, and the parallel can stand before the player.
        ("1965 Topps - Mike White #31", "variation", ""),
        ("2026 Topps Heritage - Pink Speckle Mike Trout #220", "variation", "Pink Speckle"),
        # Cut off by eBay.
        ("2025 Topps Finest - Mike Trout #71 Blue Mini-Diamond...", "variation", ""),
        ("2025 Topps Series 2 - Mike Trout #89BA-JWA...", "card_number", ""),
        # Numbered is not the card's number, and a date or season is neither.
        ("2025 Topps Chrome - Mike Trout #88 /299", "print_run", "/299"),
        ("2025 Topps Chrome Mike Trout #/299", "card_number", ""),
        ("Mike Trout traded 5/21/2026", "print_run", ""),
        ("Mike Trout 2024/25", "print_run", ""),
        ("Mike Trout /99 and /50", "print_run", ""),
        ("Mike Trout BGS 9.5", "grader", "Beckett"),
        ("Mike Trout BGS 9.5", "grade", "9.5"),
        ("Mike Trout PSA 10 or SGC 9", "grade", ""),
        ("2018 Donruss Luka Doncic", "manufacturer", "Panini"),
        ("1989 Donruss Barry Bonds", "manufacturer", "Donruss"),
        ("2024 Topps - Mike Trout Signatures #5 (AU, MEM)", "is_autographed", True),
        ("2024 Topps - Mike Trout #5 (AU, MEM)", "is_relic", True),
        ("Shohei Ohtani Facsimile Autograph", "is_autographed", False),
        ("Topps Rookie Debut Mike Trout", "is_rookie", False),
        ("Panini Rookies & Stars Josh Allen", "is_rookie", False),
        ("Shohei Ohtani Color Match /50", "is_color_match", True),
        ("Brock Purdy NUMBER MATCH 13/149", "is_number_match", True),
    ],
)
def test_one_detail(title, field, value):
    assert asdict(read_card_title(title))[field] == value


@pytest.mark.parametrize("file_name", ["players.csv", "teams.csv"])
def test_the_lists_name_each_one_once(file_name):
    rows = list(csv.reader(resources.files("cardlot.data").joinpath(file_name).read_text("utf-8").splitlines()))
    names = [row[0].casefold() for row in rows]
    assert len(names) == len(set(names)) and {len(row) for row in rows} == {len(rows[0])}
