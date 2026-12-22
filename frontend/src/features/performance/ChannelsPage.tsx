// Performance › Channels: which channel earns the most per card, and a place to say where the sales from the inventory
// sheet happened, which the sheet does not record.

import { useState } from "react";
import { useAction } from "../bookkeeping/useLoad";
import { BreakdownTable } from "./BreakdownTable";
import { MissingNote } from "./MissingNote";
import { breakdownRow, byChannel, SELLING_CHANNELS } from "./breakdownLogic";
import { dayLabel } from "./dateRange";
import { incomplete, missingSales } from "./missingData";
import { Problem, type PageProps } from "./page";
import { saveSheetChannel, type Sale } from "./performanceApi";
import { CHANNEL_LABELS } from "./purchases/purchasesLogic";
import { money, salesBetween } from "./salesLogic";

export function ChannelsPage({ sales, check, range, openBooks, reload }: PageProps) {
  const current = salesBetween(sales, range);
  const missing = missingSales(current, check);
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (current.length === 0) return <div className="card">No sales in these dates.</div>;
  const trades = breakdownRow(
    "Trades",
    current.filter((sale) => sale.channel === "trade"),
  );
  const unknown = current.filter((sale) => sale.channel === "unknown");
  return (
    <>
      {incomplete(current, check).map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
      <section className="card">
        <div className="lbl">Which channel earns</div>
        <BreakdownTable first="Channel" rows={byChannel(current)} />
        {trades.cards ? (
          <p className="perf-note">
            Not in this table: {trades.cards} traded {trades.cards === 1 ? "card" : "cards"}, worth{" "}
            {money(trades.salesCents)} ({money(trades.profitCents)} profit). The other pages count them.
          </p>
        ) : null}
      </section>
      {unknown.length ? <WhereSold sales={unknown} saved={reload} /> : null}
    </>
  );
}

/** Every sale starts ticked: after an import most of them sold in one place, so only the others need a click. */
function WhereSold({ sales, saved }: { sales: Sale[]; saved: () => void }) {
  const [unticked, setUnticked] = useState<number[]>([]);
  const [channel, setChannel] = useState(SELLING_CHANNELS[0]);
  const save = useAction();
  const chosen = sales.filter((sale) => !unticked.includes(sale.card_id));
  const allPicked = chosen.length === sales.length;
  return (
    <section className="card">
      <div className="lbl">Say where these sold</div>
      <p className="perf-note">
        {sales.length} {sales.length === 1 ? "sale" : "sales"} came from the inventory sheet, which has no channel.
        Untick any that sold somewhere else, choose the channel, and the ticked ones move into the table above.
      </p>
      <Problem error={save.error} />
      <div className="perf-channel-bar">
        <label>
          <input
            type="checkbox"
            checked={allPicked}
            onChange={() => setUnticked(allPicked ? sales.map((sale) => sale.card_id) : [])}
          />{" "}
          Tick all
        </label>
        <select className="in" aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
          {SELLING_CHANNELS.map((choice) => (
            <option key={choice} value={choice}>
              {CHANNEL_LABELS[choice]}
            </option>
          ))}
        </select>
        <button
          className="btn"
          disabled={chosen.length === 0 || save.busy}
          onClick={() =>
            save.run(
              () =>
                saveSheetChannel(
                  chosen.map((sale) => sale.card_id),
                  channel,
                ),
              () => {
                setUnticked([]);
                saved();
              },
            )
          }
        >
          {chosen.length ? `Set ${chosen.length} to ${CHANNEL_LABELS[channel]}` : "Tick some cards"}
        </button>
      </div>
      <div className="perf-drawer-rows">
        {sales.map((sale) => (
          <label key={sale.card_id} className={unticked.includes(sale.card_id) ? "perf-sale" : "perf-sale picked"}>
            <input
              type="checkbox"
              aria-label={`Pick ${sale.description}`}
              checked={!unticked.includes(sale.card_id)}
              onChange={(e) =>
                setUnticked(
                  e.target.checked ? unticked.filter((id) => id !== sale.card_id) : [...unticked, sale.card_id],
                )
              }
            />
            <span className="perf-sale-card">
              <b>{sale.description}</b>
              <span>{dayLabel(sale.sold_date)}</span>
            </span>
            <b>{money(sale.price_cents, true)}</b>
          </label>
        ))}
      </div>
    </section>
  );
}
