"""Parser tests. Every fixture here is synthetic: never paste a real export into a test."""

import pytest

from cardlot.errors import ImportRefused
from cardlot.imports import bank_csv, ebay_payout

BANK = """"Date","Description","Comments","Check Number","Amount","Balance"
"12/17/2026","EBAY O*TEST PURCHASE","","","-$55.81","$1,000.00"
"12/16/2026","EBAY PAYOUT TEST","","","$41.03","$1,055.81"
"""

EBAY = """"Seller","test-seller"
"Amount","41.03 USD"

"Transaction creation date","Type","Order number","Net amount","Payout ID","Item subtotal","Shipping and handling","Final Value Fee - fixed","Final Value Fee - variable","Gross transaction amount","Custom label"
"Dec 10, 2026","Order","00-00000-00000","41.03","TEST-PAYOUT-1","50.00","5.63","-0.40","-7.79","55.63","TEST-SERIAL-1"
"""


def test_bank_csv_parses_and_dedups():
    rows = bank_csv.parse(BANK)
    assert [r.amount for r in rows] == [-5581, 4103]
    assert rows[0].dedup_key(1) != rows[1].dedup_key(1)


def test_bank_csv_refuses_other_files():
    with pytest.raises(ImportRefused):
        bank_csv.parse("a,b\n1,2\n")


def test_an_amount_that_cant_be_read_refuses_the_file_and_names_its_row():
    with pytest.raises(ImportRefused, match="'TEST' is not an amount. Nothing was imported"):
        bank_csv.parse(BANK.replace("-55.81", "TEST").replace("-$55.81", "TEST"))


@pytest.mark.parametrize("header", ["Date,Description,Amount", "Date,Description,Currency,Gross,Fee,Net,Balance"])
def test_a_statement_of_somewhere_else_is_not_taken_for_the_banks(header):
    assert bank_csv.looks_like(BANK) and bank_csv.looks_like("\ufeff" + BANK)
    assert not bank_csv.looks_like(header + "\n12/16/2026,TEST,1.00,0,0,0,0\n")


def test_ebay_payout_reads_amount_fees_and_net():
    f = ebay_payout.parse(EBAY)
    assert f.file_amount == 4103
    (row,) = f.rows
    assert row.kind == "order"
    assert (row.item, row.shipping, sum(row.fees.values()), row.net) == (5000, 563, -819, 4103)
    assert row.custom_label == "TEST-SERIAL-1"
    assert f.payout_ids == ["TEST-PAYOUT-1"]
