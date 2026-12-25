"""Exports we know by their headings. Only headings that a published page names are here, with that page.

Not here, because no page gives their headings: Market Movers, Ludex, Beckett, TCDB and PSA. For CollX only a few
could be found (another importer's page). Those files are still read by the common names.

Headings are written as ``plain_heading`` makes them. One that isn't here is matched like any other.
"""

from __future__ import annotations

from dataclasses import dataclass

from ...models import CardStatus

# Not brought in unless a person asks for it: who bought a card, and where they live.
LEAVE_OUT = "leave_out"
BUYER_HEADINGS = ("buyer", "ship to", "recipient")


@dataclass(frozen=True)
class KnownExport:
    name: str
    recognised_by: frozenset[str]
    fields: dict[str, str]
    no_field: frozenset[str]  # we know what these are, and have no field for them
    status: CardStatus | None = None  # what every row is, when the export only has that


def _headings(text: str) -> frozenset[str]:
    return frozenset(text.split(", "))


KNOWN_EXPORTS = (
    # The one Jesse and the partners use (imports/inventory_sheet.py).
    KnownExport(
        "CARDLOT's own inventory sheet",
        _headings("card details, details, purchase price"),
        {
            "card details": "description",
            "details": "lot",
            "purchase date": "purchase_date",
            "purchase price": "cost_cents",
            "price after fees": "total_cost_cents",
            "sold price after fee": "sheet_sold_net_cents",
        },
        _headings("profit"),
    ),
    # https://pages.ebay.com/sh/reports/help/downloadable-reports/ (eBay's own list). Its "Variation" is a choice
    # within one listing, not a parallel, and its "Condition" is new, used or graded.
    KnownExport(
        "eBay active listings",
        _headings("available quantity, item number, start price, title"),
        {
            "item number": "ebay_item_id",
            "title": "description",
            "custom label sku": "own_number",
            "available quantity": "group_count",
            "current price": "listed_price_cents",
            "start date": "listed_date",
            "professional grader": "grader",
            "grade": "grade",
            "certification number": "cert_number",
            "card condition": "condition",
        },
        _headings(
            "variation, start price, auction buy it now price, reserve price, sold quantity, end date, condition"
        ),
        CardStatus.LISTED,
    ),
    # eBay doesn't publish these. They are the headings another report reader accepts:
    # https://apify.com/hyweldda931/reseller-sales-ledger-profit-report
    KnownExport(
        "eBay orders",
        _headings("item title, sales record number, sold for"),
        {
            "item number": "ebay_item_id",
            "item title": "description",
            "custom label": "own_number",
            "quantity": "group_count",
            "sold for": "sheet_sold_price_cents",
            "sale date": "sheet_sold_date",
        },
        _headings(
            "sales record number, order number, shipping and handling, seller collected tax, ebay collected "
            "tax, total price"
        ),
        CardStatus.SOLD,
    ),
    # https://www.resalechamp.com/guides/whatnot-bulk-upload-csv-template
    KnownExport(
        "Whatnot listing sheet",
        _headings("price, shipping profile, sub category, title"),
        {
            "title": "description",
            "quantity": "group_count",
            "price": "listed_price_cents",
            "condition": "condition",
            "cost per item": "cost_each_cents",
            "sku": "own_number",
        },
        _headings("category, sub category, description, type, shipping profile"),
    ),
    # https://help.whatnot.com/hc/en-us/articles/36772664621837-Seller-Weekly-Orders-Report
    KnownExport(
        "Whatnot weekly orders",
        _headings("listing title, order id, original item price"),
        {
            "order placed at utc": "sheet_sold_date",
            "listing title": "description",
            "quantity sold": "group_count",
            "sku": "own_number",
            "cost of goods": "cost_cents",
            "original item price": "sheet_sold_price_cents",
        },
        _headings(
            "transaction completed at utc, order id, listing description, product category, sale type, "
            "transaction amount, post coupon price, shipping fee, commission fee, payment processing fee"
        ),
        CardStatus.SOLD,
    ),
    # https://cardladder.zendesk.com/hc/en-us/articles/11942281221783 ("Condition" is like "PSA 10")
    KnownExport(
        "Card Ladder",
        _headings("investment, player, set, variation"),
        {
            "date purchased": "purchase_date",
            "quantity": "group_count",
            "variation": "variation",
            "number": "card_number",
            "category": "sport",
            "condition": "condition",
            "investment": "cost_cents",
            "date sold": "sheet_sold_date",
            "sold price": "sheet_sold_price_cents",
        },
        _headings("estimated value, ladder id"),
    ),
    # https://cardcurrent.app/collectr-csv-export/ (another tool's page)
    KnownExport(
        "Collectr",
        _headings("average cost paid, portfolio name, product name"),
        {
            "product name": "description",
            "card number": "card_number",
            "variance": "variation",
            "card condition": "condition",
            "average cost paid": "cost_each_cents",
        },
        _headings("category, portfolio name, date added"),
    ),
)


def known_export(headings: set[str]) -> KnownExport | None:
    return next((export for export in KNOWN_EXPORTS if export.recognised_by <= headings), None)
