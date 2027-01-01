"""The few eBay calls Sabo's selling assistant and the Marketing page need (https://developer.ebay.com/docs). No
business rules live here.

Prices are read with the app's own keys. Listing a card also needs the seller's consent: Jesse signs in on eBay's
page and CARDLOT receives a token, never the eBay password.
"""

from __future__ import annotations

import base64
import http.client
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from .ebay_limits import LISTING_SEARCH, ORDER_REQUESTS, SLOW_DOWN, SWITCHED_OFF, CallLimits
from .errors import BookkeepingError

MARKETPLACE = "EBAY_US"
LANGUAGE = "en-US"
SPORTS_CARD_SINGLES_CATEGORY = "261328"
SPORTS_CARD_LOTS_CATEGORY = "261329"  # https://www.ebay.com/b/Sports-Trading-Card-Lots/261329
US_CATEGORY_TREE = "0"  # eBay's category tree for ebay.com

SCOPE_PUBLIC = "https://api.ebay.com/oauth/api_scope"
SCOPE_SOLD_PRICES = "https://api.ebay.com/oauth/api_scope/buy.marketplace.insights"
SELLER_SCOPES = (
    "https://api.ebay.com/oauth/api_scope/sell.inventory",
    "https://api.ebay.com/oauth/api_scope/sell.account.readonly",
)
SCOPE_ANALYTICS = "https://api.ebay.com/oauth/api_scope/sell.analytics.readonly"
# For what comes next (#227 step 1), asked for now so Jesse signs in only once:
SCOPE_ORDERS = "https://api.ebay.com/oauth/api_scope/sell.fulfillment.readonly"  # see orders (#231)
SCOPE_ORDERS_CHANGE = "https://api.ebay.com/oauth/api_scope/sell.fulfillment"
SCOPE_PAYOUTS = "https://api.ebay.com/oauth/api_scope/sell.finances"  # payouts and fees (#229)
SCOPE_MESSAGES = "https://api.ebay.com/oauth/api_scope/commerce.message"  # a note to the buyer (#231)
SCOPE_CANCEL = "https://api.ebay.com/oauth/api_scope/sell.cancellation"  # cancel an order (#231, step 4)
SCOPE_IDENTITY = "https://api.ebay.com/oauth/api_scope/commerce.identity.readonly"  # whose account it is (#462)
SCOPE_CLAIMS = "https://api.ebay.com/oauth/api_scope/sell.inquiry.read"  # see "item not received" (#318)
SCOPE_LISTINGS = "https://api.ebay.com/oauth/api_scope/sell.listing.read"  # our own live listings (#474)
# What listing needs. If eBay refuses a sign-in over a permission our keys don't have, this is offered instead.
BASIC_SIGN_IN_SCOPES = (*SELLER_SCOPES, SCOPE_ANALYTICS, SCOPE_IDENTITY)
# Everything the seller agrees to when signing in. Each token then asks only for what it needs, so a sign-in from
# before a scope was added can still list cards, and a missing one never breaks listing.
SIGN_IN_SCOPES = (
    *BASIC_SIGN_IN_SCOPES,
    SCOPE_ORDERS,
    SCOPE_ORDERS_CHANGE,
    SCOPE_PAYOUTS,
    SCOPE_MESSAGES,
    SCOPE_CANCEL,
    SCOPE_CLAIMS,
    SCOPE_LISTINGS,
)
# For keys without the newest permissions: orders and payouts must not have to wait for them.
SIGN_IN_WITHOUT_CLAIMS = tuple(scope for scope in SIGN_IN_SCOPES if scope not in (SCOPE_CLAIMS, SCOPE_LISTINGS))
SIGN_IN_WITHOUT_CANCELLING = tuple(scope for scope in SIGN_IN_WITHOUT_CLAIMS if scope != SCOPE_CANCEL)

# eBay's Cancellation API is GraphQL: https://developer.ebay.com/develop/api/spec/sell_cancellation.graphqls. The
# answer is one of several types, and eBay may add more. Nothing about the buyer is asked for.
CANCEL_ORDER = """
mutation CancelOrder($input: CreateOrderCancellationInput!) {
  createOrderCancellation(input: $input) {
    __typename
    ... on CreateOrderCancellationSuccess { orderCancellation { cancellationId } }
    ... on BusinessError { errorCode errorMessage }
  }
}
"""
CANCEL_SUCCESS = "CreateOrderCancellationSuccess"
OUT_OF_STOCK = "OUT_OF_STOCK"

