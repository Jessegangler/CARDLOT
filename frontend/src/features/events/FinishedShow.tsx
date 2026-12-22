// The stats page of a finished card show (#273, Part 5): what it made, then everything that happened, still open to
// changes. The figures come from the books each time, so they follow every correction.

import type { ReactNode } from "react";
import type { ViewProps } from "../../app/types";
import { serverTime } from "../../lib/serverTime";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { signedCents } from "../inventory/dashboard/summaryLogic";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { BUY_PAYMENT_LABELS } from "../inventory/showMode/buyLogic";
import { keptSales } from "../inventory/showMode/saleLogic";
import { openAgain, postAll } from "../inventory/showMode/showModeApi";
import { hasSaved, type OpenShow } from "../inventory/showMode/showModeLogic";
import type { Update } from "./CardShowPage";
import { loadResults, type Paid, type ShowResults } from "./eventsApi";
import { RunningList } from "./RunningList";

const cards = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "card" : "cards"}`;

export function FinishedShow({ v, show, update }: ViewProps & { show: OpenShow; update: Update }) {
  // Added up again after every change, also one made on another device.
  const results = useLoad(
    () => loadResults(show.id),
    [
      show.expected_cash_cents,
      ...show.sales.map((one) => one.client_id),
      ...show.buys.map((one) => one.client_id),
    ].join(),
  );
  const { busy, error, run } = useAction();
  const made = results.data;
  // Another device finished the show while sales on this one hadn't been saved.
  const unsaved = keptSales(show.id).waiting.filter((sale) => !hasSaved(show, sale.draft.id)).length;
  return (
    <>
      {unsaved > 0 ? (
        <div role="alert" className="purchase-error">
          {unsaved === 1 ? "1 sale on this device isn't" : `${unsaved} sales on this device aren't`} saved. Open the
          show again to save {unsaved === 1 ? "it" : "them"}, before you start another show.
        </div>
      ) : null}
      {results.error || error ? (
        <div role="alert" className="purchase-error">
          {results.error || error}
        </div>
      ) : null}
      {made ? <Stats made={made} /> : null}
      {made && made.waiting_entries > 0 ? (
        <div className="show-mode-row show-mode-between show-waiting">
          <span>
            {made.waiting_entries === 1 ? "1 entry waits" : `${made.waiting_entries} entries wait`} for{" "}
            {v.role === "approver" ? "you" : "Jesse"} to post.
          </span>
          {v.role === "approver" ? (
            <button className="btn" disabled={busy} onClick={() => void run(() => postAll(show.id), results.reload)}>
              Post {made.waiting_entries === 1 ? "it" : "all"}
            </button>
          ) : null}
        </div>
      ) : null}
      <RunningList v={v} show={show} update={update} hideCosts={false} />
      {made?.can_open_again ? (
        <div className="show-mode-row show-mode-between">
          <span className="lbl">Forgot a sale? This works until the next show starts.</span>
          <button className="btn2" disabled={busy} onClick={() => void run(() => update(() => openAgain(show.id)))}>
            Open again
          </button>
        </div>
      ) : null}
    </>
  );
}

function Stats({ made }: { made: ShowResults }) {
  const { sales, buys, trades, cash, best_sale, best_pickup, best_hour, money_to_arrive } = made;
  return (
    <section className="events-stats" aria-label="What the show made">
      <div className="events-profit">
        {signedCents(made.profit_cents)}
        <small>
          {made.profit_cents < 0 ? "loss" : "profit"} on what we sold{trades.count ? " and traded away" : ""}, after tax
          {made.cards_without_cost > 0 ? `, without ${cards(made.cards_without_cost)} whose cost we don't know` : ""}
        </small>
      </div>
      <div className="events-boxes">
        <Box title={`Sales (${sales.count})`} amount={formatCents(sales.total_cents)}>
          <PaidLines paid={sales.paid} />
          <Line label="Sales tax in it" value={formatCents(sales.tax_cents)} />
          <Line label={cards(sales.cards)} value={`${sales.from_pile.toLocaleString("en-US")} from the pile`} />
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
            <Line label="Sales tax in it" value={formatCents(trades.tax_cents)} />
          </Box>
        ) : null}
        <Box title="Cash box" amount={cash.counted_cents === null ? "Not counted" : formatCents(cash.counted_cents)}>
          <Line label="At the start" value={formatCents(cash.start_cents)} />
          <Line label="Should have been" value={signedCents(cash.expected_cents)} />
          {cash.difference_cents === null ? null : (
            <Line label="Over or short" value={difference(cash.difference_cents)} />
          )}
        </Box>
        {best_sale || best_pickup || best_hour ? (
          <Box title="Best of the day" amount="">
            {best_sale ? (
              <Line label={`Sale: ${best_sale.description}`} value={formatCents(best_sale.price_cents)} />
            ) : null}
            {best_pickup ? (
              <Line label={`Pickup: ${best_pickup.description}`} value={formatCents(best_pickup.cost_cents)} />
            ) : null}
            {best_hour ? (
              <Line label={`Hour: from ${hourOf(best_hour.starts_at)}`} value={formatCents(best_hour.total_cents)} />
            ) : null}
          </Box>
        ) : null}
        {money_to_arrive.length ? (
          <Box title="Still to arrive in the bank" amount="">
            <PaidLines paid={money_to_arrive} />
          </Box>
        ) : null}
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

function PaidLines({ paid }: { paid: Paid<keyof typeof BUY_PAYMENT_LABELS>[] }) {
  return paid.map(({ payment_method, count, cents }) => (
    <Line key={payment_method} label={`${BUY_PAYMENT_LABELS[payment_method]} (${count})`} value={formatCents(cents)} />
  ));
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="events-stat">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
