// What clicking rows in the Channels table opens: two or more channels are measured side by side, and each one lists its
// cards. Clicking a measure sorts the cards by it. One channel alone is explained as a bar on Overview is (#327).

import type { Ref } from "react";
import { ExplainSales } from "../ExplainSales";
import type { Sale } from "../performanceApi";
import { money, total } from "../salesLogic";
import { ChannelName } from "./ChannelLegend";
import { SoldCards } from "./SoldCards";
import {
  CARD_ORDERS,
  channelColor,
  feesMissing,
  movedSince,
  salesOn,
  sideBySide,
  type CardOrder,
} from "./channelLogic";

interface Props {
  channels: string[];
  sales: Sale[];
  earlier: Sale[];
  /** "the 90 days before", or null for all time. */
  beforeLabel: string | null;
  clear: () => void;
  order: CardOrder;
  sortBy: (order: CardOrder) => void;
  ref: Ref<HTMLElement>;
}

export function PickedChannels({ channels, sales, earlier, beforeLabel, clear, order, sortBy, ref }: Props) {
  const [only, ...others] = channels;
  const onlySales = others.length ? [] : salesOn(sales, only);
  if (onlySales.length) {
    return (
      <section ref={ref} className="card fadeIn" aria-label="Picked channels">
        <ChannelName channel={only} />
        <ExplainSales
          key={only}
          sales={onlySales}
          before={beforeLabel ? { sales: salesOn(earlier, only), label: beforeLabel } : null}
          usual={sales}
          askFirst="days"
          list={(shown) => (
            <>
              <OrderChips order={order} sortBy={sortBy} />
              <SoldCards sales={shown} order={order} />
            </>
          )}
          closeLabel="Show all channels"
          onClose={clear}
        />
      </section>
    );
  }
  return (
    <section ref={ref} className="card fadeIn" aria-label="Picked channels">
      <div className="perf-card-head">
        <div className="lbl">{others.length ? "Side by side" : "A closer look"}</div>
        <button className="btn2" onClick={clear}>
          Show all channels
        </button>
      </div>
      {others.length ? (
        <>
          <SideBySide channels={channels} sales={sales} order={order} sortBy={sortBy} />
          <OrderChips order={order} sortBy={sortBy} />
        </>
      ) : null}
      <div className="channel-lists">
        {channels.map((channel) => (
          <ChannelCards
            key={channel}
            channel={channel}
            sales={salesOn(sales, channel)}
            earlier={salesOn(earlier, channel)}
            beforeLabel={beforeLabel}
            order={order}
          />
        ))}
      </div>
    </section>
  );
}

function OrderChips({ order, sortBy }: Pick<Props, "order" | "sortBy">) {
  return (
    <div className="perf-splits channel-orders" role="group" aria-label="Sort the cards by">
      {CARD_ORDERS.map(({ key, label }) => (
        <button
          key={key}
          className={key === order ? "chip perf-split on" : "chip perf-split"}
          aria-pressed={key === order}
          onClick={() => sortBy(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function SideBySide({ channels, sales, order, sortBy }: Pick<Props, "channels" | "sales" | "order" | "sortBy">) {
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
          <button
            key={measure.label}
            className={measure.order === order ? "on" : undefined}
            title={`Sort the cards below: ${CARD_ORDERS.find(({ key }) => key === measure.order)?.label.toLowerCase()}`}
            onClick={() => sortBy(measure.order)}
          >
            <span className="perf-tile-label">{measure.label}</span>
            {measure.channels.map(({ channel, text, length, best }) => (
              <span key={channel} className="channel-measure">
                <span>{channel}</span>
                <span className="channel-length">
                  <i style={{ width: `${length}%`, background: channelColor(channel) }} />
                </span>
                <b>{text}</b>
                <span className="channel-best">{best ? "★ best" : ""}</span>
              </span>
            ))}
          </button>
        ))}
      </div>
    </>
  );
}

interface ChannelCardsProps {
  channel: string;
  sales: Sale[];
  earlier: Sale[];
  beforeLabel: string | null;
  order: CardOrder;
}

function ChannelCards({ channel, sales, earlier, beforeLabel, order }: ChannelCardsProps) {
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
        <SoldCards sales={sales} order={order} />
      )}
    </div>
  );
}