# The seller's own live listings (#474), from the Listing API: also those made on eBay's own site, which the Inventory
# API leaves out (https://developer.ebay.com/support/knowledge-base/5276). Its fields are in eBay's own schema:
# https://github.com/eBay/listing-management-php-sdk/blob/main/specs/eBay_Graph.graphqls. Only what matching needs is
# asked for: no price and nothing about a buyer.
LIVE_LISTINGS = """
query LiveListings($input: SellerActiveListingSearchInput) {
  sellerListingSearch {
    activeListings(searchInput: $input) {
      __typename
      ... on SellerListings {
        listings { listingId listing { items { sku } sellerProduct { title } } }
        pagination { nextCursor }
      }
      ... on SellerListingSearchInvalidInput { errorCode errorMessage }
    }
  }
}
"""
LISTINGS_FOUND = "SellerListings"
LISTINGS_PER_PAGE = 200  # eBay's most
LISTING_PAGES = 200  # eBay's most

# Buyers who say an item never arrived (#318), from the Order Inquiry API, in the same schema. Nothing about the buyer
# is asked for, nor what they wrote.
NOT_RECEIVED_REQUESTS = """
query NotReceivedRequests($input: SellerOrderInquiriesInput!) {
  sellerOrderInquiries(input: $input) {
    __typename
    ... on SellerOrderInquiries {
      orderInquiries {
        inquiryId
        createdAt
        status { code }
        lineItems { orderLineItem { orderReference { orderId } } }
      }
      pagination { nextCursor }
    }
    ... on BusinessError { errorCode errorMessage }
  }
}
"""
REQUESTS_FOUND = "SellerOrderInquiries"
# eBay gives one of these groups at a time. Together they are every request.
REQUEST_GROUPS = ("AWAITING_ACTION_FROM_SELLER", "AWAITING_ACTION_FROM_EBAY", "CLOSED")
REQUEST_CLOSED = "CLOSED"
REQUESTS_PER_PAGE = 25
REQUEST_PAGES = 40

REQUEST_TIMEOUT_SECONDS = 30
RESULTS_PER_SEARCH = 200
FINANCES_PAGE_SIZE = 200
FINANCES_PAGES = 10
# Fetch a new token a little early, so it cannot run out in the middle of a request.
TOKEN_SAFETY_SECONDS = 60
NOTICE_KEY_KEPT_SECONDS = 60 * 60  # eBay asks apps to keep it about an hour

CONNECTION_FAILED = "CONNECTION_FAILED"
HTTP_TOO_MANY_REQUESTS = 429
NOT_APPROVED = "invalid_scope"
MOST_LISTINGS_PER_REPORT = 200
LISTING_VIEWS = "LISTING_VIEWS_TOTAL"
NO_TRAFFIC = "50030"  # the traffic report has nothing about these listings
SIGN_IN_AGAIN = "invalid_grant"
WRONG_KEYS = ("invalid_client", "unauthorized_client")
EBAY_OFF = "EBAY_OFF"  # whoever runs the server cut this business off (#444)
NO_CANCELLING_HERE = "NO_CANCELLING_HERE"
CANCEL_NOT_UNDERSTOOD = "CANCEL_NOT_UNDERSTOOD"
NO_LISTINGS_HERE = "NO_LISTINGS_HERE"
LISTINGS_NOT_UNDERSTOOD = "LISTINGS_NOT_UNDERSTOOD"
REQUESTS_NOT_UNDERSTOOD = "REQUESTS_NOT_UNDERSTOOD"
HTTP_FORBIDDEN = 403
NO_SUCH_KEY = (400, 404)


@dataclass(frozen=True)
class EbayAddresses:
    api: str
    media: str
    sign_in: str
    listing: str
    finances: str = ""  # eBay serves payouts from another host; "" means ``api``
    graphql: str = ""  # eBay's pretend site has none


ADDRESSES_BY_ENVIRONMENT = {
    "sandbox": EbayAddresses(
        api="https://api.sandbox.ebay.com",
        media="https://apim.sandbox.ebay.com",
        sign_in="https://auth.sandbox.ebay.com/oauth2/authorize",
        listing="https://www.sandbox.ebay.com/itm/",
        finances="https://apiz.sandbox.ebay.com",
    ),
    "production": EbayAddresses(
        api="https://api.ebay.com",
        media="https://apim.ebay.com",
        sign_in="https://auth.ebay.com/oauth2/authorize",
        listing="https://www.ebay.com/itm/",
        finances="https://apiz.ebay.com",
        graphql="https://graphqlapi.ebay.com/graphql",
    ),
}


@dataclass(frozen=True)
class NoticeKey:
    """The public key eBay's notices are signed with, and the digest that goes with it."""

    pem: str
    digest: str


