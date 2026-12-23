// What clicking rows in the Channels table opens: two or more channels are measured side by side, and each one lists its
// cards. Clicking a card opens Card details.

import { useState } from "react";
import { dayLabel } from "../dateRange";
import type { Sale } from "../performanceApi";
import { money, saleValue, total } from "../salesLogic";
import { ChannelName } from "./ChannelLegend";
import { channelColor, feesMissing, movedSince, salesOn, sideBySide } from "./channelLogic";

interface Props {
  channels: string[];
  sales: Sale[];
  earlier: Sale[];
  /** "the 90 days before", or null for all time. */
  beforeLabel: string | null;
  clear: () => void;
  openCard: (cardId: number) => void;
}

export function PickedChannels({ channels, sales, earlier, beforeLabel, clear, openCard }: Props) {
  return (
    <section className="card fadeIn" aria-label="Picked channels">
      <div className="perf-card-head">
        <div className="lbl">{channels.length > 1 ? "Side by side" : "A closer look"}</div>
        <button className="btn2" onClick={clear}>
          Show all channels
        </button>
      </div>
      {channels.length > 1 ? <SideBySide channels={channels} sales={sales} /> : null}
      <div className="channel-lists">
        {channels.map((channel) => (
          <ChannelCards
            key={channel}
            channel={channel}
            sales={salesOn(sales, channel)}
            earlier={salesOn(earlier, channel)}
            beforeLabel={beforeLabel}
            openCard={openCard}
          />
        ))}
      </div>
    </section>
  );
}

function SideBySide({ channels, sales }: { channels: string[]; sales: Sale[] }) {
  const missing = channels.flatMap((channel) => {
    const note = feesMissing(salesOn(sales, channel));
    return note ? [`${channel}: ${note.toLowerCase()}.`] : [];
  });
  return (
    <>
      {missing.length ? (
        <p className="channel-warning">
          {missing.join(" ")} The profit there is before those fees, so no channel is marked best for fees or profit.
        </p>
      ) : null}
      <div className="channel-measures">
        {sideBySide(sales, channels).map((measure) => (
          <div key={measure.label}>
            <div className="perf-tile-label">{measure.label}</div>
            {measure.channels.map(({ channel, text, length, best }) => (
              <div key={channel} className="channel-measure">
                <span>{channel}</span>
                <span className="channel-length">
                  <i style={{ width: `${length}%`, background: channelColor(channel) }} />
                </span>
                <b>{text}</b>
                <span className="channel-best">{best ? "★ best" : ""}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

const ORDERS = [
  { key: "profit", label: "Most profit" },
  { key: "loss", label: "Least profit" },
  { key: "newest", label: "Newest" },
] as const;
type Order = (typeof ORDERS)[number]["key"];

function inOrder(sales: Sale[], order: Order): Sale[] {
  if (order === "newest") return [...sales].sort((a, b) => b.sold_date.localeCompare(a.sold_date));
  const best = [...sales].sort((a, b) => saleValue(b, "profit") - saleValue(a, "profit"));
  return order === "profit" ? best : best.reverse();
}

interface ChannelCardsProps {
  channel: string;
  sales: Sale[];
  earlier: Sale[];
  beforeLabel: string | null;
  openCard: (cardId: number) => void;
}

function ChannelCards({ channel, sales, earlier, beforeLabel, openCard }: ChannelCardsProps) {
  const [order, setOrder] = useState<Order>("profit");
  const moved = movedSince(sales, earlier);
  return (
    <div className="channel-list" role="group" aria-label={channel}>
      <div className="perf-card-head">
        <ChannelName channel={channel} />
        <b>
          {sales.length} sold, {money(total(sales, "profit"))} profit
        </b>
      </div>
      {moved.length && beforeLabel ? (
        <div className="perf-note">
          Against {beforeLabel}:{" "}
          {moved.map(({ label, text, good }) => (
            <span key={label} className="channel-moved">
              {label} <span className={`perf-tile-change${good === null ? "" : good ? " good" : " bad"}`}>{text}</span>
            </span>
          ))}
        </div>
      ) : null}
      {sales.length === 0 ? (
        <div className="perf-empty">Nothing sold here in these dates.</div>
      ) : (
        <>
          <div className="perf-splits channel-orders">
            {ORDERS.map(({ key, label }) => (
              <button
                key={key}
                className={key === order ? "chip perf-split on" : "chip perf-split"}
                aria-pressed={key === order}
                onClick={() => setOrder(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="perf-drawer-rows">
            {inOrder(sales, order).map((sale) => (
              <button key={sale.card_id} className="channel-sale" onClick={() => openCard(sale.card_id)}>
                <span className="perf-sale-card">
                  <b>{sale.description}</b>
                  <span>
                    {dayLabel(sale.sold_date)}
                    {sale.days_to_sell === null ? "" : ` · sold in ${sale.days_to_sell} days`}
                  </span>
                </span>
                <span className="perf-sale-money">
                  <b>{money(sale.price_cents, true)}</b>
                  <span className={sale.profit_cents < 0 ? "perf-loss" : undefined}>
                    profit {money(sale.profit_cents, true)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
