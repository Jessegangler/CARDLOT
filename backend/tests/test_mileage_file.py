"""The mileage log the accountant gets (#585) must say what the Mileage page says, to the cent."""

import re
from datetime import date
from decimal import Decimal
from pathlib import Path

from conftest import get_user

from cardlot.services import accounts as acct
from cardlot.services import mileage_file, mileage_legs

PAGE_RULES = Path(__file__).parents[2] / "frontend/src/features/operations/mileage/mileageLogic.ts"


def test_the_file_uses_the_pages_rates():
    on_the_page = re.findall(r'from: "([\d-]+)", tenthsOfCent: (\d+)', PAGE_RULES.read_text(encoding="utf-8"))

    assert [(date.fromisoformat(day), Decimal(rate) / 10) for day, rate in on_the_page] == list(mileage_file.RATES)


def test_each_drive_is_rounded_by_itself_and_totalled_per_driver(session):
    approver = get_user(session, "test-approver")

    def drive(day: date, driver: acct.Partner, miles_tenths: int, parking_cents: int = 0) -> None:
        leg = mileage_legs.NewLeg(
            day, driver, "Other", "", "TEST start", "TEST end", miles_tenths, "", parking_cents, 0, "TEST"
        )
        mileage_legs.add_leg(session, approver, leg)

    drive(date(2026, 6, 30), acct.Partner.JAREN, 1)  # 0.1 mi at 72.5 cents: 7.25, so 7
    drive(date(2026, 6, 30), acct.Partner.JAREN, 1)  # rounded together the two would be 15, not 14
    drive(date(2026, 7, 1), acct.Partner.LUCAS, 324, parking_cents=500)  # 32.4 mi at 76 cents
    drive(date(2027, 1, 1), acct.Partner.LUCAS, 100)  # the next year's

    table = mileage_file.log_table(session, 2026)

    assert table[-3:] == [
        ["Jaren", "2", "0.2", "0.14", "0.00", "0.00", "0.14"],
        ["Lucas", "1", "32.4", "24.62", "5.00", "0.00", "29.62"],
        ["All drivers", "3", "32.6", "24.76", "5.00", "0.00", "29.76"],
    ]
