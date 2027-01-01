"""GET and PUT /api/business: who this CARDLOT belongs to (#428), for Settings › My business, reports and invoices."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from ..deps import CurrentUser, DbSession
from ..models import BusinessProfile, CardKind, User
from ..permissions import Permission, may
from ..services import accounts as acct
from ..services import (
    business,
    business_choices,
    business_logo,
    document_folders,
    ebay_listing_text,
    features,
    first_start,
    payment_fees,
    sales_tax,
    selling_places,
    sign_in_page,
    whatnot,
)

router = APIRouter(prefix="/api/business", tags=["business"])

# Who fills in a form that asks how something was paid, or sees what was.
NAMES_PAYMENT_ACCOUNTS = (Permission.SELL, Permission.BUY, Permission.LOG_OWN, Permission.SEE_BOOKS)


class BusinessIn(BaseModel):
    legal_name: str = Field(max_length=120)
    display_name: str = Field(default="", max_length=120)
    address: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=120)
    state: str = Field(default="", max_length=2)
    time_zone: str = Field(default="", max_length=20)
    serial_prefix: str = Field(default="", max_length=5)
    first_month: int = Field(default=0, ge=0, le=12)  # of the business year; 0 keeps the one saved
    # What the business is, and how it files its taxes (business.TYPE_CHOICES); "" keeps the one saved
    legal_structure: str = Field(default="", max_length=20)
    tax_treatment: str = Field(default="", max_length=20)
    bank_account_id: int = Field(default=0, ge=0)  # where the business banks; 0 keeps the one saved


class TaxChangeIn(BaseModel):
    treatment: str = Field(max_length=20)  # of business.TAX_TREATMENTS


class TaxChangeOut(TaxChangeIn):
    model_config = ConfigDict(from_attributes=True)

    from_day: date


class BankChoice(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class SportChoices(BaseModel):
    hidden: list[str] = []
    added: list[str] = []


class UsualFeeIO(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    percent: str = Field(default="0", max_length=10)
    fixed_cents: int = 0


class SellingPlaceIn(BaseModel):
    name: str = Field(max_length=100)
    payment_method: acct.PaymentMethod
    collects_tax: bool
    fee: UsualFeeIO = UsualFeeIO()

    def details(self) -> selling_places.PlaceDetails:
        fee = payment_fees.UsualFee(**self.fee.model_dump())
        return selling_places.PlaceDetails(self.name, self.payment_method, self.collects_tax, fee)


class SellingPlaceOut(BaseModel):
    """One of the business's own places to sell (#493). Everyone may read its name; who can't see how the business is
    paid gets no more than that."""

    id: int
    channel: str  # what its sales are saved with: "place:3"
    name: str
    active: bool
    payment_method: str = ""
    collects_tax: bool = False
    fee: UsualFeeIO = UsualFeeIO()


class PaymentAccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    payment: str  # what the forms send as the payment method, such as "account:12"
    name: str
    is_credit_card: bool
    active: bool


class BusinessOut(BusinessIn):
    model_config = ConfigDict(from_attributes=True)

    logo_name: str = ""  # changes with every new logo; "" for none
    first_month_fixed_because: str = ""  # why it can't change any more; "" while it can
    type_fixed_because: str = ""
    tax_changes: list[TaxChangeOut] = []  # it files another way from these days on; before them, tax_treatment
    files_as_corporation: bool = False  # today: what an owner takes out isn't their pay
    bank_choices: list[BankChoice] = []
    bank_fixed_because: str = ""
    price_group_tops: list[int] = []  # where each price group ends, in cents (#494)
    main_color: str = business_choices.STARTING_MAIN_COLOR  # of business_choices.MAIN_COLORS (#494)
    features_off: list[str] = []  # what the business doesn't use, so the screens leave it out (#492)
    first_start: str = ""  # first_start.Show: whether a new business is still being set up (#441)
    sports: SportChoices = SportChoices()  # what the sport pick lists offer (#494)
    kinds: list[str] = []  # the kinds of card it sells, for the forms to offer (#436)
    collects_sales_tax: bool = False  # false: no screen mentions sales tax (#431)
    usual_fees: dict[str, UsualFeeIO] = {}  # what a way to be paid keeps, for the sale forms to fill in (#493)
    places: list[SellingPlaceOut] = []
    payment_accounts: list[PaymentAccountOut] = []  # to pay with or be paid into, beside bank, cash, PayPal and Venmo


class HomeLink(BaseModel):
    title: str = Field(max_length=30)
    url: str = Field(max_length=300)
    note: str = Field(default="", max_length=40)


class FeatureOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    name: str
    on: bool
    still_open: list[str]  # "12 cards are listed": said before it is turned off


class FeatureIn(BaseModel):
    on: bool


class SalesTaxRateIO(BaseModel):
    percent: str = Field(max_length=12)
    from_date: str = Field(default="", max_length=10)
    place: str = Field(default="", max_length=120)


class SalesTaxStateIO(BaseModel):
    """See ``StateTax`` in services/sales_tax.py. A switch is null until it is answered."""

    state: str = Field(max_length=2)
    files: str = Field(max_length=10)
    rates: list[SalesTaxRateIO] = Field(max_length=200)
    shipping_taxed: StrictBool | None = None
    shows_include_tax: StrictBool | None = None
    trade_in_off: StrictBool | None = None

    def to_service(self) -> sales_tax.StateTax:
        fields = self.model_dump()
        return sales_tax.StateTax(**{**fields, "rates": [sales_tax.Rate(**rate) for rate in fields["rates"]]})


class SalesTaxOut(BaseModel):
    home_state: str
    states: list[SalesTaxStateIO]


class SalesTaxRuleOut(BaseModel):
    """What to charge in one state or place on one day. The screens work out what they show from this."""

    state: str
    place: str
    percent: float
    shipping_taxed: bool | None
    shows_include_tax: bool | None
    trade_in_off: bool | None

    @classmethod
    def of(cls, rule: sales_tax.TaxRule, place: str) -> SalesTaxRuleOut:
        return cls(place=place, **{**asdict(rule), "percent": float(rule.percent)})


class SalesTaxOnDayOut(BaseModel):
    """``rules`` has one for each state and place. A state that isn't in it has no sales tax."""

    home_state: str
    rules: list[SalesTaxRuleOut]


