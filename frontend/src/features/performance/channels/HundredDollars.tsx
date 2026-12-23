// Where every $100 of sales went on each channel: what the cards cost, the fees and shipping, and what was left.

import type { BreakdownRow } from "../breakdownLogic";
import type { Sale } from "../performanceApi";
import { ChannelName } from "./ChannelLegend";
import { feesMissing, hundredDollars, salesOn, type HundredDollars as Parts } from "./channelLogic";

const PARTS: { key: keyof Parts; label: string }[] = [
  { key: "cost", label: "Card cost" },
  { key: "fees", label: "Fees and shipping" },
  { key: "profit", label: "Profit" },
];

/** A narrower part has no room for its amount; it is in the box that shows on hover. */
const ROOM_FOR_TEXT_DOLLARS = 10;

export function HundredDollars({ rows, sales }: { rows: BreakdownRow[]; sales: Sale[] }) {
  const channels = rows.flatMap((row) => {
    const parts = hundredDollars(row);
    return parts ? [{ label: row.label, parts, missing: feesMissing(salesOn(sales, row.label)) }] : [];
  });
  return (
    <section className="card">
      <div className="lbl">Where every $100 of sales goes</div>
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
              <span
                key={part.key}
                className={`channel-part channel-${part.key}`}
                style={{ flexGrow: parts[part.key] }}
                data-tip={`${part.label}: $${parts[part.key]} of every $100`}
              >
                {parts[part.key] >= ROOM_FOR_TEXT_DOLLARS ? `$${parts[part.key]}` : null}
              </span>
            ))}
          </div>
          {missing ? <div className="channel-warning">{missing}, so the real profit may be lower.</div> : null}
        </div>
      ))}
    </section>
  );
}
