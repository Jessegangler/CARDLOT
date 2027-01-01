"""The one list of what a person may be allowed to do, and which of them each route needs (#437).

A route that isn't named here is refused, and so is a person without the permission it needs (deps.py). The services
ask again with ``require``, because one route can do more than one thing: saving a sale is SELL, posting it is POST.
"""

from __future__ import annotations

import enum
import re
from collections.abc import Iterable

from .errors import PermissionDenied
from .models import Role, User


class Permission(enum.StrEnum):
    """The values are saved in the database (services/roles.py), so an old one never gets another meaning."""

    OPEN = "open"  # needs no sign-in
    OWN = "own"  # anyone signed in: their own profile, views and notifications
    SEE_TEAM = "see_team"  # the calendar, to-dos and notes everybody shares
    TEAM = "team"  # change those
    SEE_CARDS = "see_cards"
    SEE_COST = "see_cost"  # what a card cost, and profit
    EDIT_CARDS = "edit_cards"  # add cards, change details and photos
    SELL = "sell"  # sell, run a show, take a payment
    SELL_BELOW_LOWEST = "sell_below_lowest"
    ASK_BELOW_LOWEST = "ask_below_lowest"  # "asks": may do that after someone who may has said yes
    REFUND = "refund"  # refund or cancel a sale
    LIST_ON_EBAY = "list_on_ebay"
    BULK_CHANGE = "bulk_change"  # change many cards at once, write off, delete
    IMPORT_CARDS = "import_cards"  # bring in a whole inventory from a spreadsheet, or take it out again
    BUY = "buy"  # buy cards, spend money
    GOALS = "goals"  # goals, and the seasons of each sport
    SEE_BOOKS = "see_books"  # the bank, reports and bookkeeping
    SEE_OWNERS = "see_owners"  # what each owner gets, took out and put in
    KEEP_BOOKS = "keep_books"  # enter and match what has not been posted, and book a card show
    SET_UP_BOOKS = "set_up_books"  # the chart of accounts, bank rules and the start from Xero
    POST = "post"  # post, reverse, lock a month
    SEE_MILEAGE = "see_mileage"
    LOG_OWN = "log_own"  # their own mileage and expenses
    EXPORT = "export"  # export or download lists
    TAX_DOCUMENTS = "tax_documents"  # open the papers for tax time
    DOCUMENTS = "documents"  # every business paper: open, add and change
    CONNECT = "connect"  # eBay, bank, Whatnot
    PEOPLE = "people"  # add people and change permissions
    BUSINESS = "business"  # the business's own settings
    UPDATE = "update"  # start an update of CARDLOT
    ACCOUNT = "account"  # subscription, backups, close the account


# In the words that follow "you can" and "you cannot".
WORDS: dict[Permission, str] = {
    Permission.SEE_TEAM: "see the calendar, to-dos and notes",
    Permission.TEAM: "change the calendar, to-dos and notes",
    Permission.SEE_CARDS: "see cards",
    Permission.SEE_COST: "see what a card cost, and profit",
    Permission.EDIT_CARDS: "add cards and change their details and photos",
    Permission.SELL: "sell, run a show and take a payment",
    Permission.SELL_BELOW_LOWEST: "sell below the lowest price",
    Permission.ASK_BELOW_LOWEST: "ask to sell below the lowest price",
    Permission.REFUND: "refund or cancel a sale",
    Permission.LIST_ON_EBAY: "list and end listings on eBay",
    Permission.BULK_CHANGE: "change many cards at once, write off or delete",
    Permission.IMPORT_CARDS: "bring in or take out a whole inventory",
    Permission.BUY: "buy cards and spend money",
    Permission.GOALS: "change goals and seasons",
    Permission.SEE_BOOKS: "see the bank, reports and bookkeeping",
    Permission.SEE_OWNERS: "see what each owner gets",
    Permission.KEEP_BOOKS: "enter bookkeeping that isn't posted yet",
    Permission.SET_UP_BOOKS: "change the chart of accounts and bank rules",
    Permission.POST: "post, reverse or lock a month",
    Permission.SEE_MILEAGE: "see the mileage log",
    Permission.LOG_OWN: "log mileage and expenses",
    Permission.EXPORT: "export or download lists",
    Permission.TAX_DOCUMENTS: "open the papers for tax time",
    Permission.DOCUMENTS: "open and change every business paper",
    Permission.CONNECT: "connect eBay, the bank and Whatnot",
    Permission.PEOPLE: "add people and change permissions",
    Permission.BUSINESS: "change the business settings",
    Permission.UPDATE: "update CARDLOT",
    Permission.ACCOUNT: "manage backups and the account",
}

