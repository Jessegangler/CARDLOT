// Performance › Channels: which channel earns the most, in a table whose rows can be picked and compared, and in graphs
// that follow the picked rows. Also a place to say where the sales from the inventory sheet happened, which the sheet
// does not record.

import { usesChannel } from "../../lib/features";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { BreakdownTable } from "./BreakdownTable";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { MissingNote } from "./MissingNote";
import { breakdownRow, byChannel, SELLING_CHANNELS } from "./breakdownLogic";
import { ChannelName, type ChannelPicks } from "./channels/ChannelLegend";
import { ChannelShares } from "./channels/ChannelShares";
import { ChannelTrend } from "./channels/ChannelTrend";
import { HundredDollars } from "./channels/HundredDollars";
import { PickedChannels } from "./channels/PickedChannels";
import { SpeedAndProfit } from "./channels/SpeedAndProfit";
import { channelInsight, togglePicked, type CardOrder } from "./channels/channelLogic";
import "./channels/channels.css";
import { BEGINNING, buckets, dayLabel } from "./dateRange";
import { incomplete, missingSales } from "./missingData";
import { Problem, type PageProps } from "./page";
import { saveSheetChannel, type Sale } from "./performanceApi";
import { CHANNEL_LABELS } from "./purchases/purchasesLogic";
import { money, salesBetween } from "./salesLogic";

export function ChannelsPage({ sales, check, range, before, openBooks, reload }: PageProps) {
  const [clicked, setClicked] = useState<string[]>([]);
  const [order, setOrder] = useState<CardOrder>("profit");
  const cardLists = useRef<HTMLElement>(null);
  useCardSaved(reload);
  const current = salesBetween(sales, range);
  const missing = missingSales(current, check);
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (current.length === 0) return <div className="card">No sales in these dates.</div>;
  const trades = breakdownRow(
    "Trades",
    current.filter((sale) => sale.channel === "trade"),
  );
  const unknown = current.filter((sale) => sale.channel === "unknown");
  const rows = byChannel(current);
  // Other dates can have other rows, so a row that is no longer in the table is not picked either.
  const picked = rows.map((row) => row.label).filter((label) => clicked.includes(label));
  const toggle = (channel: string) => setClicked(togglePicked(picked, channel));
  const shown = picked.length ? rows.filter((row) => picked.includes(row.label)) : rows;
  const picks: ChannelPicks = { all: rows.map((row) => row.label), picked, toggle };
  // From a graph further down: the lists open above it, so go there.
  const listCards = (channel: string, by: CardOrder) => {
    flushSync(() => {
      setClicked([channel]);
      setOrder(by);
    });
    cardLists.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const headline = channelInsight(rows, current);
  // "All time" starts at the first sale, not at the beginning of the calendar.
  const firstDay = range.from === BEGINNING ? current[0].sold_date : range.from;
  const { unit, bars } = buckets({ from: firstDay, to: range.to });
  return (
    <>
      {incomplete(current, check).map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
      {headline ? (
        <div className="perf-insight">
          <b>Insight</b>
          <span>{headline}</span>
        </div>
      ) : null}
      <section className="card">
        <div className="perf-card-head">
          <div className="lbl">Which channel earns</div>
          <div className="perf-note">Click a row to look closer. Click two or three to compare them.</div>
        </div>
        <BreakdownTable
          first="Channel"
          rows={rows}
          picking={{ picked, toggle, name: (channel) => <ChannelName channel={channel} /> }}
        />
        {trades.cards ? (
          <p className="perf-note">
            Not in this table: {trades.cards} traded {trades.cards === 1 ? "card" : "cards"}, worth{" "}
            {money(trades.salesCents)} ({money(trades.profitCents)} profit). The other pages count them.
          </p>
        ) : null}
      </section>
      {picked.length ? (
        <PickedChannels
          channels={picked}
          sales={current}
          earlier={before ? salesBetween(sales, before) : []}
          beforeLabel={before?.label ?? null}
          clear={() => setClicked([])}
          order={order}
          sortBy={setOrder}
          ref={cardLists}
        />
      ) : null}
      <div className="perf-columns even">
        <ChannelShares rows={rows} sales={current} picks={picks} />
        <HundredDollars rows={shown} sales={current} listCards={listCards} />
      </div>
      <div className="perf-columns even">
        <ChannelTrend sales={current} picks={picks} unit={unit} bars={bars} />
        <SpeedAndProfit sales={current.filter((sale) => sale.channel !== "trade")} picks={picks} />
      </div>
      {unknown.length ? <WhereSold sales={unknown} saved={reload} /> : null}
    </>
  );
}

/** Every sale starts ticked: after an import most of them sold in one place, so only the others need a click. */
function WhereSold({ sales, saved }: { sales: Sale[]; saved: () => void }) {
  const [unticked, setUnticked] = useState<number[]>([]);
  const [channel, setChannel] = useState(SELLING_CHANNELS.find(usesChannel) ?? SELLING_CHANNELS[0]);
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
          {SELLING_CHANNELS.filter(usesChannel).map((choice) => (
            <option key={choice} value={choice}>
              {CHANNEL_LABELS[choice]}
            </option>
          ))}
        </select>
        <button
          className="btn"
          hidden={!can("bulk_change")}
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
              <b {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}>{sale.description}</b>
              <span>{dayLabel(sale.sold_date)}</span>
            </span>
            <b>{money(sale.price_cents, true)}</b>
          </label>
        ))}
      </div>
    </section>
  );
}