def _out(session: DbSession, user: User, row: BusinessProfile) -> BusinessOut:
    out = BusinessOut.model_validate(row)
    out.first_month_fixed_because = business.first_month_fixed_because(session)
    out.type_fixed_because = business.type_fixed_because(session)
    out.tax_changes = [TaxChangeOut.model_validate(change) for change in business.tax_changes(session)]
    today = business.today(session)
    out.files_as_corporation = business.treatments_between(session, today, today)[0] in business.CORPORATIONS
    out.bank_account_id = business.bank_account_id(session)
    out.bank_choices = [BankChoice.model_validate(row) for row in business.bank_choices(session)]
    out.bank_fixed_because = business.bank_fixed_because(session)
    out.price_group_tops = business_choices.price_group_tops(session)
    out.main_color = business_choices.main_color(session)
    out.features_off = features.turned_off(session)
    out.first_start = first_start.shown(session)
    out.sports = SportChoices(**business_choices.sport_choices(session))
    out.kinds = business_choices.kinds_sold(session)
    out.collects_sales_tax = bool(sales_tax.states(session))
    for place in selling_places.places(session):
        out.places.append(
            SellingPlaceOut(id=place.id, channel=place.channel.value, name=place.name, active=place.hidden_at is None)
        )
    if any(may(user, needed) for needed in NAMES_PAYMENT_ACCOUNTS):
        for shown, place in zip(out.places, selling_places.places(session), strict=True):
            shown.payment_method, shown.collects_tax = place.payment_method, place.collects_tax
            shown.fee = UsualFeeIO.model_validate(selling_places.usual_fee(place))
        out.usual_fees = {
            payment: UsualFeeIO.model_validate(fee) for payment, fee in payment_fees.usual_fees(session).items()
        }
        out.payment_accounts = [PaymentAccountOut.model_validate(each) for each in acct.payment_accounts(session)]
    return out


@router.get("")
def get_business(session: DbSession, user: CurrentUser) -> BusinessOut:
    return _out(session, user, business.profile(session))


