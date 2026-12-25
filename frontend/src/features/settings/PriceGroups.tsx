// Settings › My business: the price groups that Performance and Inventory analytics use (#494). Only someone who may
// change the business settings sees it.

import { useState, type FormEvent } from "react";
import { groupsEndingAt } from "../../lib/priceGroups";
import { useAction } from "../bookkeeping/useLoad";
import { savePriceGroups } from "./businessApi";

// As many as backend/cardlot/services/business_choices.py takes.
const MOST_PRICES = 6;

interface PriceGroupsProps {
  /** Where each group ends now, in cents. */
  saved: number[];
  say: (text: string) => void;
  reload: () => void;
}

export function PriceGroups({ saved, say, reload }: PriceGroupsProps) {
  const saving = useAction();
  /** The prices in dollars as they are being typed, or null while they are as saved. */
  const [changed, setChanged] = useState<string[] | null>(null);
  const prices = changed ?? saved.map((cents) => String(cents / 100));
  const tops = prices.map((dollars) => Math.round(Number(dollars) * 100));
  const rising = tops.every((top, index) => top > (tops[index - 1] ?? 0));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      await savePriceGroups(tops);
      setChanged(null);
      say("Price groups saved.");
    }, reload);
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Price groups (Performance and Inventory analytics sort cards into them)</b>
      {prices.map((dollars, index) => (
        <div key={index} className="set-row">
          <label>
            Group {index + 1} ends at $
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={dollars}
              onChange={(e) => setChanged(prices.map((each, at) => (at === index ? e.target.value : each)))}
            />
          </label>
          {prices.length > 1 ? (
            <button
              type="button"
              className="btn2"
              aria-label={`Remove the end of group ${index + 1}`}
              onClick={() => setChanged(prices.filter((_, at) => at !== index))}
            >
              Remove
            </button>
          ) : null}
        </div>
      ))}
      <div className="set-about">
        {rising
          ? `The groups: ${groupsEndingAt(tops)
              .map((group) => group.label)
              .join(", ")}.`
          : "Each group has to end at a higher price than the one before."}
      </div>
      <div style={{ display: "flex", gap: "8px" }}>
        <button
          type="button"
          className="btn2"
          disabled={prices.length >= MOST_PRICES}
          onClick={() => setChanged([...prices, ""])}
        >
          Add a group
        </button>
        <button className="btn" disabled={!changed || !rising || saving.busy}>
          Save price groups
        </button>
      </div>
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </form>
  );
}
