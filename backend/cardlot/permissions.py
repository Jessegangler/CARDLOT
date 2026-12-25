"""The one list of what a person may be allowed to do, and which of them each route needs (#437).

A route that isn't named here is refused. Who has which permission comes next: until then the three roles work as
before, and the checks in the services decide.
"""

from __future__ import annotations

import enum
import re

from fastapi import Request

from .errors import PermissionDenied


class Permission(enum.StrEnum):
    OPEN = "open"  # needs no sign-in
    OWN = "own"  # anyone signed in: their own profile, views and notifications
    TEAM = "team"  # the calendar, to-dos and notes everybody shares
    SEE_CARDS = "see_cards"
    SEE_COST = "see_cost"  # what a card cost, and profit
    EDIT_CARDS = "edit_cards"  # add cards, change details and photos
    SELL = "sell"  # sell, run a show, take a payment
    REFUND = "refund"  # refund or cancel a sale
    LIST_ON_EBAY = "list_on_ebay"
    BULK_CHANGE = "bulk_change"  # change many cards at once, write off, delete
    BUY = "buy"  # buy cards, spend money
    SEE_BOOKS = "see_books"  # the bank, reports and bookkeeping
    KEEP_BOOKS = "keep_books"  # enter and match what has not been posted
    POST = "post"  # post, reverse, lock a month
    LOG_OWN = "log_own"  # their own mileage and expenses
    EXPORT = "export"  # export or download lists
    DOCUMENTS = "documents"  # licenses and other business papers
    CONNECT = "connect"  # eBay, bank, Whatnot
    PEOPLE = "people"  # add people and change permissions
    BUSINESS = "business"  # the business's own settings
    ACCOUNT = "account"  # subscription, backups, updates, close the account


