from cardlot.money import dollars, fmt, split_even, split_proportional, to_cents


def test_to_cents_reads_export_formats():
    assert to_cents("-$166.05") == -16605
    assert to_cents("1,332.70") == 133270
    assert to_cents("41.03 USD") == 4103
    assert to_cents("(5.00)") == -500
    assert to_cents("--") == 0
    assert to_cents(None) == 0


def test_fmt():
    assert fmt(-123456) == "-1,234.56"
    assert fmt(0, blank_zero=True) == ""


def test_year_end_split_thirds():
    # B10 test case 8: $3,000 split three ways, totals always match.
    assert split_even(300000, 3) == [100000, 100000, 100000]
    assert sum(split_even(100, 3)) == 100


def test_leftover_cent_goes_to_highest_weight():
    assert split_proportional(100, [1, 2]) == [33, 67]
    assert split_proportional(-100, [2, 1]) == [-67, -33]


def test_dollars_puts_the_sign_first():
    assert dollars(-3505) == "-$35.05" and dollars(123456) == "$1,234.56"
