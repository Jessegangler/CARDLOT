// A finished card show (#273). First its stats: what it made, then everything that happened, still open to changes. The
// next page is the bookkeeping, with the final OK. The figures are added up each time, so they follow every correction.

import type { PaymentMethod } from "../inventory/purchase/purchaseLogic";
import { paymentName } from "../../lib/moneyAccounts";
import { uses } from "../../lib/features";
import { useState, type ReactNode } from "react";
import { cardLink } from "../inventory/cards/cardLink";
import type { ViewProps } from "../../app/types";
import { serverTime } from "../../lib/serverTime";
import { collectsSalesTax } from "../../lib/salesTax";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { signedCents } from "../inventory/dashboard/summaryLogic";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { BUY_PAYMENT_LABELS } from "../inventory/showMode/buyLogic";
import { openAgain } from "../inventory/showMode/showModeApi";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import { LogTheDrive } from "../operations/mileage/LogTheDrive";
import { BookkeepingPage } from "./BookkeepingPage";
import type { Update } from "./CardShowPage";
import { describeEntry, keptEntries, stillWaiting } from "./entries";
import { loadResults, type Paid, type ShowResults } from "./eventsApi";
import { PlayRecap } from "./PlayRecap";
import { TableFeeBox } from "./TableFeeBox";
import { RunningList } from "./RunningList";
import { showVersion } from "./runningListLogic";

const cards = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "card" : "cards"}`;

export function FinishedShow({ v, show, update }: ViewProps & { show: OpenShow; update: Update }) {
  // Added up again after every change, also one made on another device.
  const seesFigures = can("see_cost");
  const results = useLoad(async () => (seesFigures ? loadResults(show.id) : null), showVersion(show));
  const [onBooks, setOnBooks] = useState(false);
  const { busy, error, run } = useAction();
  const made = results.data;
  // Another device finished the show while entries on this one hadn't been saved.
  const unsaved = stillWaiting(keptEntries(show.id).waiting, show);
  if (onBooks) {
    const back = () => {
      results.reload();
      setOnBooks(false);
    };
    return <BookkeepingPage v={v} show={show} update={update} back={back} />;
  }
  return (
    <>
      {unsaved.length > 0 ? (
        <div role="alert" className="purchase-error">
          {unsaved.length === 1 ? "1 entry on this device isn't" : `${unsaved.length} entries on this device aren't`}{" "}
          saved. Open the show again to save {unsaved.length === 1 ? "it" : "them"}, before you start another show.
          {unsaved.map((entry) => {
            const { what, cents, paid } = describeEntry(entry, show.tax);
            return (
              <div key={entry.draft.id}>
                {what.join(", ")}: {formatCents(cents)}, {paid}
              </div>
            );
          })}
        </div>
      ) : null}
      {results.error || error ? (
        <div role="alert" className="purchase-error">
          {results.error || error}
        </div>
      ) : null}
      {seesFigures ? null : <section className="card">This show is finished.</section>}
      {made ? <Stats made={made} hasCashBox={show.has_cash_box} reload={results.reload} /> : null}
      {made?.waiting_entries !== undefined ? (
        <div className="events-wrap-up">
          <span>
            {made.waiting_entries > 0
              ? "Nothing of this event is in the books yet. Check the bookkeeping and say OK."
              : "This event is in the books."}
          </span>
          {made.waiting_entries > 0 ? null : <PlayRecap showId={show.id} viewer={v.me} />}
          <button className={made.waiting_entries > 0 ? "btn" : "btn2"} onClick={() => setOnBooks(true)}>
            {made.waiting_entries > 0 ? "Next: bookkeeping" : "See the bookkeeping"}
          </button>
        </div>
      ) : null}
      {uses("mileage") && can("see_mileage") ? <LogTheDrive show={show} /> : null}
      <RunningList v={v} show={show} update={update} hideCosts={false} />
      {made?.can_open_again ? (
        <div className="show-mode-row show-mode-between">
          <span className="lbl">Forgot a sale? This works until the next show starts.</span>
          <button
            className="btn2"
            hidden={!can("sell")}
            disabled={busy}
            onClick={() => void run(() => update(() => openAgain(show.id)))}
          >
            Open again
          </button>
        </div>
      ) : null}
    </>
  );
}

interface StatsProps {
  made: ShowResults;
  hasCashBox: boolean;
  reload: () => void;
}

