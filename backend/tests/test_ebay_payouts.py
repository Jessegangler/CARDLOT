"""eBay payout import end to end (flowchart B2), checked against B10 F cases 1 and 6."""

from datetime import date

import pytest
from conftest import account_id, get_user, lines_by_account

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.models import CardStatus, EntryStatus, JournalEntry, PayoutStatus, SaleItem
from cardlot.services import ebay_payouts, manual_journals, purchases, reports
from cardlot.services.accounts import PaymentMethod

HEADER = (
    '"Transaction creation date","Type","Order number","Net amount","Payout date","Payout ID","Reason for hold",'
    '"Item ID","Item title","Custom label","Item subtotal","Shipping and handling","Final Value Fee - fixed",'
    '"Final Value Fee - variable","Gross transaction amount","Description"'
)


def payout_file(amount, *rows):
    return "\n".join(['"Seller","test-seller"', f'"Amount","{amount} USD"', "", HEADER, *rows]) + "\n"


# B10 F case 1: item $50.00, shipping $5.63, fees $8.19, labels $6.41 ($5.63 this order + $0.78 another order).
CASE_1 = payout_file(
    "41.03",
    '"Dec 10, 2026","Order","TEST-ORDER-1","47.44","Dec 15, 2026","TEST-PAYOUT-1","--","TEST-ITEM-1",'
    '"2023 TEST Rookie","CL-000001","50.00","5.63","-0.40","-7.79","55.63","--"',
    '"Dec 11, 2026","Shipping label","TEST-ORDER-1","-5.63","Dec 15, 2026","TEST-PAYOUT-1","--","--","--","--",'
    '"--","--","--","--","-5.63","USPS label"',
    '"Dec 11, 2026","Shipping label","TEST-ORDER-0","-0.78","Dec 15, 2026","TEST-PAYOUT-1","--","--","--","--",'
    '"--","--","--","--","-0.78","USPS label"',
)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def stock_card(session, user, cost_cents=5000, description="2023 TEST Rookie"):
    return purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 11, 1),
        reference="TEST stock",
        cards=[purchases.NewCard(description, cost_cents)],
        cards_total_cents=cost_cents,
        payment=purchases.Payment(PaymentMethod.BANK),
    ).cards[0]


def entries(session, payout):
    cogs = session.get(JournalEntry, payout.cogs_entry_id) if payout.cogs_entry_id else None
    return session.get(JournalEntry, payout.entry_id), cogs


def test_case_1_posts_itself_when_everything_matches(session, approver):
    card = stock_card(session, approver)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1, "TEST.csv")
    payout_entry, cogs_entry = entries(session, payout)
    assert lines_by_account(payout_entry) == {
        "4000": -5000,
        "4110": -563,
        "6041": 819,
        "5300": 641,
        "JLJCARDLOT LLC": 4103,
    }
    assert lines_by_account(cogs_entry) == {"5000": 5000, "1290": -5000}
    assert payout.status == PayoutStatus.POSTED and payout_entry.status == cogs_entry.status == EntryStatus.POSTED
    assert payout_entry.reference == "eBay Payout TEST-PAYOUT-1" and payout_entry.entry_date == date(2026, 12, 16)
    assert card.status == CardStatus.SOLD
    item = session.get(SaleItem, payout.lines[0].sale_item_id)
    assert item.net_after_fees_cents == 5000 + 563 - 819 - 563


def test_same_payout_twice_is_refused(session, approver):
    stock_card(session, approver)
    ebay_payouts.import_ebay_file(session, approver, CASE_1)
    with pytest.raises(ImportRefused, match="already booked"):
        ebay_payouts.import_ebay_file(session, approver, CASE_1)


def test_unmatched_order_waits_for_jesse_then_matches_by_hand(session, approver):
    card = stock_card(session, approver, description="TEST Other Name")
    card.serial = "CL-999999"
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1)
    assert payout.status == PayoutStatus.DRAFT
    assert "no card" in payout.failed_checks
    line = payout.lines[0]
    with pytest.raises(BookkeepingError, match="failed checks"):
        ebay_payouts.approve_payout(session, approver, payout)
    ebay_payouts.match_line(session, approver, payout, line.id, card.id)
    assert payout.status == PayoutStatus.POSTED and line.match_method.value == "manual"


def test_an_order_of_several_cards_waits_for_jesse(session, approver):
    card = stock_card(session, approver)
    several = CASE_1.replace('"Description"', '"Description","Quantity"').replace('"55.63","--"', '"55.63","--","3"')
    (payout,) = ebay_payouts.import_ebay_file(session, approver, several, "TEST.csv")
    assert payout.status == PayoutStatus.DRAFT and card.status == CardStatus.HOLD
    assert "sold 3 cards at once" in payout.lines[0].review_reason


