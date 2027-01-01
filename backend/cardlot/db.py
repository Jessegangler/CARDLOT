"""Engine and session factory."""

from __future__ import annotations

from collections.abc import Iterable, Iterator, Sequence
from contextlib import contextmanager

from sqlalchemy import (
    Column,
    ColumnElement,
    Enum,
    MetaData,
    Table,
    and_,
    bindparam,
    create_engine,
    event,
    func,
    inspect,
    or_,
    select,
    text,
    update,
)
from sqlalchemy.engine import Engine
from sqlalchemy.orm import InstrumentedAttribute, Session, sessionmaker
from sqlalchemy.schema import CreateTable

from . import db_steps
from .models import (
    Account,
    Base,
    BusinessChoice,
    BusinessProfile,
    CardShowSale,
    ChannelColumn,
    EntrySource,
    ExpenseKind,
    GoalTarget,
    JournalEntry,
    JournalLine,
    Notification,
    Owner,
    OwnerShare,
    SaboFinding,
    Sale,
    SalePileItem,
    ShippingWatchStart,
    ShowJob,
    User,
)
from .sign_in_keys import SESSION_INFO, SignInKeys

# How long one change waits for another to be saved. An import of thousands of cards takes a while.
SAVE_WAIT_SECONDS = 30


def make_engine(url: str) -> Engine:
    kwargs = {}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False, "timeout": SAVE_WAIT_SECONDS}
    engine = create_engine(url, **kwargs)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - trivial
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA journal_mode=WAL")
            cur.close()

    return engine


# Our own books, from before the name could be typed: they keep printing what they printed. The one place in the
# code that may hold these names.
OUR_NAMES = {"legal_name": "JLJCARDLOT LLC", "display_name": "CARDLOT LLC", "state": "MI"}
# The owners the code was written for (#429), each a third, with the capital and draws account they have always had.
OUR_OWNERS = {"Jesse": ("3100", "3200"), "Lucas": ("3110", "3210"), "Jaren": ("3120", "3220")}
OUR_TYPE = {"legal_structure": "llc", "tax_treatment": "partnership"}


def init_db(engine: Engine) -> None:
    """Create every table that does not exist yet, and add new columns to tables that do. Anything beyond that is a
    numbered step (db_steps.py)."""
    db_steps.check(engine)
    brand_new = not inspect(engine).get_table_names()
    had_pile_items = inspect(engine).has_table(SalePileItem.__tablename__)
    had_books = inspect(engine).has_table(JournalEntry.__tablename__)
    had_goal_targets = inspect(engine).has_table(GoalTarget.__tablename__)
    had_business = inspect(engine).has_table(BusinessProfile.__tablename__)
    had_owners = inspect(engine).has_table(Owner.__tablename__)
    had_show_jobs = inspect(engine).has_table(ShowJob.__tablename__)
    Base.metadata.create_all(engine)
    if engine.dialect.name == "postgresql":
        _free_the_channels(engine)
        _add_missing_choices(engine)
    added = _add_missing_columns(engine, Base.metadata.sorted_tables)
    if "sabo_findings.rang_at" in added:
        _mark_older_findings_rung(engine)
    _mark_older_grading_lines(engine)
    if not had_pile_items:
        _fill_pile_items(engine)
    if "sale_items.refund_fees_cents" in added:
        _put_refunds_on_sales(engine)
    _start_shipping_watch(engine)
    if had_books and not had_goal_targets:
        _remember_goals(engine)
    if had_books and not had_business:
        _fill_our_business(engine)
    elif "business_profile.state" in added:
        _fill_our_state(engine)
    if had_books and "journal_lines.tax_state" in added:
        _fill_our_sales_tax(engine)
    if had_books and not had_owners:
        _fill_our_owners(engine)
    if not had_show_jobs:
        _fill_show_jobs(engine)
    elif "show_jobs.needs" in added:
        _mark_first_job_needs(engine)
    _fill_expense_kinds(engine)
    if brand_new:
        _open_first_start(engine)
    db_steps.take(engine, brand_new)
    _allow_empty(engine, Notification.__table__, "account_id")  # it was required until backups got notifications
    _add_missing_indexes(engine, Base.metadata.sorted_tables)  # last: building a table again leaves its indexes behind


def init_tables(engine: Engine, tables: Sequence[Table]) -> None:
    """The same for a database with only some tables: the front desk's (#443)."""
    for metadata in {table.metadata for table in tables}:
        metadata.create_all(engine, tables=[table for table in tables if table.metadata is metadata])
    _add_missing_columns(engine, tables)
    _add_missing_indexes(engine, tables)