@dataclass(frozen=True)
class OwnListing:
    """One of the seller's own live listings. ``skus`` are its Custom Labels: one listing with several choices can have
    one for each."""

    item_id: str
    title: str
    skus: tuple[str, ...]
    has_choices: bool


@dataclass(frozen=True)
class NotReceivedRequest:
    """A buyer says an item never arrived. eBay closes it with a refund, or because it did arrive: only the order says
    which."""

    inquiry_id: str
    order_id: str
    opened_at: datetime
    is_closed: bool


class EbayError(BookkeepingError):
    """eBay refused a request or could not be reached. ``code`` is eBay's error id, or one of the names above."""

    def __init__(self, code: str, message: str, status: int = 0) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


class EbayClient:
    def __init__(
        self,
        client_id: str,
        client_secret: str,
        redirect_name: str,
        environment: str,
        addresses: EbayAddresses | None = None,
    ) -> None:
        """``redirect_name`` is eBay's RuName: the name it gives to the page people return to after signing in."""
        if environment not in ADDRESSES_BY_ENVIRONMENT:
            raise ValueError(f"EBAY_ENV must be one of {', '.join(ADDRESSES_BY_ENVIRONMENT)}, not {environment!r}.")
        self.environment = environment
        self.client_secret = client_secret
        self.client_id = client_id
        self._redirect_name = redirect_name
        self._addresses = addresses or ADDRESSES_BY_ENVIRONMENT[environment]
        self._app_tokens: dict[str, tuple[str, float]] = {}
        self._app_token_lock = threading.Lock()
        self._notice_keys: dict[str, tuple[NoticeKey, float]] = {}
        self.limits = CallLimits()  # eBay's daily call limits and "slow down" answers (#275)

    def check_keys(self) -> None:
        """Raises EbayError unless eBay knows the App ID and the Cert ID together."""
        try:
            self._app_token(SCOPE_PUBLIC)
        except EbayError as error:
            if error.code not in WRONG_KEYS:
                raise
            raise EbayError(
                error.code,
                "eBay doesn't know this Cert ID with your App ID. Copy both again from “Production”. Did you just do "
                "the step about notices? eBay turns the keys on after that, so wait a few minutes and try again.",
                error.status,
            ) from error

    # Signing in

    def sign_in_url(self, state: str, scopes: Sequence[str] = SIGN_IN_SCOPES) -> str:
        """eBay's page where the seller allows CARDLOT to list for them. eBay hands ``state`` back unchanged."""
        query = {
            "client_id": self.client_id,
            "redirect_uri": self._redirect_name,
            "response_type": "code",
            "scope": " ".join(scopes),
            "state": state,
        }
        return f"{self._addresses.sign_in}?{urllib.parse.urlencode(query)}"

    def exchange_code(self, code: str) -> str:
        """The long-lived refresh token for the one-time ``code`` of a finished sign-in."""
        form = {"grant_type": "authorization_code", "code": code, "redirect_uri": self._redirect_name}
        return self._token(form)["refresh_token"]

    def seller_token(self, refresh_token: str, scopes: Sequence[str] = SELLER_SCOPES) -> str:
        form = {"grant_type": "refresh_token", "refresh_token": refresh_token, "scope": " ".join(scopes)}
        return self._token(form)["access_token"]

    def signed_in_user(self, token: str) -> str:
        """eBay's own id for whoever signed in, which never changes. ``token`` needs SCOPE_IDENTITY."""
        host = self._addresses.finances or self._addresses.api  # payouts and this one share a host
        answer = self._send("GET", f"{host}/commerce/identity/v1/user/", {"Authorization": f"Bearer {token}"})
        if not answer.get("userId"):
            raise EbayError("NO_USER_ID", "eBay did not say whose account this is. Try again.")
        return answer["userId"]

    # Notices (#462)

    def notice_key(self, key_id: str) -> NoticeKey | None:
        """The key behind the signature of an account deletion notice (Notification API, getPublicKey). None when eBay
        has no such key."""
        key, kept_until = self._notice_keys.get(key_id, (None, 0.0))
        if key is None or time.monotonic() >= kept_until:
            url = f"{self._addresses.api}/commerce/notification/v1/public_key/{urllib.parse.quote(key_id, safe='')}"
            # Outside the try: a refusal of our own keys says nothing about this one.
            headers = {"Authorization": f"Bearer {self._app_token(SCOPE_PUBLIC)}"}
            try:
                answer = self._send("GET", url, headers)
            except EbayError as refused:
                if refused.status in NO_SUCH_KEY:
                    return None
                raise
            key = NoticeKey(answer.get("key", ""), answer.get("digest", ""))
            self._notice_keys[key_id] = (key, time.monotonic() + NOTICE_KEY_KEPT_SECONDS)
        return key

    # Prices

    def recently_sold(self, words: str) -> list[dict[str, Any]]:
        """Sold in the last 90 days (Marketplace Insights). eBay opens this only to apps it has approved: the
        others get an EbayError with the code NOT_APPROVED."""
        return self._search("/buy/marketplace_insights/v1_beta/item_sales/search", SCOPE_SOLD_PRICES, words).get(
            "itemSales", []
        )

    def listed_now(self, words: str) -> list[dict[str, Any]]:
        """Fixed-price listings live now (Browse), cheapest first."""
        only = {"filter": "buyingOptions:{FIXED_PRICE},itemLocationCountry:US", "sort": "price"}
        return self._search("/buy/browse/v1/item_summary/search", SCOPE_PUBLIC, words, only).get("itemSummaries", [])

    # Listing a card

    def required_details(self) -> list[str]:
        """The names of the item specifics eBay requires for sports card singles (Taxonomy API,
        getItemAspectsForCategory, on the US category tree)."""
        query = urllib.parse.urlencode({"category_id": SPORTS_CARD_SINGLES_CATEGORY})
        path = f"/commerce/taxonomy/v1/category_tree/{US_CATEGORY_TREE}/get_item_aspects_for_category?{query}"
        headers = {"Authorization": f"Bearer {self._app_token(SCOPE_PUBLIC)}"}
        aspects = self._send("GET", self._addresses.api + path, headers).get("aspects", [])
        return [
            aspect["localizedAspectName"]
            for aspect in aspects
            if (aspect.get("aspectConstraint") or {}).get("aspectRequired") and aspect.get("localizedAspectName")
        ]

    def policies(self, token: str, kind: str) -> list[dict[str, Any]]:
        """The seller's saved policies. ``kind`` is payment, return or fulfillment (shipping)."""
        path = f"/sell/account/v1/{kind}_policy?marketplace_id={MARKETPLACE}"
        return self._seller_call("GET", path, token).get(f"{kind}Policies", [])

    def locations(self, token: str) -> list[dict[str, Any]]:
        return self._seller_call("GET", "/sell/inventory/v1/location", token).get("locations", [])

    def create_location(self, token: str, key: str, postal_code: str) -> None:
        body = {"location": {"address": {"postalCode": postal_code, "country": "US"}}, "locationTypes": ["WAREHOUSE"]}
        self._seller_call("POST", f"/sell/inventory/v1/location/{key}", token, body)

    def upload_image(self, token: str, data: bytes, content_type: str) -> str:
        """Put a photo on eBay's picture server and return its address there."""
        boundary = secrets.token_hex(16)
        head = (
            f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="card"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        )
        answer = self._send(
            "POST",
            f"{self._addresses.media}/commerce/media/v1_beta/image/create_image_from_file",
            {"Authorization": f"Bearer {token}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
            head.encode() + data + f"\r\n--{boundary}--\r\n".encode(),
        )
        if not answer.get("imageUrl"):
            raise EbayError("NO_IMAGE_URL", "eBay took the photo but did not say where it put it. Try again.")
        return answer["imageUrl"]

    def save_item(self, token: str, sku: str, item: dict[str, Any]) -> None:
        self._seller_call("PUT", f"/sell/inventory/v1/inventory_item/{urllib.parse.quote(sku)}", token, item)

    def offers_for(self, token: str, sku: str) -> list[dict[str, Any]]:
        """The offers already made for this SKU, live ones too. eBay answers 404 when there are none."""
        path = f"/sell/inventory/v1/offer?{urllib.parse.urlencode({'sku': sku, 'marketplace_id': MARKETPLACE})}"
        try:
            return self._seller_call("GET", path, token).get("offers", [])
        except EbayError as error:
            if error.status == 404:
                return []
            raise

    def create_offer(self, token: str, offer: dict[str, Any]) -> str:
        return self._seller_call("POST", "/sell/inventory/v1/offer", token, offer)["offerId"]

    def update_offer(self, token: str, offer_id: str, offer: dict[str, Any]) -> None:
        self._seller_call("PUT", f"/sell/inventory/v1/offer/{offer_id}", token, offer)

    def publish_offer(self, token: str, offer_id: str) -> str:
        """Make the listing live and return its eBay item number."""
        return self._seller_call("POST", f"/sell/inventory/v1/offer/{offer_id}/publish", token)["listingId"]

    def listing_fees(self, token: str, offer_id: str) -> list[dict[str, Any]]:
        """What eBay will charge for putting up an offer that isn't live yet (getListingFees): each ``feeType`` with its
        ``amount``. Not what it takes of a sale."""
        body = {"offers": [{"offerId": offer_id}]}
        answer = self._seller_call("POST", "/sell/inventory/v1/offer/get_listing_fees", token, body)
        return [fee for summary in answer.get("feeSummaries") or [] for fee in summary.get("fees") or []]

    def offer(self, token: str, offer_id: str) -> dict[str, Any]:
        """One offer as eBay has it now: its ``status`` and, once published, its ``listing``."""
        return self._seller_call("GET", f"/sell/inventory/v1/offer/{urllib.parse.quote(offer_id)}", token)

    def withdraw_offer(self, token: str, offer_id: str) -> None:
        """End the listing of a published offer (withdrawOffer). The offer stays, so the card can be listed again."""
        self._seller_call("POST", f"/sell/inventory/v1/offer/{urllib.parse.quote(offer_id)}/withdraw", token)

    def delete_offer(self, token: str, offer_id: str) -> None:
        """Take one card out of a "pick your card" listing, and out of its group (deleteOffer). Not one that sold."""
        self._seller_call("DELETE", f"/sell/inventory/v1/offer/{urllib.parse.quote(offer_id)}", token)

    def item_groups(self, token: str, sku: str) -> list[str]:
        """The keys of the "pick your card" listings that this item is in, over or not."""
        item = self._seller_call("GET", f"/sell/inventory/v1/inventory_item/{urllib.parse.quote(sku)}", token)
        return item.get("inventoryItemGroupKeys") or []

    def items_in_group(self, token: str, key: str) -> list[str]:
        """The Custom Labels of a "pick your card" listing's items."""
        group = self._seller_call("GET", f"/sell/inventory/v1/inventory_item_group/{urllib.parse.quote(key)}", token)
        return group.get("variantSKUs") or []

    def save_item_group(self, token: str, key: str, group: dict[str, Any]) -> None:
        self._seller_call("PUT", f"/sell/inventory/v1/inventory_item_group/{urllib.parse.quote(key)}", token, group)

    def delete_item_group(self, token: str, key: str) -> None:
        """Only the group: its items and offers stay."""
        self._seller_call("DELETE", f"/sell/inventory/v1/inventory_item_group/{urllib.parse.quote(key)}", token)

    def publish_item_group(self, token: str, key: str) -> str:
        """Put all the group's offers up as one listing, and return its eBay item number."""
        body = {"inventoryItemGroupKey": key, "marketplaceId": MARKETPLACE}
        answer = self._seller_call("POST", "/sell/inventory/v1/offer/publish_by_inventory_item_group", token, body)
        return answer["listingId"]

    def withdraw_item_group(self, token: str, key: str) -> None:
        """End the whole "pick your card" listing."""
        body = {"inventoryItemGroupKey": key, "marketplaceId": MARKETPLACE}
        self._seller_call("POST", "/sell/inventory/v1/offer/withdraw_by_inventory_item_group", token, body)

    def has_bids(self, item_id: str) -> bool | None:
        """Whether someone has bid on one of our own auctions (Browse API, getItemByLegacyId: an offer doesn't say).
        None when eBay doesn't tell. What was bid is never looked at."""
        query = urllib.parse.urlencode({"legacy_item_id": item_id})
        url = f"{self._addresses.api}/buy/browse/v1/item/get_item_by_legacy_id?{query}"
        headers = {"Authorization": f"Bearer {self._app_token(SCOPE_PUBLIC)}", "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE}
        bids = self._send("GET", url, headers).get("bidCount")
        return None if bids is None else bids > 0

    def listing_url(self, listing_id: str) -> str:
        return self._addresses.listing + listing_id

    def live_listings(self, token: str) -> list[OwnListing]:
        """All of the seller's own live listings on ebay.com, however they were made. ``token`` needs SCOPE_LISTINGS.
        All or nothing: with a part missing, a card could look as if it had no listing."""
        if not self._addresses.graphql:
            raise EbayError(NO_LISTINGS_HERE, "This is eBay's pretend site: there are no real listings to match.")
        found: dict[str, OwnListing] = {}  # by item number: one can show up twice when another ends in between
        paging: dict[str, Any] = {"maxPageSize": LISTINGS_PER_PAGE}
        for page in range(1, LISTING_PAGES + 1):
            wanted = {
                "filters": {"marketplaces": [MARKETPLACE]},
                "sort": {"field": "LISTING_ID"},
                "pagination": paging,
            }
            answer = self._graphql(token, LIVE_LISTINGS, {"input": wanted}, counted_as=LISTING_SEARCH)
            result = ((answer.get("data") or {}).get("sellerListingSearch") or {}).get("activeListings") or {}
            if answer.get("errors") or result.get("__typename") != LISTINGS_FOUND:
                raise self._graphql_refusal(answer, result, LISTINGS_NOT_UNDERSTOOD, LISTING_SEARCH)
            for each in result.get("listings") or []:
                found[each["listingId"]] = _own_listing(each)
            cursor = (result.get("pagination") or {}).get("nextCursor")
            if not cursor:
                return list(found.values())
            paging = {"pageCursor": cursor, "pageIndex": page}
        most = LISTINGS_PER_PAGE * LISTING_PAGES
        raise EbayError(LISTINGS_NOT_UNDERSTOOD, f"You have more than {most:,} listings, more than eBay lists at once.")

    # Payouts (#229). ``token`` needs SCOPE_PAYOUTS, and SCOPE_ORDERS for ``order``. US sellers need no signed calls.

    def payouts(self, token: str, since: datetime) -> list[dict[str, Any]]:
        """Payouts eBay has sent since then."""
        window = f"payoutDate:[{since.astimezone(UTC):%Y-%m-%dT%H:%M:%S.000Z}..]"
        query = {"filter": [window, "payoutStatus:{SUCCEEDED}"]}
        return self._finances_pages("/sell/finances/v1/payout", token, query, "payouts")

    def payout_transactions(self, token: str, payout_id: str) -> list[dict[str, Any]]:
        query = {"filter": f"payoutId:{{{payout_id}}}"}
        return self._finances_pages("/sell/finances/v1/transaction", token, query, "transactions")

    def changed_orders(self, token: str, since: datetime) -> list[dict[str, Any]]:
        """Orders that are new or changed since then (#231, step 3). ``token`` needs SCOPE_ORDERS."""
        window = f"lastmodifieddate:[{since.astimezone(UTC):%Y-%m-%dT%H:%M:%S.000Z}..]"
        found: list[dict[str, Any]] = []
        for page in range(FINANCES_PAGES):
            query = {"filter": window, "limit": FINANCES_PAGE_SIZE, "offset": page * FINANCES_PAGE_SIZE}
            answer = self._seller_call("GET", f"/sell/fulfillment/v1/order?{urllib.parse.urlencode(query)}", token)
            found += answer.get("orders", [])
            if len(found) >= answer.get("total", 0):
                break
        return found

    def order(self, token: str, order_id: str) -> dict[str, Any]:
        return self._seller_call("GET", f"/sell/fulfillment/v1/order/{urllib.parse.quote(order_id)}", token)

    def not_received_requests(self, token: str, since: datetime) -> list[NotReceivedRequest]:
        """Each "item not received" request opened since then, open or closed. ``token`` needs SCOPE_CLAIMS and
        SCOPE_ORDERS. None on the pretend site, which has no such API."""
        if not self._addresses.graphql:
            return []
        between = {"startDateTime": _utc_text(since), "endDateTime": _utc_text(datetime.now(UTC))}
        found: dict[str, NotReceivedRequest] = {}
        for group in REQUEST_GROUPS:
            wanted: dict[str, Any] = {
                "initialPage": {"filter": {"presets": group, "createdBetween": between}, "sort": {}},
            }
            for _page in range(REQUEST_PAGES):
                answer = self._graphql(token, NOT_RECEIVED_REQUESTS, {"input": wanted}, counted_as=ORDER_REQUESTS)
                result = (answer.get("data") or {}).get("sellerOrderInquiries") or {}
                if answer.get("errors") or result.get("__typename") != REQUESTS_FOUND:
                    raise self._graphql_refusal(answer, result, REQUESTS_NOT_UNDERSTOOD, ORDER_REQUESTS)
                for each in result.get("orderInquiries") or []:
                    found[each["inquiryId"]] = _not_received_request(each)
                cursor = (result.get("pagination") or {}).get("nextCursor")
                if not cursor:
                    break
                wanted = {"pageInfo": {"maxPageSize": REQUESTS_PER_PAGE, "pageCursor": cursor}}
        return list(found.values())

    @property
    def can_cancel_orders(self) -> bool:
        return bool(self._addresses.graphql)

    def cancel_order(self, token: str, order_id: str) -> str:
        """Cancel a whole order because we no longer have the card, and give eBay's number for the cancellation. eBay
        refunds the buyer and it can't be taken back, so call this only after a person's click. Never listed again:
        the card is gone. ``token`` needs SCOPE_CANCEL. Never retried: after an error, look at the order first."""
        if not self.can_cancel_orders:
            raise EbayError(NO_CANCELLING_HERE, "Orders can't be cancelled on eBay's pretend site.")
        wanted = {"orderId": order_id, "contractCancellationReason": OUT_OF_STOCK, "relistAllItems": False}
        answer = self._graphql(token, CANCEL_ORDER, {"input": wanted})
        result = (answer.get("data") or {}).get("createOrderCancellation") or {}
        kind = result.get("__typename", "")
        if kind == CANCEL_SUCCESS:
            return (result.get("orderCancellation") or {}).get("cancellationId") or kind
        path = urllib.parse.urlparse(self._addresses.graphql).path
        raise self._graphql_refusal(answer, result, CANCEL_NOT_UNDERSTOOD, path)

    def _graphql(self, token: str, query: str, variables: dict[str, Any], counted_as: str = "") -> dict[str, Any]:
        headers = {
            "Authorization": f"Bearer {token}",
            "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE,
            "Content-Type": "application/json",
        }
        body = json.dumps({"query": query, "variables": variables}).encode()
        return self._send("POST", self._addresses.graphql, headers, body, counted_as)

    def _graphql_refusal(self, answer: dict[str, Any], result: dict[str, Any], code: str, counted_as: str) -> EbayError:
        """Why a GraphQL call didn't do what was asked. ``code`` is for an answer CARDLOT doesn't know."""
        kind = result.get("__typename", "")
        if result.get("errorMessage"):
            return EbayError(kind, f"eBay refused: {result['errorMessage']} ({result.get('errorCode') or kind})")
        if kind and not answer.get("errors"):
            return EbayError(code, f"eBay gave an answer CARDLOT doesn't know: {kind}.")
        # GraphQL says what went wrong in ``errors``, with HTTP status 200 even for "too many requests".
        reason = str(((answer.get("errors") or [{}])[0] or {}).get("message") or "no reason given")
        if "too many requests" in reason.lower():
            return EbayError(SLOW_DOWN, self.limits.slow_down(counted_as, None), HTTP_TOO_MANY_REQUESTS)
        return EbayError(code, f"eBay refused: {reason}")

    def _finances_pages(self, path: str, token: str, query: dict[str, Any], key: str) -> list[dict[str, Any]]:
        headers = {"Authorization": f"Bearer {token}", "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE}
        host = self._addresses.finances or self._addresses.api
        found: list[dict[str, Any]] = []
        for page in range(FINANCES_PAGES):
            paged = {**query, "limit": FINANCES_PAGE_SIZE, "offset": page * FINANCES_PAGE_SIZE}
            answer = self._send("GET", f"{host}{path}?{urllib.parse.urlencode(paged, doseq=True)}", headers)
            found += answer.get(key, [])
            if len(found) >= answer.get("total", 0):
                return found
        raise EbayError(CONNECTION_FAILED, "eBay sent more lines than CARDLOT reads at once. Drop the payout file.")

    # Analytics

    def traffic_totals(self, token: str, start: date, end: date, metrics: Sequence[str]) -> dict[str, int]:
        """Each metric of the traffic report, added up over the days (at most 90). ``token`` needs SCOPE_ANALYTICS."""
        query = {
            "dimension": "DAY",
            "metric": ",".join(metrics),
            "filter": f"marketplace_ids:{{{MARKETPLACE}}},date_range:[{start:%Y%m%d}..{end:%Y%m%d}]",
        }
        report = self._seller_call("GET", f"/sell/analytics/v1/traffic_report?{urllib.parse.urlencode(query)}", token)
        totals = dict.fromkeys(metrics, 0)
        keys = [metric["key"] for metric in report.get("header", {}).get("metrics", [])]
        for day in report.get("records", []):
            for key, figure in zip(keys, day["metricValues"], strict=True):
                if figure.get("applicable") and key in totals:
                    totals[key] += int(figure["value"])
        return totals

    def listing_views(self, token: str, item_ids: Sequence[str], start: date, end: date) -> dict[str, int]:
        """How often each listing was looked at, by item number (at most MOST_LISTINGS_PER_REPORT, and 90 days). One
        that eBay has no figure for is left out, such as a listing of today. ``token`` needs SCOPE_ANALYTICS."""
        dates = f"date_range:[{start:%Y%m%d}..{end:%Y%m%d}]"
        query = {
            "dimension": "LISTING",
            "metric": LISTING_VIEWS,
            "filter": f"marketplace_ids:{{{MARKETPLACE}}},listing_ids:{{{'|'.join(item_ids)}}},{dates}",
        }
        try:
            path = f"/sell/analytics/v1/traffic_report?{urllib.parse.urlencode(query)}"
            report = self._seller_call("GET", path, token)
        except EbayError as error:
            if error.code == NO_TRAFFIC:
                return {}
            raise
        views = {}
        for listing in report.get("records", []):
            [item_id], [figure] = listing["dimensionValues"], listing["metricValues"]
            if figure.get("applicable"):
                views[item_id["value"]] = int(figure["value"])
        return views

    # Requests

    def _search(self, path: str, scope: str, words: str, extra: dict[str, str] | None = None) -> dict[str, Any]:
        query = {
            "q": words,
            "category_ids": SPORTS_CARD_SINGLES_CATEGORY,
            "limit": str(RESULTS_PER_SEARCH),
            **(extra or {}),
        }
        headers = {"Authorization": f"Bearer {self._app_token(scope)}", "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE}
        try:
            return self._send("GET", f"{self._addresses.api}{path}?{urllib.parse.urlencode(query)}", headers)
        except EbayError as error:
            if error.status == HTTP_FORBIDDEN:
                raise EbayError(NOT_APPROVED, str(error), error.status) from error
            raise

    def _app_token(self, scope: str) -> str:
        with self._app_token_lock:
            token, expires_at = self._app_tokens.get(scope, ("", 0.0))
            if time.monotonic() >= expires_at:
                answer = self._token({"grant_type": "client_credentials", "scope": scope})
                token = answer["access_token"]
                self._app_tokens[scope] = (token, time.monotonic() + answer["expires_in"] - TOKEN_SAFETY_SECONDS)
            return token

    def _token(self, form: dict[str, str]) -> dict[str, Any]:
        keys = base64.b64encode(f"{self.client_id}:{self.client_secret}".encode()).decode()
        headers = {"Authorization": f"Basic {keys}", "Content-Type": "application/x-www-form-urlencoded"}
        url = f"{self._addresses.api}/identity/v1/oauth2/token"
        return self._send("POST", url, headers, urllib.parse.urlencode(form).encode())

    def _seller_call(self, method: str, path: str, token: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Content-Language": LANGUAGE,
            "Accept-Language": LANGUAGE,
        }
        data = None if body is None else json.dumps(body).encode()
        return self._send(method, self._addresses.api + path, headers, data)

    def _send(
        self, method: str, url: str, headers: dict[str, str], data: bytes | None = None, counted_as: str = ""
    ) -> dict[str, Any]:
        """``counted_as``: the name its calls are counted under, when that isn't the address (ebay_limits.LIMITS)."""
        path = counted_as or urllib.parse.urlparse(url).path
        refused = self.limits.before_call(path)
        if refused == SWITCHED_OFF:
            raise EbayError(EBAY_OFF, refused)
        if refused:
            raise EbayError(SLOW_DOWN, refused, HTTP_TOO_MANY_REQUESTS)
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                # Saving an item or a location answers with an empty body.
                return json.loads(response.read() or b"{}")
        except urllib.error.HTTPError as error:
            if error.code == HTTP_TOO_MANY_REQUESTS:
                words = self.limits.slow_down(path, error.headers.get("Retry-After") if error.headers else None)
                raise EbayError(SLOW_DOWN, words, error.code) from error
            raise _refusal(error) from error
        except (OSError, ValueError, http.client.HTTPException) as error:
            raise EbayError(CONNECTION_FAILED, "Could not reach eBay. Check the internet and try again.") from error


def _own_listing(found: dict[str, Any]) -> OwnListing:
    listing = found.get("listing") or {}
    items = listing.get("items") or []
    return OwnListing(
        item_id=found["listingId"],
        title=(listing.get("sellerProduct") or {}).get("title") or "",
        skus=tuple(item["sku"].strip() for item in items if (item.get("sku") or "").strip()),
        has_choices=len(items) > 1,
    )


def _not_received_request(found: dict[str, Any]) -> NotReceivedRequest:
    orders = [(line["orderLineItem"].get("orderReference") or {}).get("orderId") for line in found["lineItems"]]
    return NotReceivedRequest(
        inquiry_id=found["inquiryId"],
        order_id=next(filter(None, orders), ""),
        opened_at=datetime.fromisoformat(found["createdAt"]),
        is_closed=found["status"]["code"] == REQUEST_CLOSED,
    )


def _utc_text(moment: datetime) -> str:
    return f"{moment.astimezone(UTC):%Y-%m-%dT%H:%M:%S.000Z}"


def _refusal(error: urllib.error.HTTPError) -> EbayError:
    """eBay's sign-in answers {error, error_description}; its other calls answer {errors: [{errorId, message}]}."""
    try:
        details = json.load(error)
    except ValueError:
        details = {}
    first = (details.get("errors") or [{}])[0]
    code = str(details.get("error") or first.get("errorId") or f"HTTP_{error.code}")
    if code == SIGN_IN_AGAIN:
        return EbayError(code, "eBay wants you to sign in again. Connect eBay once more.", error.code)
    reason = details.get("error_description") or first.get("longMessage") or first.get("message") or "no reason given"
    return EbayError(code, f"eBay refused: {reason} ({code})", error.code)
