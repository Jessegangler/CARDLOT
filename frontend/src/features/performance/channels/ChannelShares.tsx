// Three bars that add up to 100%: each channel's part of the cards, of the sales and of the profit. A channel whose part
// grows from the top bar to the bottom one earns more than its share.

import type { BreakdownRow } from "../breakdownLogic";
import type { Sale } from "../performanceApi";
import { money } from "../salesLogic";
import { ChannelLegend } from "./ChannelLegend";
import { channelColor, feesMissing, salesOn, shares } from "./channelLogic";

const BARS: { label: string; value: (row: BreakdownRow) => number; text: (value: number) => string }[] = [
  { label: "Cards", value: (row) => row.cards, text: (cards) => `${cards} ${cards === 1 ? "card" : "cards"}` },
  { label: "Sales", value: (row) => row.salesCents, text: (cents) => money(cents) },
  { label: "Profit", value: (row) => row.profitCents, text: (cents) => money(cents) },
];

/** A narrower part has no room for its percentage; it is in the box that shows on hover. */
const ROOM_FOR_TEXT_PERCENT = 9;

interface Props {
  rows: BreakdownRow[];
  sales: Sale[];
  picked: string[];
  toggle: (channel: string) => void;
}

export function ChannelShares({ rows, sales, picked, toggle }: Props) {
  const sold = rows.filter((row) => row.cards > 0);
  const missing = sold.map((row) => row.label).filter((label) => feesMissing(salesOn(sales, label)));
  const losing = sold.filter((row) => row.profitCents < 0).map((row) => row.label);
  return (
    <section className="card">
      <div className="lbl">Who brings in what</div>
      <p className="perf-note">
        Each channel's part of the cards sold, the sales and the profit. Click a color to look closer.
      </p>
      {BARS.map((bar) => (
        <div key={bar.label} className="channel-bar-row">
          <b>{bar.label}</b>
          <div className="channel-bar">
            {shares(sold, bar.value).map((share) => (
              <button
                key={share.label}
                className={picked.length && !picked.includes(share.label) ? "channel-part dimmed" : "channel-part"}
                style={{ flexGrow: share.percent, background: channelColor(share.label) }}
                aria-pressed={picked.includes(share.label)}
                aria-label={`${bar.label}: ${share.label} ${Math.round(share.percent)}%`}
                data-tip={`${share.label}: ${bar.text(share.value)}, ${Math.round(share.percent)}%`}
                onClick={() => toggle(share.label)}
              >
                {share.percent >= ROOM_FOR_TEXT_PERCENT ? `${Math.round(share.percent)}%` : null}
              </button>
            ))}
          </div>
        </div>
      ))}
      <ChannelLegend channels={sold.map((row) => row.label)} />
      {missing.length ? (
        <p className="channel-warning">Fees are missing for {missing.join(" and ")}, so that profit may be too high.</p>
      ) : null}
      {losing.length ? (
        <p className="perf-note">Not in the profit bar, because it lost money: {losing.join(", ")}.</p>
      ) : null}
    </section>
  );
}