def _start_shipping_watch(engine: Engine) -> None:
    """Remember the first start with the shipping watch, so the sales from before it never fill its list."""
    with Session(engine) as session:
        if session.scalar(select(ShippingWatchStart.id)) is None:
            session.add(_shipping_watch_from_today(session))
            session.commit()


def _shipping_watch_from_today(session: Session) -> ShippingWatchStart:
    from .services import business  # here, because most services are loaded after this file

    return ShippingWatchStart(started_on=business.today(session))


def _open_first_start(engine: Engine) -> None:
    with Session(engine) as session:
        session.add(_first_start())
        session.commit()


def _first_start() -> BusinessChoice:
    from .services import first_start  # imported here: the services import this module

    return first_start.new()


def add_first_rows(session: Session) -> None:
    """What a new, empty CARDLOT starts with, for one that was cleared while it runs (development/clear_everything.py).
    ``init_db`` adds the same to a new database."""
    first = (_shipping_watch_from_today(session), _first_start(), *_first_show_jobs(), *_first_expense_kinds())
    session.add_all(first)


def _add_missing_columns(engine: Engine, tables: Sequence[Table]) -> set[str]:
    """Add columns that were added to the models after a database was created (``create_all`` skips them).
    Answers which ones, as "table.column"."""
    added = set()
    inspector = inspect(engine)
    with engine.begin() as connection:
        for table in tables:
            existing = {column["name"] for column in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name not in existing:
                    definition = _new_column_definition(column, engine)
                    connection.execute(text(f"ALTER TABLE {table.name} ADD COLUMN {definition}"))
                    added.add(str(column))
    return added


def _add_missing_choices(engine: Engine) -> None:
    """PostgreSQL keeps the choices of an ``Enum`` column, such as the roles, in a type of its own, and refuses one that
    came after the type was made. SQLite keeps no list, so it needs nothing."""
    existing = {each["name"]: each["labels"] for each in inspect(engine).get_enums()}
    enums = {
        column.type.name: column.type
        for table in Base.metadata.sorted_tables
        for column in table.columns
        if isinstance(column.type, Enum)
    }
    quote = engine.dialect.identifier_preparer.quote
    # A new choice can't be used in the transaction that adds it, so each is saved at once.
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        for name, enum in enums.items():
            for choice in enum.enums:
                if choice not in existing.get(name, enum.enums):
                    connection.execute(text(f"ALTER TYPE {quote(name)} ADD VALUE IF NOT EXISTS '{choice}'"))


def _free_the_channels(engine: Engine) -> None:
    """The channels were a fixed list on PostgreSQL until a business could add its own places to sell (#493). The words
    in the columns stay the same."""
    inspector = inspect(engine)
    quote = engine.dialect.identifier_preparer.quote
    with engine.begin() as connection:
        for table in Base.metadata.sorted_tables:
            saved = {column["name"]: column["type"] for column in inspector.get_columns(table.name)}
            for column in table.columns:
                if isinstance(column.type, ChannelColumn) and isinstance(saved.get(column.name), Enum):
                    where, name = quote(table.name), quote(column.name)
                    connection.execute(text(f"ALTER TABLE {where} ALTER {name} TYPE VARCHAR(20) USING {name}::text"))


def _add_missing_indexes(engine: Engine, tables: Sequence[Table]) -> None:
    """``create_all`` gives an index only to a table it makes, not to one that was there before the index was."""
    inspector = inspect(engine)
    with engine.begin() as connection:
        for table in tables:
            existing = {index["name"] for index in inspector.get_indexes(table.name)}
            for index in table.indexes:
                if index.name not in existing:
                    index.create(connection)


def _mark_older_findings_rung(engine: Engine) -> None:
    """Before ``rang_at``, a finding could only ring when it was found. Without this, every open one rings again."""
    with engine.begin() as connection:
        connection.execute(update(SaboFinding).values(rang_at=SaboFinding.first_seen_at))


def _mark_older_grading_lines(engine: Engine) -> None:
    """Fill ``is_grading`` on lines saved before that column. Until then only their text told a grading fee apart."""
    prefix = "Grading: "
    purchases = select(JournalEntry.id).where(JournalEntry.source == EntrySource.PURCHASE)
    is_grading = and_(
        func.substr(JournalLine.description, 1, len(prefix)) == prefix,
        JournalLine.debit_cents > 0,
        JournalLine.card_id.is_not(None),
        JournalLine.entry_id.in_(purchases),
    )
    with engine.begin() as connection:
        connection.execute(update(JournalLine).where(JournalLine.is_grading.is_(None)).values(is_grading=is_grading))


def _remember_goals(engine: Engine) -> None:
    """Goals set before ``GoalTarget``: they count from the period we are in."""
    from .services import goals  # imported here: the services import this module

    with Session(engine) as session:
        goals.remember_current(session)
        session.commit()


def _fill_pile_items(engine: Engine) -> None:
    """Event sales from before ``SalePileItem`` have their low-value cards only in the event's own lines and in their
    entry. Without this, the tax return and a refund would go on leaving them out."""
    with Session(engine) as session:
        sold = select(Sale, CardShowSale).join(CardShowSale, CardShowSale.entry_id == Sale.entry_id)
        for sale, logged in session.execute(sold).all():
            undone = logged.entry.reversed_by_entry_id is not None
            unnamed = [line for line in logged.entry.lines if line.card_id is None and line.debit_cents]
            costs = {line.description: line.debit_cents for line in unnamed}
            for line in logged.lines:
                if line.card_id is None:
                    sale.pile_items.append(
                        SalePileItem(
                            description=line.description,
                            count=line.count,
                            price_cents=line.price_cents,
                            cost_cents=costs.pop(f"{line.count:,} x {line.description}", 0),
                            refunded_cents=line.price_cents if undone else 0,
                            returned=line.count if undone else 0,
                        )
                    )
        session.commit()


def _put_refunds_on_sales(engine: Engine) -> None:
    """Refunds of eBay and Whatnot posted before #720 are in the books, but their sales never heard of them."""
    from .services import order_refunds  # imported here: the services import this module

    with Session(engine) as session:
        order_refunds.put_on_sales(session, order_refunds.posted_refunds(session))
        session.commit()


def _fill_our_business(engine: Engine) -> None:
    """A CARDLOT that had books before the business had a settings page is ours (#428): it keeps our names."""
    with Session(engine) as session:
        session.add(BusinessProfile(**OUR_NAMES))
        session.commit()


def _fill_our_state(engine: Engine) -> None:
    """Our own details were filled in before there was a state. Another business picks its own."""
    ours = BusinessProfile.legal_name == OUR_NAMES["legal_name"]
    with engine.begin() as connection:
        connection.execute(update(BusinessProfile).where(ours).values(state=OUR_NAMES["state"]))


def _fill_our_sales_tax(engine: Engine) -> None:
    """Until #431 CARDLOT charged one state's tax, by rules in its code. The business that used it keeps those rules, as
    answers it can see and change; what it booked is marked as that state's, and no amount changes."""
    state = OUR_NAMES["state"]
    rules = {
        "state": state,
        "files": "quarter",
        "rates": [{"percent": "6", "from_date": "", "place": ""}],
        "shipping_taxed": False,
        "shows_include_tax": True,
        "trade_in_off": False,
    }
    with Session(engine) as session:
        ours = or_(BusinessProfile.legal_name == OUR_NAMES["legal_name"], BusinessProfile.state == state)
        charged = select(Sale.id).where(Sale.tax_cents != 0).limit(1)  # it can only be this state's
        if session.scalar(select(BusinessProfile.id).where(ours)) is None and session.scalar(charged) is None:
            return
        session.merge(BusinessChoice(key="sales_tax", value=[rules]))
        tax_account = select(Account.id).where(Account.code == "2230")
        session.execute(update(JournalLine).where(JournalLine.account_id.in_(tax_account)).values(tax_state=state))
        session.commit()


def _fill_our_owners(engine: Engine) -> None:
    """Books from before the owners were a list are ours: the same three, the same accounts, a third each."""
    with Session(engine) as session:
        add_our_owners(session)
        session.commit()


def add_our_owners(session: Session) -> None:
    from .services import business, owners  # imported here: the services import this module

    for name, (capital_code, draws_code) in OUR_OWNERS.items():
        login = session.scalar(select(User.id).where(func.lower(User.username) == name.lower()))
        owner = Owner(key=name.lower(), name=name, user_id=login, capital_code=capital_code, draws_code=draws_code)
        session.add(owner)
        session.flush()  # one by one: the odd cent of a split follows their order
        share = owners.WHOLE // len(OUR_OWNERS)
        session.add(OwnerShare(owner_id=owner.id, from_day=owners.SINCE_THE_START, share=share))
    profile = business.profile(session)
    for field, answer in OUR_TYPE.items():
        setattr(profile, field, answer)
    session.add(profile)


def _fill_show_jobs(engine: Engine) -> None:
    """Every shop starts with the usual jobs and picks who does them."""
    with Session(engine) as session:
        session.add_all(_first_show_jobs())
        session.commit()


def _first_show_jobs() -> list[ShowJob]:
    from .services.show_jobs import FIRST_JOBS, FIRST_NEEDS  # imported here: the services import this module

    return [ShowJob(job=job, due_after=due_after, needs=FIRST_NEEDS.get(job, "")) for job, due_after in FIRST_JOBS]


def _mark_first_job_needs(engine: Engine) -> None:
    """Jobs saved before they could name a part of the business: a usual one that still has its words gets its part."""
    from .services.show_jobs import FIRST_NEEDS  # imported here: the services import this module

    with engine.begin() as connection:
        for job, needs in FIRST_NEEDS.items():
            connection.execute(update(ShowJob).where(ShowJob.job == job).values(needs=needs))


def _fill_expense_kinds(engine: Engine) -> None:
    """Kinds are never deleted, so only a CARDLOT that never had the list has none."""
    with Session(engine) as session:
        if session.scalar(select(ExpenseKind.id).limit(1)) is None:
            session.add_all(_first_expense_kinds())
            session.commit()


def _first_expense_kinds() -> list[ExpenseKind]:
    from .services.expense_kinds import first_kinds  # imported here: the services import this module

    return first_kinds()


def _new_column_definition(column: Column, engine: Engine) -> str:
    """Rows that already exist need a value: nullable columns start empty, others need a text server_default."""
    column_type = column.type.compile(dialect=engine.dialect)
    if column.nullable:
        return f"{column.name} {column_type}"
    default = getattr(column.server_default, "arg", None)
    if not isinstance(default, str) or "'" in default:
        raise RuntimeError(f"New column {column.table.name}.{column.name} needs a text server_default or a migration.")
    return f"{column.name} {column_type} NOT NULL DEFAULT '{default}'"


def _allow_empty(engine: Engine, table: Table, column_name: str) -> None:
    """Let a column that used to be required be empty. SQLite can't change a column, so the table is built again in one
    transaction, the way SQLite describes it (https://www.sqlite.org/lang_altertable.html, section 7)."""
    columns = {column["name"]: column for column in inspect(engine).get_columns(table.name)}
    if columns[column_name]["nullable"]:
        return
    if engine.dialect.name != "sqlite":
        with engine.begin() as connection:
            connection.execute(text(f"ALTER TABLE {table.name} ALTER COLUMN {column_name} DROP NOT NULL"))
        return
    metadata = MetaData()
    for other in table.metadata.sorted_tables:
        other.to_metadata(metadata, name=f"{table.name}_new" if other is table else None)
    names = ", ".join(column.name for column in table.columns)
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        # Off, or dropping the old table would fail on the rows that point to it. It can't change in a transaction.
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        try:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            connection.execute(CreateTable(metadata.tables[f"{table.name}_new"]))
            connection.exec_driver_sql(f"INSERT INTO {table.name}_new ({names}) SELECT {names} FROM {table.name}")
            connection.exec_driver_sql(f"DROP TABLE {table.name}")
            connection.exec_driver_sql(f"ALTER TABLE {table.name}_new RENAME TO {table.name}")
            connection.exec_driver_sql("COMMIT")
        except Exception:
            connection.exec_driver_sql("ROLLBACK")
            raise
        finally:
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")


def start_transaction(session: Session) -> None:
    """Call before a savepoint (``session.begin_nested``) whose work must wait for ``session.commit()``. Python's
    sqlite3 only opens a transaction at the first write, so SQLite would take the savepoint for the whole
    transaction, and save its work for good as soon as it ended."""
    connection = session.connection()
    if connection.dialect.name == "sqlite" and not connection.connection.driver_connection.in_transaction:
        connection.exec_driver_sql("BEGIN IMMEDIATE")


def make_session_factory(engine: Engine, sign_in_keys: SignInKeys | None = None) -> sessionmaker[Session]:
    """``sign_in_keys`` open the saved sign-ins to eBay and the bank. Only the running app needs them."""
    info = {SESSION_INFO: sign_in_keys or SignInKeys(None)}
    return sessionmaker(bind=engine, expire_on_commit=False, info=info)


@contextmanager
def session_scope(factory: sessionmaker[Session]) -> Iterator[Session]:
    """Commit on success, roll back on any error: imports are all or nothing."""
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def one_of(column: InstrumentedAttribute[int], ids: Iterable[int]) -> ColumnElement[bool]:
    """``column.in_(ids)`` for any number of ids: they are written into the query itself, because SQLite takes no more
    than some thirty thousand separate values."""
    return column.in_(bindparam("ids", list(ids), expanding=True, literal_execute=True, unique=True))