# "Asks", the answer between yes and no (#583): what they may do, and the permission to ask someone who may for a yes.
ASKS_FOR = {Permission.SELL_BELOW_LOWEST: Permission.ASK_BELOW_LOWEST}

_EVERYONE = {Permission.OWN, Permission.SEE_TEAM, Permission.SEE_CARDS}
_WORKERS = _EVERYONE | {Permission.TEAM, Permission.SEE_MILEAGE, Permission.LOG_OWN}
_OWNERS_ONLY = {
    Permission.IMPORT_CARDS,
    Permission.SET_UP_BOOKS,
    Permission.POST,
    Permission.CONNECT,
    Permission.PEOPLE,
    Permission.BUSINESS,
    Permission.ACCOUNT,
}
_LOOKING = _EVERYONE | {
    Permission.SEE_COST,
    Permission.SEE_BOOKS,
    Permission.SEE_OWNERS,
    Permission.SEE_MILEAGE,
    Permission.EXPORT,
    Permission.TAX_DOCUMENTS,
}

# The table of #437. The approver is its Owner. The partner is a role from before the table.
READY_MADE: dict[Role, frozenset[Permission]] = {
    Role.APPROVER: frozenset(set(Permission) - {Permission.OPEN}),
    Role.PARTNER: frozenset(set(Permission) - {Permission.OPEN, *ASKS_FOR.values()} - _OWNERS_ONLY),
    Role.ACCOUNTANT: frozenset(_LOOKING),
    Role.MANAGER: frozenset(
        _WORKERS
        | {
            Permission.SEE_COST,
            Permission.EDIT_CARDS,
            Permission.SELL,
            Permission.SELL_BELOW_LOWEST,
            Permission.REFUND,
            Permission.LIST_ON_EBAY,
            Permission.BULK_CHANGE,
            Permission.BUY,
            Permission.GOALS,
            Permission.EXPORT,
        }
    ),
    Role.SELLER: frozenset(_WORKERS | {Permission.SELL, Permission.ASK_BELOW_LOWEST}),
    Role.LISTER: frozenset(_WORKERS | {Permission.EDIT_CARDS, Permission.LIST_ON_EBAY}),
    Role.HELPER: frozenset(_EVERYONE),
}


# What can't be done without seeing the figures it is about: a purchase is a cost, and the bookkeeping, the business
# papers and a backup hold everything. A refund is refused above the card's price, so trying amounts finds that price.
_NEED_COST = {
    Permission.SEE_BOOKS,
    Permission.REFUND,
    Permission.BULK_CHANGE,
    Permission.IMPORT_CARDS,
    Permission.BUY,
    Permission.GOALS,
}
_NEED_BOOKS = {
    Permission.KEEP_BOOKS,
    Permission.SEE_OWNERS,
    Permission.SET_UP_BOOKS,
    Permission.POST,
    Permission.TAX_DOCUMENTS,
    Permission.DOCUMENTS,
    Permission.CONNECT,
    Permission.ACCOUNT,
}


def out_of_reach(permissions: frozenset[Permission]) -> tuple[Permission, frozenset[Permission]] | None:
    """The permission to see figures that is missing, and those that can't be had without it. None when all is well."""
    if Permission.SEE_COST not in permissions and (without := permissions & (_NEED_COST | _NEED_BOOKS)):
        return Permission.SEE_COST, without
    if Permission.SEE_BOOKS not in permissions and (without := permissions & _NEED_BOOKS):
        return Permission.SEE_BOOKS, without
    return None


def _in_reach(permissions: frozenset[Permission]) -> frozenset[Permission]:
    while missing := out_of_reach(permissions):
        permissions -= missing[1]
    return permissions


def shows_figures(permissions: frozenset[Permission]) -> bool:
    """They may see every cost, profit and bank figure, so no answer of the server shows them too much."""
    return {Permission.SEE_COST, Permission.SEE_BOOKS} <= permissions


def known(names: Iterable[str] | None) -> frozenset[Permission]:
    """Saved permissions. One that a newer CARDLOT had, and this one doesn't, counts for nothing."""
    return frozenset(Permission(name) for name in names or () if name in set(Permission))