@router.put("")
def save_business(body: BusinessIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business.save(session, user, body.model_dump())
    session.commit()
    return _out(session, user, row)


class BundleBox(BaseModel):
    """Where a card goes after showings on Whatnot with no bids (#494)."""

    name: str = Field(max_length=40)
    after_showings: int  # 0: no card goes into a box


@router.get("/bundle-box")
def get_bundle_box(session: DbSession, _user: CurrentUser) -> BundleBox:
    return BundleBox(**whatnot.bundle_box(session))


@router.put("/bundle-box")
def save_bundle_box(body: BundleBox, session: DbSession, user: CurrentUser) -> BundleBox:
    box = whatnot.save_bundle_box(session, user, body.name, body.after_showings)
    session.commit()
    return BundleBox(**box)


class ListingText(BaseModel):
    text: str


@router.get("/ebay-listing-text")
def get_listing_text(session: DbSession, _user: CurrentUser) -> ListingText:
    return ListingText(text=ebay_listing_text.listing_text(session))


@router.put("/ebay-listing-text")
def save_listing_text(body: ListingText, session: DbSession, user: CurrentUser) -> ListingText:
    text = ebay_listing_text.save_listing_text(session, user, body.text)
    session.commit()
    return ListingText(text=text)


@router.put("/usual-fees")
def save_usual_fees(body: dict[str, UsualFeeIO], session: DbSession, user: CurrentUser) -> BusinessOut:
    """The whole list, by payment method."""
    fees = {payment: payment_fees.UsualFee(**fee.model_dump()) for payment, fee in body.items()}
    payment_fees.save(session, user, fees)
    session.commit()
    return _out(session, user, business.profile(session))


@router.post("/selling-places")
def add_selling_place(body: SellingPlaceIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    selling_places.add(session, user, body.details())
    session.commit()
    return _out(session, user, business.profile(session))


@router.put("/selling-places/{place_id}")
def change_selling_place(place_id: int, body: SellingPlaceIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    selling_places.change(session, user, place_id, body.details())
    session.commit()
    return _out(session, user, business.profile(session))


@router.put("/selling-places/{place_id}/on")
def show_selling_place(place_id: int, body: FeatureIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    """Off takes it off the list of places to sell; its past sales stay."""
    selling_places.show(session, user, place_id, on=body.on)
    session.commit()
    return _out(session, user, business.profile(session))


@router.put("/tax-changes/{from_day}")
def save_tax_change(from_day: date, body: TaxChangeIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    """The business files its taxes another way from that day on (#514). Earlier years keep theirs."""
    business.save_tax_change(session, user, from_day, body.treatment)
    session.commit()
    return _out(session, user, business.profile(session))


@router.delete("/tax-changes/{from_day}")
def remove_tax_change(from_day: date, session: DbSession, user: CurrentUser) -> BusinessOut:
    business.remove_tax_change(session, user, from_day)
    session.commit()
    return _out(session, user, business.profile(session))


@router.get("/logo")
def get_logo(request: Request, session: DbSession, _user: CurrentUser) -> FileResponse:
    return FileResponse(business_logo.logo_path(session, request.app.state.files_dir), media_type="image/png")


@router.put("/logo")
async def save_logo(file: UploadFile, request: Request, session: DbSession, user: CurrentUser) -> BusinessOut:
    data = await file.read(business_logo.MAX_LOGO_BYTES + 1)
    row = business_logo.save_logo(session, user, data, request.app.state.files_dir)
    session.commit()
    return _out(session, user, row)


@router.delete("/logo")
def remove_logo(session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business_logo.remove_logo(session, user)
    session.commit()
    return _out(session, user, row)


class SignInPageIn(BaseModel):
    shows_business: bool


class SignInPageOut(SignInPageIn):
    model_config = ConfigDict(from_attributes=True)

    name: str
    has_logo: bool


@router.get("/sign-in-page")
def get_sign_in_page(session: DbSession) -> SignInPageOut:
    """Without a login, because this is what someone sees before they sign in."""
    return SignInPageOut.model_validate(sign_in_page.sign_in_page(session))


@router.get("/sign-in-page/logo")
def get_sign_in_logo(request: Request, session: DbSession) -> FileResponse:
    return FileResponse(sign_in_page.logo_path(session, request.app.state.files_dir), media_type="image/png")


@router.put("/sign-in-page")
def save_sign_in_page(body: SignInPageIn, session: DbSession, user: CurrentUser) -> SignInPageOut:
    page = sign_in_page.save(session, user, body.shows_business)
    session.commit()
    return SignInPageOut.model_validate(page)


@router.get("/home-links")
def get_home_links(session: DbSession, _user: CurrentUser) -> list[HomeLink]:
    return [HomeLink(**link) for link in business_choices.home_links(session)]


@router.put("/home-links")
def save_home_links(body: list[HomeLink], session: DbSession, user: CurrentUser) -> list[HomeLink]:
    links = business_choices.save_home_links(session, user, [link.model_dump() for link in body])
    session.commit()
    return [HomeLink(**link) for link in links]


@router.put("/sports")
def save_sports(body: SportChoices, session: DbSession, user: CurrentUser) -> SportChoices:
    choices = business_choices.save_sport_choices(session, user, body.hidden, body.added)
    session.commit()
    return SportChoices(**choices)


@router.put("/kinds")
def save_kinds(body: list[CardKind], session: DbSession, user: CurrentUser) -> list[str]:
    kinds = business_choices.save_kinds_sold(session, user, body)
    session.commit()
    return kinds


@router.put("/price-groups")
def save_price_groups(body: list[int], session: DbSession, user: CurrentUser) -> list[int]:
    tops = business_choices.save_price_group_tops(session, user, body)
    session.commit()
    return tops


class FolderOut(BaseModel):
    name: str
    hidden: bool
    fixed: bool  # the accountant's folders, which stay as they are


class NewFolder(BaseModel):
    name: str


class FolderChange(BaseModel):
    """``name`` is the folder as it is called now; only what else is sent changes."""

    name: str
    new_name: str | None = None
    hidden: bool | None = None


def _folders(folders: list[dict]) -> list[FolderOut]:
    return [FolderOut(**each, fixed=each["name"] in document_folders.ACCOUNTANT_FOLDERS) for each in folders]


@router.get("/folders")
def get_folders(session: DbSession, _user: CurrentUser) -> list[FolderOut]:
    return _folders(document_folders.all_folders(session))


@router.post("/folders")
def add_folder(body: NewFolder, session: DbSession, user: CurrentUser) -> list[FolderOut]:
    folders = document_folders.add_folder(session, user, body.name)
    session.commit()
    return _folders(folders)


@router.patch("/folders")
def change_folder(body: FolderChange, session: DbSession, user: CurrentUser) -> list[FolderOut]:
    folders = document_folders.change_folder(session, user, body.name, new_name=body.new_name, hidden=body.hidden)
    session.commit()
    return _folders(folders)


class MainColor(BaseModel):
    color: str


@router.put("/main-color")
def save_main_color(body: MainColor, session: DbSession, user: CurrentUser) -> MainColor:
    color = business_choices.save_main_color(session, user, body.color)
    session.commit()
    return MainColor(color=color)


@router.get("/features")
def get_features(session: DbSession, _user: CurrentUser) -> list[FeatureOut]:
    return [FeatureOut.model_validate(feature) for feature in features.all_features(session)]


@router.put("/features/{key}")
def switch_feature(key: str, body: FeatureIn, session: DbSession, user: CurrentUser) -> list[FeatureOut]:
    features.switch(session, user, key, body.on)
    session.commit()
    return [FeatureOut.model_validate(feature) for feature in features.all_features(session)]


@router.get("/sales-tax")
def get_sales_tax(session: DbSession, _user: CurrentUser) -> SalesTaxOut:
    """Where the business collects sales tax (#431), for Settings."""
    states = [SalesTaxStateIO(**asdict(each)) for each in sales_tax.states(session)]
    return SalesTaxOut(home_state=sales_tax.home_state(session), states=states)


@router.put("/sales-tax")
def save_sales_tax(body: list[SalesTaxStateIO], session: DbSession, user: CurrentUser) -> SalesTaxOut:
    """The whole list. What is booked already keeps its tax."""
    sales_tax.save(session, user, [each.to_service() for each in body])
    session.commit()
    return get_sales_tax(session, user)


@router.get("/sales-tax/on/{day}")
def sales_tax_on(day: date, session: DbSession, _user: CurrentUser) -> SalesTaxOnDayOut:
    """The tax to charge on a day, for the screens that sell and trade."""
    rules = [
        SalesTaxRuleOut.of(sales_tax.rule(session, tax.state, day, place), place)
        for tax in sales_tax.states(session)
        for place in sorted({rate.place for rate in tax.rates})
    ]
    return SalesTaxOnDayOut(home_state=sales_tax.home_state(session), rules=rules)
