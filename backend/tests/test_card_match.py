"""Telling whether an eBay title is the same card. Wrong matches cost money, so most cases must be refused."""

import pytest

from cardlot.services.card_match import Grade, read_title, same_card, search_words

OURS = "2025 Topps Chrome - Sam Testman #139 Refractor /150 (RC)"


@pytest.mark.parametrize(
    "their_title",
    [
        "2025 Topps Chrome Sam Testman #139 Refractor /150 RC Rookie",
        "SAM TESTMAN 2025-26 Topps Chrome Basketball Refractor 012/150",
        "2025 Topps Chrome Sám Testman Refractors #139 /150",
    ],
)
def test_the_same_card_in_other_words(their_title):
    assert same_card(read_title(OURS), read_title(their_title))


@pytest.mark.parametrize(
    "their_title",
    [
        "2024 Topps Chrome Sam Testman #139 Refractor /150",  # another year
        "2025 Topps Chrome Joe Testman #139 Refractor /150",  # another player
        "2025 Topps Chrome Sam Testman #20 Refractor /150",  # another card
        "2025 Topps Chrome Sam Testman #139 Refractor",  # not numbered
        "2025 Topps Chrome Sam Testman #139 Gold Refractor /150",  # another parallel
        "2025 Topps Sam Testman #139 Refractor /150",  # another product
        "2025 Topps Chrome Sam Testman #139 Refractor /150 PSA 10",  # graded
        "2025 Topps Chrome Sam Testman #139 Refractor /150 lot of 2",
        "2025 Topps Chrome Refractor /150 Sam Testman You Pick",
    ],
)
def test_other_cards_are_refused(their_title):
    assert not same_card(read_title(OURS), read_title(their_title))


@pytest.mark.parametrize("written", ["PSA10 2024 TEST Sam", "2024 TEST Sam PSA 10", "2024 TEST Sam (psa-10)"])
def test_grades_are_read_however_they_are_written(written):
    assert read_title(written).grade == Grade("PSA", "10")


def test_half_grades_and_reference_numbers():
    facts = read_title("SGC9.5 2019 TEST Contenders - Sam Testman #MVP-TB (128000000000)")
    assert (facts.grade, facts.number, facts.year) == (Grade("SGC", "9.5"), "mvp-tb", "2019")
    assert "128000000000" not in facts.words


def test_a_title_without_a_year_or_a_name_is_too_vague():
    assert not read_title("Sam Testman").clear_enough
    assert not read_title("2025 Topps Chrome Refractor").clear_enough
    assert read_title(OURS).clear_enough


def test_the_search_leaves_filler_words_out():
    assert search_words(read_title(OURS)) == "2025 sam testman chrome refractor"