def permissions_of(user: User) -> frozenset[Permission]:
    """Their role, with what was ticked on and off for them alone. What can't be had without seeing its figures counts
    for nothing, however it got there: History, for one, holds the profit goals and what cards cost (#582)."""
    role = known(user.business_role.permissions) if user.business_role else READY_MADE[user.role]
    return _in_reach((role | known(user.permissions_added)) - known(user.permissions_removed))


def beyond(permissions: frozenset[Permission], theirs: frozenset[Permission]) -> frozenset[Permission]:
    """Which of ``permissions`` is more than someone with ``theirs`` may do. Asking for a yes is less than the yes."""
    less = {asks for permission, asks in ASKS_FOR.items() if permission in theirs}
    return permissions - theirs - less


def may(user: User | None, permission: Permission) -> bool:
    return user is not None and permission in permissions_of(user)


def require(user: User | None, action: str, *needed: Permission) -> None:
    """Refuse unless they have ``needed``. Several are for work that is part of more than one job: any of them will do,
    because the route has already asked for the right one."""
    if any(may(user, each) for each in needed):
        return
    if _OWNERS_ONLY.issuperset(needed):
        raise PermissionDenied(f"Only the approver can {action}.")
    if user is None or permissions_of(user) <= _LOOKING:
        raise PermissionDenied(f"Your login is read-only: you cannot {action}.")
    raise PermissionDenied(f"You cannot {action} with your role. The approver can change that.")