function Stats({ made, hasCashBox, reload }: StatsProps) {
  const { sales, refunds, buys, trades, cash, best_sale, best_pickup, best_hour, money_to_arrive } = made;
  return (
    <section className="events-stats" aria-label="What the show made">
      <div className="events-profit">
        {signedCents(made.profit_cents)}
        <small>
          {made.profit_cents < 0 ? "loss" : "profit"} on what we sold{trades.count ? " and traded away" : ""}
          {collectsSalesTax() ? ", after tax" : ""}
          {refunds ? " and refunds" : ""}
          {made.table_fee ? ", before the table fee" : ""}
          {made.table_fee === undefined ? ", before any table fee" : ""}
          {made.cards_without_cost > 0 ? `, without ${cards(made.cards_without_cost)} whose cost we don't know` : ""}
        </small>
      </div>
      <div className="events-boxes">
        <Box title={`Sales (${sales.count})`} amount={formatCents(sales.total_cents)}>
          <PaidLines paid={sales.paid} />
          {sales.tax_cents || collectsSalesTax() ? (
            <Line label="Sales tax in it" value={formatCents(sales.tax_cents)} />
          ) : null}
          <Line label={cards(sales.cards)} value={`${sales.from_pile.toLocaleString("en-US")} from the pile`} />
          {refunds ? (
            <>
              <Line label={`Refunded since (${refunds.count})`} value={signedCents(-refunds.total_cents)} />
              <Line label="Left after refunds" value={formatCents(refunds.left_cents)} />
            </>
          ) : null}
        </Box>
        <Box title={`Buys (${buys.count})`} amount={formatCents(buys.total_cents)}>
          <PaidLines paid={buys.paid} />
          <Line label={cards(buys.cards)} value="bought" />
        </Box>
        {trades.count ? (
          <Box title={`Trades (${trades.count})`} amount={formatCents(trades.value_out_cents)}>
            <Line label="Cards" value={`${trades.cards_out} out, ${trades.cards_in} in`} />
            <Line label={`They paid us (${trades.they_paid})`} value={formatCents(trades.cash_in_cents)} />
            <Line label={`We paid them (${trades.we_paid})`} value={formatCents(trades.cash_out_cents)} />
            <Line label="Even swaps" value={String(trades.even)} />
            {trades.tax_cents || collectsSalesTax() ? (
              <Line label="Sales tax in it" value={formatCents(trades.tax_cents)} />
            ) : null}
          </Box>
        ) : null}
        {hasCashBox && cash ? (
          <Box title="Cash box" amount={cash.counted_cents === null ? "Not counted" : formatCents(cash.counted_cents)}>
            <Line label="At the start" value={formatCents(cash.start_cents)} />
            <Line label="Should have been" value={signedCents(cash.expected_cents)} />
            {cash.difference_cents === null ? null : (
              <Line label="Over or short" value={difference(cash.difference_cents)} />
            )}
          </Box>
        ) : null}
        {best_sale || best_pickup || best_hour ? (
          <Box title="Best of the day" amount="">
            {best_sale ? (
              <Line
                card={best_sale}
                label={`Sale: ${best_sale.description}`}
                value={formatCents(best_sale.price_cents)}
              />
            ) : null}
            {best_pickup ? (
              <Line
                card={best_pickup}
                label={`Pickup: ${best_pickup.description}`}
                value={formatCents(best_pickup.cost_cents)}
              />
            ) : null}
            {best_hour ? (
              <Line label={`Hour: from ${hourOf(best_hour.starts_at)}`} value={formatCents(best_hour.total_cents)} />
            ) : null}
          </Box>
        ) : null}
        {money_to_arrive?.length ? (
          <Box title="Still to arrive in the bank" amount="">
            <PaidLines paid={money_to_arrive} />
          </Box>
        ) : null}
        {can("see_books") ? <TableFeeBox made={made} changed={reload} /> : null}
      </div>
    </section>
  );
}

const difference = (cents: number) =>
  cents === 0 ? "The cash matches" : `${formatCents(Math.abs(cents))} ${cents > 0 ? "over" : "short"}`;

const hourOf = (iso: string) => serverTime(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function Box({ title, amount, children }: { title: string; amount: string; children: ReactNode }) {
  return (
    <div className="card" role="group" aria-label={title}>
      <div className="lbl">{title}</div>
      {amount ? <b className="events-amount">{amount}</b> : null}
      {children}
    </div>
  );
}

function PaidLines({ paid }: { paid: Paid<PaymentMethod>[] }) {
  return paid.map(({ payment_method, count, cents }) => (
    <Line
      key={payment_method}
      label={`${paymentName(payment_method, BUY_PAYMENT_LABELS)} (${count})`}
      value={formatCents(cents)}
    />
  ));
}

interface LineProps {
  label: string;
  value: string;
  /** The card the line is about, which it opens. */
  card?: { serial: string; description: string };
}

function Line({ label, value, card }: LineProps) {
  return (
    <div className="events-stat" {...(card?.serial ? cardLink({ id: card.serial, title: card.description }) : {})}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
