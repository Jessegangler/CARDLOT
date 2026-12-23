// Where every $100 of sales went on each channel: what the cards cost, the fees and shipping, and what was left.
// Clicking a part lists the channel's cards with the biggest of that part first.

import type { BreakdownRow } from "../breakdownLogic";
import type { Sale } from "../performanceApi";
import { ChannelName } from "./ChannelLegend";
import { feesMissing, hundredDollars, salesOn, type CardOrder, type HundredDollars as Parts } from "./channelLogic";

const PARTS: { key: keyof Parts; label: string; order: CardOrder }[] = [
  { key: "cost", label: "Card cost", order: "cost" },
  { key: "fees", label: "Fees and shipping", order: "fees" },
  { key: "profit", label: "Profit", order: "profit" },
];

/** A narrower part has no room for its amount; it is in the box that shows on hover. */
const ROOM_FOR_TEXT_DOLLARS = 10;

interface Props {
  rows: BreakdownRow[];
  sales: Sale[];
  listCards: (channel: string, order: CardOrder) => void;
}

export function HundredDollars({ rows, sales, listCards }: Props) {
  const channels = rows.flatMap((row) => {
    const parts = hundredDollars(row);
    return parts ? [{ label: row.label, parts, missing: feesMissing(salesOn(sales, row.label)) }] : [];
  });
  return (
    <section className="card">
      <div className="lbl">Where every $100 of sales goes</div>
      <p className="perf-note">Click a part to list the cards behind it, biggest first.</p>
      <div className="channel-legend">
        {PARTS.map(({ key, label }) => (
          <span key={key} className="channel-name">
            <i className={`channel-${key}`} />
            {label}
          </span>
        ))}
      </div>
      {channels.length === 0 ? <div className="perf-empty">No sales to split in these dates.</div> : null}
      {channels.map(({ label, parts, missing }) => (
        <div key={label} className="channel-hundred">
          <div className="perf-card-head">
            <ChannelName channel={label} />
            <span className={parts.profit < 0 ? "perf-loss" : undefined}>
              {parts.profit < 0 ? "lost" : "kept"} <b>${Math.abs(parts.profit)}</b> of every $100
            </span>
          </div>
          <div className="channel-bar">
            {PARTS.filter(({ key }) => parts[key] > 0).map((part) => (
              <button
                key={part.key}
                className={`channel-part channel-${part.key}`}
                style={{ flexGrow: parts[part.key] }}
                data-tip={`${part.label}: $${parts[part.key]} of every $100`}
                aria-label={`${label}: ${part.label} $${parts[part.key]} of every $100`}
                onClick={() => listCards(label, part.order)}
              >
                {parts[part.key] >= ROOM_FOR_TEXT_DOLLARS ? `$${parts[part.key]}` : null}
              </button>
            ))}
          </div>
          {missing ? <div className="channel-warning">{missing}, so the real profit may be lower.</div> : null}
        </div>
      ))}
    </section>
  );
}