def test_item_id_match_and_title_suggestions(session, approver):
    card = stock_card(session, approver)
    card.serial, card.ebay_item_id = "CL-000777", "TEST-ITEM-1"
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1)
    assert payout.lines[0].match_method.value == "item_id"
    other = stock_card(session, approver, description="2023 TEST Rookie Refractor")
    assert ebay_payouts.title_suggestions(session, payout.lines[0]) == [other]


def test_partner_import_stays_draft_for_jesse(session):
    partner = get_user(session, "test-partner")
    stock_card(session, partner)
    (payout,) = ebay_payouts.import_ebay_file(session, partner, CASE_1)
    assert payout.status == PayoutStatus.DRAFT and not payout.failed_checks
    ebay_payouts.approve_payout(session, get_user(session, "test-approver"), payout)
    assert payout.status == PayoutStatus.POSTED


def test_file_total_mismatch_fails_check(session, approver):
    stock_card(session, approver)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1.replace('"41.03 USD"', '"41.00 USD"'))
    assert payout.status == PayoutStatus.DRAFT and "do not add up" in payout.failed_checks


def test_card_already_sold_is_refused(session, approver):
    card = stock_card(session, approver)
    card.status = CardStatus.SOLD
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1)
    assert "cannot be sold twice" in payout.lines[0].review_reason


def test_case_6_hold_release_and_refund(session, approver):
    """B10 F case 6: hold $20.74, then released, buyer refunded $17.83. 6045 ends at zero."""
    hold_file = payout_file(
        "-20.74",
        '"May 5, 2026","Hold","TEST-ORDER-6","-20.74","May 6, 2026","TEST-PAYOUT-6A","TEST case","--","--","--",'
        '"--","--","--","--","-20.74","--"',
    )
    release_file = payout_file(
        "2.91",
        '"May 20, 2026","Hold","TEST-ORDER-6","20.74","May 21, 2026","TEST-PAYOUT-6B","TEST case","--","--","--",'
        '"--","--","--","--","20.74","--"',
        '"May 20, 2026","Refund","TEST-ORDER-6","-17.83","May 21, 2026","TEST-PAYOUT-6B","--","--","--","--",'
        '"-15.00","-2.83","--","--","-17.83","--"',
    )
    (held,) = ebay_payouts.import_ebay_file(session, approver, hold_file)
    (released,) = ebay_payouts.import_ebay_file(session, approver, release_file)
    held_lines = lines_by_account(entries(session, held)[0])
    released_lines = lines_by_account(entries(session, released)[0])
    assert held_lines == {"6045": 2074, "JLJCARDLOT LLC": -2074}
    assert released_lines == {"6045": -2074, "4000": 1500, "4110": 283, "JLJCARDLOT LLC": 291}
    assert held_lines["6045"] + released_lines["6045"] == 0


def test_unknown_line_goes_to_clearing_flagged(session, approver):
    weird = payout_file(
        "-1.00",
        '"Dec 10, 2026","Withheld tax","--","-1.00","Dec 15, 2026","TEST-PAYOUT-9","--","--","--","--","--","--",'
        '"--","--","-1.00","TEST new thing"',
    )
    (payout,) = ebay_payouts.import_ebay_file(session, approver, weird)
    assert lines_by_account(entries(session, payout)[0]) == {"9000": 100, "JLJCARDLOT LLC": -100}
    assert payout.status == PayoutStatus.DRAFT and "Unknown" in payout.lines[0].review_reason


def test_a_waiting_payout_is_not_posted_from_the_journals_and_so_never_booked_twice(session, approver):
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1, "TEST.csv")
    assert payout.status == PayoutStatus.DRAFT  # its order has no card yet
    with pytest.raises(BookkeepingError, match="Approve that payout in Payouts"):
        manual_journals.apply_to_all(session, approver, manual_journals.BulkAction.POST, [payout.entry_id])
    with pytest.raises(BookkeepingError, match="Approve that payout in Payouts"):
        manual_journals.post_entry(session, approver, session.get(JournalEntry, payout.entry_id))
    ebay_payouts.match_line(session, approver, payout, payout.lines[0].id, stock_card(session, approver).id)
    assert payout.status == PayoutStatus.POSTED
    booked = reports.net_by_account(session, None, payout.deposit_date)
    assert booked[account_id(session, "JLJCARDLOT LLC")] == payout.net_cents == 4103