# Every route, without "/api" in front. G is GET, P is POST, U is PUT, A is PATCH and D is DELETE.
_ROUTES: dict[Permission, str] = {
    Permission.OPEN: """
        P /auth/sign-in
        P /auth/auto-sign-in
        P /auth/sign-out
        G /version
        G /health
    """,
    Permission.OWN: """
        P /auth/change-password
        G /auth/sessions
        P /auth/sign-out-others
        G /auth/me
        G /users
        G /users/me/views/{view}
        U /users/me/views/{view}
        A /users/me
        U /users/me/picture
        D /users/me/picture
        G /users/{user_id}/picture
        G /users/me/notification-settings
        U /users/me/notification-settings
        G /business
        G /business/logo
        G /notifications
        P /notifications/read
    """,
    Permission.TEAM: """
        G /achievements
        G /achievements/steps
        G /achievements/progress
        P /achievements
        D /achievements/{achievement_id}
        G /what-we-track/week-reel
        U /what-we-track/week-reel
        G /calendar/events
        P /calendar/events
        A /calendar/events/{event_id}
        D /calendar/events/{event_id}
        G /calendar/shows
        P /calendar/events/{event_id}/show
        G /tasks
        G /tasks/scoreboard
        P /tasks
        A /tasks/{todo_id}
        D /tasks/{todo_id}
        G /notes
        P /notes
        A /notes/{note_id}
        D /notes/{note_id}
        G /note-subjects
        P /note-subjects
        U /note-subjects/order
        A /note-subjects/{subject_id}
        G /show-jobs
        G /names/suggestions
    """,
    Permission.SEE_CARDS: """
        G /sabo/shipping
        G /sales/waiting
        G /sales/waiting/cards
        G /sales/waiting/without-fee
        G /consignments
        G /whatnot/shows
        G /whatnot/shows/{show_id}
        G /whatnot/plan
        G /card-shows/open
        G /card-shows/to-wrap-up
        G /card-shows/{show_id}
        G /events
        G /inventory/summary
        G /inventory/cards
        G /inventory/teams
        G /inventory/cards/title-suggestions
        G /inventory/cards/filter-choices
        G /inventory/contents
        G /inventory/cards/{card_id}
        G /inventory/cards/by-serial/{serial}
        G /inventory/imports
        G /inventory/low-value
        G /inventory/low-value/count
        G /inventory/lost-cards
        G /inventory/lots/changes
        G /inventory/grading
        G /sabo/ebay
        G /sabo/ebay/listing-choices
        G /sabo/ebay/required-details
        G /sabo/cards/{card_id}/photos/{side}
        G /sabo/cards/{card_id}/listing-preview
        G /sabo/seasons
        G /sabo/sat-too-long
        G /sabo/listed-prices
        G /sabo/still-live
        G /sabo/double-sales
        G /sabo/listed-now
        G /sabo/ebay-health
        G /sabo/list-again
        G /sabo/ebay-auto-end
        G /sabo/watches
        G /sabo/suggestions
        G /search
    """,
    Permission.SEE_COST: """
        G /card-shows/{show_id}/booking
        G /card-shows/{show_id}/results
        G /card-shows/{show_id}/table-fees
        G /performance/purchases
        G /performance/sales
        G /performance/avoidable-costs
        G /performance/data-check
        G /performance/lots
        G /performance/goals
        G /performance/goals/history
        G /performance/outside-analytics/{source}
    """,
    Permission.EDIT_CARDS: """
        P /consignments/in
        P /consignments/out
        U /consignments/{consignment_id}
        P /consignments/{consignment_id}/back
        U /inventory/cards/{card_id}
        P /inventory/low-value/binders
        U /inventory/low-value/lots
        P /inventory/low-value/cards
        A /inventory/lost-cards/{card_id}
        P /inventory/lost-cards/{card_id}/came-back
        P /inventory/lots/split
        P /inventory/lots/rename
        P /inventory/lots/join
        U /inventory/grading/{submission_id}
        P /inventory/grading/received
        P /inventory/card-scans
        U /sabo/cards/{card_id}/seen-sold
        U /sabo/cards/{card_id}/photos/{side}
    """,
    Permission.SELL: """
        P /sabo/shipping/{kind}/{row_id}/shipped
        D /sabo/shipping/{kind}/{row_id}/shipped
        P /sales/waiting
        U /sales/waiting/{sale_id}
        P /sales/waiting/{sale_id}/paid
        P /consignments/{consignment_id}/sold
        P /whatnot/shows
        U /whatnot/shows/{show_id}/cards/{card_id}/mark
        U /whatnot/shows/{show_id}/order
        P /whatnot/shows/{show_id}/giveaways
        P /whatnot/shows/{show_id}/pile-sales
        D /whatnot/shows/{show_id}/pile-sales/{card_id}
        P /whatnot/shows/{show_id}/results
        U /whatnot/plan
        D /whatnot/plan
        P /card-shows
        P /card-shows/plan
        U /card-shows/{show_id}
        D /card-shows/{show_id}
        P /card-shows/{show_id}/start
        P /card-shows/{show_id}/sales
        U /card-shows/{show_id}/sales/{client_id}
        D /card-shows/{show_id}/sales/{client_id}
        U /card-shows/{show_id}/drafts/{client_id}
        D /card-shows/{show_id}/drafts/{client_id}
        P /card-shows/{show_id}/close
        P /card-shows/{show_id}/open-again
        P /bookkeeping/events/direct-sale
        P /bookkeeping/events/sales/{sale_id}/fee
        P /bookkeeping/events/show-sales
        P /bookkeeping/events/show-cash-count
        P /sabo/cards/{card_id}/sold-on-ebay
    """,
    Permission.REFUND: """
        P /sales/waiting/{sale_id}/cancel
        P /bookkeeping/events/sales/{sale_id}/cancel
        P /bookkeeping/events/sales/{sale_id}/refund
        P /bookkeeping/events/sale-items/{sale_item_id}/return-received
        P /sabo/double-sales/{row_id}/cancel
        P /sabo/double-sales/{row_id}/cancelled
        P /sabo/double-sales/{row_id}/refunded
        P /sabo/cards/{card_id}/ebay-order-cancelled
    """,
    Permission.LIST_ON_EBAY: """
        P /sabo/price-checks
        P /sabo/listings
        P /sabo/cards/{card_id}/listed-by-hand
        P /sabo/still-live/{row_id}/end
        P /sabo/double-sales/{row_id}/keep
        P /sabo/list-again/{row_id}
        P /sabo/list-again/{row_id}/no
        P /sabo/still-live/{row_id}/ended
        A /sabo/watches/{key}
        P /sabo/suggestions/check
        P /sabo/suggestions/{finding_id}/not-now
    """,
    Permission.BULK_CHANGE: """
        P /inventory/low-value/count
        P /consignments/{consignment_id}/lost
        P /bookkeeping/events/write-off
        P /bookkeeping/events/write-off/several
        A /inventory/cards/bulk
        P /inventory/cards/bulk/undo
        P /inventory/import-previews
        P /inventory/imports
        A /inventory/imports/{import_id}
        P /inventory/imports/{import_id}/undo
        P /inventory/low-value/giveaways
        P /inventory/low-value/lost
        D /inventory/low-value/moves/{move_id}
        P /inventory/lost-cards
        D /inventory/lots/changes/{change_id}
        P /inventory/clear
    """,
    Permission.BUY: """
        P /consignments/payments
        U /inventory/low-value/moves/{move_id}
        P /inventory/low-value/add
        P /inventory/low-value/piles
        U /inventory/low-value/piles/{pile_id}
        G /purchase-draft
        U /purchase-draft
        D /purchase-draft/{client_id}
        P /card-shows/{show_id}/buys
        U /card-shows/{show_id}/buys/{client_id}
        P /card-shows/{show_id}/trades
        U /card-shows/{show_id}/trades/{client_id}
        D /card-shows/{show_id}/buys/{client_id}
        P /bookkeeping/events/purchase
        P /bookkeeping/events/trade
        P /bookkeeping/events/grading
        P /inventory/grading
    """,
    Permission.SEE_BOOKS: """
        G /performance/expenses
        G /performance/beside-profit
        G /bookkeeping/accounts/pdf
        G /bookkeeping/accounts/export
        G /bookkeeping/year-end/{year}/package
        G /bookkeeping/accounts
        G /bookkeeping/accounts/options
        G /bookkeeping/accounts/posting-rule-check
        G /bookkeeping/dashboard
        G /bookkeeping/sales
        G /bookkeeping/tasks
        G /bookkeeping/setup
        G /bookkeeping/entries
        G /bookkeeping/entries/{entry_id}
        G /bookkeeping/journals
        G /bookkeeping/journals/{entry_id}/history
        G /bookkeeping/contacts
        G /bookkeeping/entries/{entry_id}/receipts
        G /bookkeeping/receipts/{receipt_id}/file
        G /bookkeeping/events/contributions
        G /bookkeeping/sale-records
        G /bookkeeping/payouts
        G /bookkeeping/payouts/{payout_id}
        G /bookkeeping/payouts/{payout_id}/lines/{line_id}/suggestions
        G /bookkeeping/feed-lines
        G /bookkeeping/feed-lines/{line_id}/candidates
        G /bookkeeping/rules
        G /bookkeeping/accounts/{account_id}/reconcile
        G /bookkeeping/summary
        G /bookkeeping/bank-connections
        G /bookkeeping/bank-connections/{connection_id}/bank-accounts
        G /bookkeeping/periods/{month}/close-checks
        G /bookkeeping/tax-quarters/{quarter}
        G /bookkeeping/year-end/{year}/summary
        G /bookkeeping/reports/profit-and-loss
        G /bookkeeping/reports/balance-sheet
        G /bookkeeping/reports/trial-balance
        G /bookkeeping/reports/account-transactions
        G /bookkeeping/reports/daily-balances
        G /bookkeeping/reports/journals
        G /audit-log
    """,
    Permission.KEEP_BOOKS: """
        P /bookkeeping/accounts/recommended
        P /bookkeeping/accounts
        U /bookkeeping/accounts/{account_id}
        P /bookkeeping/accounts/archive
        P /bookkeeping/accounts/restore
        P /bookkeeping/accounts/delete
        P /bookkeeping/accounts/tax-rate
        P /bookkeeping/accounts/import
        P /bookkeeping/tasks
        P /bookkeeping/tasks/{task_id}/done
        D /bookkeeping/entries/{entry_id}
        P /bookkeeping/journals/{entry_id}/notes
        P /bookkeeping/contacts
        U /bookkeeping/contacts/{contact_id}
        P /bookkeeping/entries/{entry_id}/receipt
        P /card-shows/{show_id}/book
        U /card-shows/{show_id}/table-fee
        P /bookkeeping/events/other-income
        P /bookkeeping/events/contribution
        P /bookkeeping/events/contributions
        U /bookkeeping/events/contributions/{entry_id}
        D /bookkeeping/events/contributions/{entry_id}
        P /bookkeeping/events/contribution-cards
        P /bookkeeping/events/pay-back
        P /bookkeeping/events/transfer
        P /bookkeeping/uploads
        P /bookkeeping/payouts/from-ebay
        P /bookkeeping/payout-batch/review
        P /bookkeeping/payouts/{payout_id}/lines/{line_id}/match
        U /bookkeeping/feed-lines/{line_id}/note
        P /bookkeeping/rules
        U /bookkeeping/rules/{rule_id}
        D /bookkeeping/rules/{rule_id}
        P /bookkeeping/xero-comparison
    """,
    Permission.POST: """
        P /bookkeeping/feed-lines/{line_id}/payout-file
        P /bookkeeping/feed-lines/{line_id}/create-split
        P /bookkeeping/feed-lines/{line_id}/create
        P /bookkeeping/feed-lines/{line_id}/match
        P /bookkeeping/events/draw
        U /bookkeeping/entries/{entry_id}
        P /bookkeeping/entries
        P /bookkeeping/journals/bulk
        P /bookkeeping/entries/{entry_id}/post
        P /bookkeeping/entries/{entry_id}/reverse
        P /bookkeeping/payout-batch/approve
        P /bookkeeping/payouts/{payout_id}/approve
        P /bookkeeping/feed-lines/approve-matched
        P /bookkeeping/periods/{month}/lock
        P /bookkeeping/periods/{month}/unlock
        P /bookkeeping/tax-quarters/{quarter}/payment
        P /bookkeeping/year-end/{year}/profit-split
    """,
    Permission.LOG_OWN: """
        P /bookkeeping/events/expense
        P /bookkeeping/events/mileage
        G /mileage/legs
        P /mileage/legs
        G /mileage/shows-without-drive
        U /mileage/shows/{show_id}/no-drive
        G /mileage/shows/{show_id}/legs
        P /mileage/shows/{show_id}/legs
        D /mileage/legs/{leg_id}
    """,
    Permission.EXPORT: """
        G /bookkeeping/accounts/import-template
    """,
    Permission.DOCUMENTS: """
        G /documents
        G /documents/expiring
        P /documents
        G /documents/{document_id}/file
        P /documents/{document_id}/versions
        P /documents/{document_id}/renew
        U /documents/{document_id}/expiry
        A /documents/{document_id}
        D /documents/{document_id}
        P /documents/{document_id}/restore
    """,
    Permission.CONNECT: """
        G /connections
        G /connections/ebay-notices
        P /bookkeeping/bank-connections/link
        P /bookkeeping/bank-connections/finish
        P /bookkeeping/bank-connections/{connection_id}/bank-account
        P /bookkeeping/bank-connections/{connection_id}/sync
        D /bookkeeping/bank-connections/{connection_id}
        P /sabo/ebay/sign-in
        P /sabo/ebay/finish
    """,
    Permission.PEOPLE: """
        A /users/{user_id}
    """,
    Permission.BUSINESS: """
        U /business
        U /business/logo
        D /business/logo
        U /show-jobs
        P /performance/expense-notes
        D /performance/expense-notes/{note_id}
        U /performance/sheet-channel
        U /performance/goals
        U /sabo/ebay/listing-settings
        U /sabo/seasons
        U /sabo/ebay-auto-end
    """,
    Permission.ACCOUNT: """
        G /backups/{name}/download
        G /backups/zips/{name}/download
        G /backups
        U /backups/second-folder
        D /backups/second-folder
        P /backups
        P /backups/restore/check
        G /backups/{name}/check
        P /backups/restore
        P /backups/restore/undo
        D /backups/restore
        G /backups/restore
        P /backups/restore/cards/{row_id}/settle
        D /backups/restore/ebay-hold
        G /update
        P /update
        D /update
    """,
}

_METHODS = {"G": "GET", "P": "POST", "U": "PUT", "A": "PATCH", "D": "DELETE"}


def _route_permissions() -> dict[tuple[str, str], Permission]:
    found = {}
    for permission, lines in _ROUTES.items():
        for letter, path in re.findall(r"^\s*([GPUAD]) (\S+)$", lines, flags=re.MULTILINE):
            found[_METHODS[letter], f"/api{path}"] = permission
    return found


ROUTE_PERMISSIONS = _route_permissions()


def require_named_route(request: Request) -> None:
    """Asked before every route: one that nobody gave a permission is refused."""
    route = request.scope.get("route")
    if route is None or (request.method, route.path) not in ROUTE_PERMISSIONS:
        raise PermissionDenied("This isn't open to anyone yet: no permission is set for it.")