# Every route, without "/api" in front. G is GET, P is POST, U is PUT, A is PATCH and D is DELETE.
_ROUTES: dict[Permission, str] = {
    Permission.OPEN: """
        P /auth/sign-in
        P /auth/auto-sign-in
        P /auth/sign-out
        P /auth/forgot-password
        P /auth/new-password
        P /auth/invitation
        P /auth/accept-invitation
        G /version
        G /health
        G /papers
        G /papers/{key}
        G /business/sign-in-page
        G /business/sign-in-page/logo
    """,
    Permission.OWN: """
        D /purchase-draft/{client_id}
        G /update
        G /connections/states
        P /auth/change-password
        G /auth/sessions
        G /auth/email
        U /auth/email
        P /auth/sign-out-others
        D /auth/see-as
        G /auth/me
        G /home
        U /home
        D /home
        G /auth/second-step
        P /auth/second-step/start
        P /auth/second-step/confirm
        P /auth/second-step/recovery-codes
        P /auth/second-step/off
        P /auth/password-again
        G /papers/to-agree
        G /support
        G /help
        P /help/ask
        G /users
        G /users/me/views/{view}
        U /users/me/views/{view}
        A /users/me
        U /users/me/picture
        D /users/me/picture
        G /users/{user_id}/picture
        G /users/me/notification-settings
        U /users/me/notification-settings
        G /users/me/alert-emails
        U /users/me/alert-emails
        U /users/me/alert-emails/times
        P /users/me/alert-emails/code
        P /users/me/alert-emails/confirm
        G /business
        G /business/logo
        G /business/bundle-box
        G /business/home-links
        G /bookkeeping/expense-kinds
        G /business/sales-tax
        G /business/sales-tax/on/{day}
        G /business/owners
        G /workers/names
        G /notifications
        P /notifications/read
    """,
    Permission.TEAM: """
        P /achievements
        D /achievements/{achievement_id}
        U /what-we-track/week-reel
        P /calendar/events
        A /calendar/events/{event_id}
        D /calendar/events/{event_id}
        U /team/{person_id}/color
        P /tasks
        A /tasks/{todo_id}
        D /tasks/{todo_id}
        P /notes
        A /notes/{note_id}
        D /notes/{note_id}
    """,
    Permission.SEE_CARDS: """
        G /sabo/shipping
        G /sales/waiting
        G /sales/waiting/cards
        G /sales/waiting/without-fee
        G /sales/below-lowest
        G /consignments
        G /whatnot/shows
        G /whatnot/shows/{show_id}
        G /whatnot/plan
        G /card-shows/open
        G /card-shows/to-wrap-up
        G /card-shows/{show_id}
        G /events
        G /inventory/summary
        G /inventory/listed-between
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
        G /inventory/lost-cards/not-received
        G /inventory/lots/changes
        G /inventory/grading
        G /sabo/ebay
        G /sabo/ebay/listing-choices
        G /sabo/ebay/required-details
        G /sabo/cards/{card_id}/photos/{side}
        G /sabo/cards/{card_id}/listing-preview
        G /sabo/seasons
        G /sabo/sat-too-long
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
        G /sabo/listed-prices
        G /purchase-draft
        P /sabo/price-checks
        P /sabo/table-prices
        G /card-shows/{show_id}/results
        G /performance/purchases
        G /performance/sales
        G /performance/avoidable-costs
        G /performance/data-check
        G /performance/lots
        G /performance/goals
        G /performance/goals/history
        G /performance/goals/audiences
        G /performance/outside-analytics/{source}
        G /performance/listing-views
    """,
    Permission.EDIT_CARDS: """
        P /consignments/in
        P /consignments/out
        U /consignments/{consignment_id}
        P /consignments/{consignment_id}/back
        U /inventory/cards/{card_id}
        P /inventory/low-value/back
        P /inventory/low-value/binders
        P /inventory/low-value/cards
        U /inventory/grading/{submission_id}
        P /inventory/grading/received
        P /inventory/card-scans
        U /sabo/cards/{card_id}/seen-sold
        U /sabo/cards/{card_id}/photos/{side}
    """,
    Permission.SELL: """
        P /calendar/events/{event_id}/show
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
        P /whatnot/shows/{show_id}/results
        U /whatnot/plan
        D /whatnot/plan
        P /card-shows
        P /card-shows/plan
        U /card-shows/{show_id}
        U /card-shows/{show_id}/tax-place
        D /card-shows/{show_id}
        P /card-shows/{show_id}/start
        P /card-shows/{show_id}/sales
        U /card-shows/{show_id}/sales/{client_id}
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
    Permission.ASK_BELOW_LOWEST: """
        P /sales/below-lowest
    """,
    Permission.SELL_BELOW_LOWEST: """
        P /sales/below-lowest/{request_id}/yes
        P /sales/below-lowest/{request_id}/no
    """,
    Permission.REFUND: """
        D /card-shows/{show_id}/sales/{client_id}
        D /whatnot/shows/{show_id}/pile-sales/{card_id}
        P /sales/waiting/{sale_id}/cancel
        P /bookkeeping/events/sales/{sale_id}/cancel
        P /bookkeeping/events/sales/{sale_id}/refund
        P /bookkeeping/events/sale-items/{sale_item_id}/return-received
        P /bookkeeping/events/sale-pile-items/{pile_item_id}/returned
        P /sabo/double-sales/{row_id}/cancel
        P /sabo/double-sales/{row_id}/cancelled
        P /sabo/double-sales/{row_id}/refunded
        P /sabo/cards/{card_id}/ebay-order-cancelled
    """,
    Permission.LIST_ON_EBAY: """
        P /sabo/listings
        P /sabo/listing-fees
        P /sabo/lots
        P /sabo/choices
        P /sabo/cards/{card_id}/listed-by-hand
        P /sabo/ebay/matches
        P /sabo/ebay/matches/confirm
        U /sabo/ebay/matches/skipped
        P /sabo/cards/{card_id}/end-listing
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
        U /performance/sheet-channel
        P /inventory/lots/split
        P /inventory/lots/rename
        P /inventory/lots/join
        A /inventory/lost-cards/{card_id}
        P /inventory/lost-cards/{card_id}/came-back
        P /inventory/lost-cards/not-received/{inquiry_id}/done
        P /inventory/low-value/count
        P /consignments/{consignment_id}/lost
        P /bookkeeping/events/write-off
        P /bookkeeping/events/write-off/several
        A /inventory/cards/bulk
        P /inventory/cards/bulk/undo
        P /inventory/import-previews
        P /inventory/low-value/giveaways
        P /inventory/low-value/lost
        D /inventory/low-value/moves/{move_id}
        P /inventory/lost-cards
        D /inventory/lots/changes/{change_id}
    """,
    Permission.BUY: """
        P /sabo/buy-check
        U /inventory/low-value/lots
        P /consignments/payments
        U /inventory/low-value/moves/{move_id}
        P /inventory/low-value/add
        P /inventory/low-value/piles
        U /inventory/low-value/piles/{pile_id}
        U /purchase-draft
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
        G /card-shows/{show_id}/booking
        G /card-shows/{show_id}/table-fees
        G /connections
        G /connections/files
        P /connections/{service}/check
        G /performance/expenses
        G /performance/beside-profit
        G /workers
        G /workers/pay-runs
        G /workers/commission
        G /bookkeeping/accounts/pdf
        G /bookkeeping/accounts/export
        G /bookkeeping/year-end/{year}/package
        G /bookkeeping/accounts
        G /bookkeeping/accounts/options
        G /bookkeeping/accounts/posting-rule-check
        G /bookkeeping/accounts/uses
        G /bookkeeping/dashboard
        G /bookkeeping/sales
        G /bookkeeping/tasks
        G /bookkeeping/setup
        G /bookkeeping/starting-balances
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
        G /bookkeeping/sales-tax/{state}/{period}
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
        P /workers
        U /workers/{worker_id}
        D /workers/{worker_id}
        P /workers/{worker_id}/payments
        D /workers/payments/{payment_id}
        P /workers/{worker_id}/pay-back
        P /workers/pay-runs
        P /workers/pay-runs/file
        D /workers/pay-runs/{pay_run_id}
        P /performance/expense-notes
        D /performance/expense-notes/{note_id}
        P /bookkeeping/events/mileage
        P /bookkeeping/bank-connections/{connection_id}/sync
        P /bookkeeping/journals/bulk
        P /bookkeeping/tasks
        P /bookkeeping/tasks/{task_id}/done
        D /bookkeeping/entries/{entry_id}
        P /bookkeeping/journals/{entry_id}/notes
        P /bookkeeping/contacts
        U /bookkeeping/contacts/{contact_id}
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
        P /bookkeeping/statements
        P /bookkeeping/statements/preview
        P /bookkeeping/payouts/from-ebay
        P /bookkeeping/payouts/{payout_id}/lines/{line_id}/match
        U /bookkeeping/feed-lines/{line_id}/note
    """,
    Permission.POST: """
        P /bookkeeping/payout-batch/review
        P /bookkeeping/feed-lines/{line_id}/payout-file
        P /bookkeeping/feed-lines/{line_id}/create-split
        P /bookkeeping/feed-lines/{line_id}/create
        P /bookkeeping/feed-lines/{line_id}/match
        P /bookkeeping/events/draw
        U /bookkeeping/entries/{entry_id}
        P /bookkeeping/entries
        P /bookkeeping/entries/{entry_id}/post
        P /bookkeeping/entries/{entry_id}/reverse
        P /bookkeeping/payout-batch/approve
        P /bookkeeping/payouts/{payout_id}/approve
        P /bookkeeping/feed-lines/approve-matched
        P /bookkeeping/periods/{month}/lock
        P /bookkeeping/periods/{month}/unlock
        P /bookkeeping/sales-tax/{state}/{period}/payment
        P /bookkeeping/year-end/{year}/profit-split
    """,
    Permission.LOG_OWN: """
        P /bookkeeping/entries/{entry_id}/receipt
        P /bookkeeping/events/expense
        P /mileage/legs
        U /mileage/shows/{show_id}/no-drive
        P /mileage/shows/{show_id}/legs
        D /mileage/legs/{leg_id}
        U /performance/owners/{owner_id}/tax-rate
        P /performance/owners/{owner_id}/hours
        D /performance/owners/hours/{hours_id}
    """,
    Permission.EXPORT: """
        G /bookkeeping/accounts/import-template
        G /mileage/legs/file
    """,
    Permission.DOCUMENTS: """
        P /documents
        P /documents/{document_id}/versions
        P /documents/{document_id}/renew
        U /documents/{document_id}/expiry
        U /documents/{document_id}/cost
        A /documents/{document_id}
        D /documents/{document_id}
        P /documents/{document_id}/restore
    """,
    Permission.CONNECT: """
        G /connections/ebay-notices
        P /connections/ebay-notices
        P /connections/ebay/app-id
        P /connections/ebay/cert-id
        P /connections/ebay/redirect-name
        D /connections/ebay/keys
        D /connections/ebay
        P /connections/bank/client-id
        P /connections/bank/secret
        D /connections/bank/keys
        P /connections/whatnot/key
        D /connections/whatnot
        P /connections/youtube/key
        P /connections/youtube/channel
        D /connections/youtube
        P /bookkeeping/bank-connections/link
        P /bookkeeping/bank-connections/finish
        P /bookkeeping/bank-connections/{connection_id}/bank-account
        D /bookkeeping/bank-connections/{connection_id}
        P /sabo/ebay/sign-in
        P /sabo/ebay/finish
    """,
    Permission.PEOPLE: """
        G /roles
        P /roles
        U /roles/{role_id}
        D /roles/{role_id}
        G /home/roles
        U /home/roles/{role_key}
        D /home/roles/{role_key}
        G /users/{user_id}/permissions
        U /users/{user_id}/permissions
        A /users/{user_id}
        P /users/{user_id}/see-as
        G /people
        P /people/invitations
        P /people/invitations/{invitation_id}/send-again
        D /people/invitations/{invitation_id}
        P /people/{user_id}/switch-off
        P /people/{user_id}/switch-on
        U /people/{user_id}/last-day
        P /people/{user_id}/hand-over
    """,
    Permission.BUSINESS: """
        P /note-subjects
        U /note-subjects/order
        A /note-subjects/{subject_id}
        G /first-start
        U /first-start/page
        U /first-start/what-we-do
        U /first-start/came-from
        U /first-start/steps/{key}
        P /first-start/close
        P /first-start/look-around
        U /business
        U /business/logo
        D /business/logo
        U /business/sign-in-page
        U /business/bundle-box
        G /business/ebay-listing-text
        U /business/ebay-listing-text
        U /business/sports
        U /business/kinds
        G /business/folders
        P /business/folders
        A /business/folders
        U /business/home-links
        U /business/usual-fees
        P /business/selling-places
        U /business/selling-places/{place_id}
        U /business/selling-places/{place_id}/on
        U /business/price-groups
        U /business/main-color
        U /business/sales-tax
        G /business/features
        U /business/tax-changes/{from_day}
        D /business/tax-changes/{from_day}
        G /business/owners/shares
        U /business/owners/shares
        D /business/owners/shares
        U /business/owners/{owner_id}
        U /business/features/{key}
        U /performance/owners/who-sees
        U /performance/owners/log-hours
        U /show-jobs
        U /sabo/ebay/listing-settings
        U /sabo/ebay-auto-end
    """,
    Permission.ACCOUNT: """
        P /papers/agree
        P /support
        D /support
        G /papers/agreements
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
        G /download-everything
        P /download-everything
        G /download-everything/{name}
        P /person-data/find
        P /person-data/delete
        G /beta-testing
        P /beta-testing/clear
        G /beta-testing/dummy-files/{name}/download
    """,
    Permission.SEE_TEAM: """
        G /achievements
        G /achievements/steps
        G /achievements/progress
        G /what-we-track/week-reel
        G /calendar/events
        G /calendar/shows
        G /tasks
        G /tasks/scoreboard
        G /notes
        G /note-subjects
        G /show-jobs
        G /team
        G /names/suggestions
    """,
    Permission.SEE_OWNERS: """
        G /performance/owners
        G /performance/owners/pay-out
        G /performance/owners/{owner_id}/hours
        G /performance/owners/{owner_id}/pdf
    """,
    Permission.GOALS: """
        U /performance/goals
        U /performance/goals/audiences
        U /sabo/seasons
    """,
    Permission.IMPORT_CARDS: """
        P /inventory/imports
        A /inventory/imports/{import_id}
        P /inventory/imports/{import_id}/undo
    """,
    Permission.UPDATE: """
        P /update
        D /update
    """,
    Permission.SET_UP_BOOKS: """
        G /bookkeeping/expense-kinds/accounts
        P /bookkeeping/expense-kinds
        A /bookkeeping/expense-kinds/{key}
        P /bookkeeping/accounts/recommended
        U /bookkeeping/accounts/uses
        P /bookkeeping/accounts
        U /bookkeeping/accounts/{account_id}
        P /bookkeeping/accounts/archive
        P /bookkeeping/accounts/restore
        P /bookkeeping/accounts/delete
        P /bookkeeping/accounts/tax-rate
        P /bookkeeping/accounts/import
        P /bookkeeping/starting-balances
        P /bookkeeping/starting-balances/preview
        P /bookkeeping/starting-balances/undo
        P /bookkeeping/quickbooks-history
        P /bookkeeping/quickbooks-history/preview
        P /bookkeeping/rules
        U /bookkeeping/rules/{rule_id}
        D /bookkeeping/rules/{rule_id}
        P /bookkeeping/xero-comparison
    """,
    Permission.SEE_MILEAGE: """
        G /mileage/legs
        G /mileage/shows-without-drive
        G /mileage/shows/{show_id}/legs
    """,
    Permission.TAX_DOCUMENTS: """
        G /documents
        G /documents/expiring
        G /documents/cost-accounts
        G /documents/{document_id}/file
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
