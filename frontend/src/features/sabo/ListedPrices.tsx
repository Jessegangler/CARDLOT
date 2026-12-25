/**
 * Listed cards whose price needs a look (#265): too low or too high against what we sold the same card for away from
 * eBay, and the ones with no sale of ours to compare with. Sabo never changes a price.
 */

import { useState } from "react";
import { goTo } from "../../lib/goTo";
import { useLoad } from "../bookkeeping/useLoad";
import { SeeOnEbay } from "../inventory/cards/SeeOnEbay";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { loadListedPrices, type ListedPrice } from "./listedPricesApi";

const SHOWN = 25;

export function ListedPrices() {
  const prices = useLoad(loadListedPrices);
  if (!prices.data) return <div className="sbWhat">{prices.error || "Loading…"}</div>;
  const { too_low: low, too_high: high, nothing_to_compare: unknown } = prices.data;
  if (!low.length && !high.length && !unknown.length) return <div className="sbWhat">No card is listed now.</div>;
  return (
    <ul className="sbList">
      <Group words={`${cards(low, "looks", "look")} priced too low`} rows={low} watch="listed_too_low" />
      <Group words={`${cards(high, "looks", "look")} priced too high`} rows={high} watch="listed_too_high" />
      <Group words={`${cards(unknown, "has", "have")} no sale of ours to compare with`} rows={unknown} />
    </ul>
  );
}

const cards = (rows: ListedPrice[], one: string, more: string) =>
  rows.length === 1 ? `1 listed card ${one}` : `${rows.length} listed cards ${more}`;

function Group({ words, rows, watch }: { words: string; rows: ListedPrice[]; watch?: string }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  return (
    <li>
      <button className="btn2" aria-expanded={open} aria-label={`${words}: the cards`} onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Show"} the cards
      </button>{" "}
      {watch ? (
        <button className="btn2" onClick={() => goTo({ screen: "inventory", tab: "db", watch })}>
          Open in Inventory
        </button>
      ) : null}{" "}
      {words}
      {open ? <PriceTable rows={watch ? rows : rows.slice(0, SHOWN)} /> : null}
      {open && !watch && rows.length > SHOWN ? (
        <div className="sbWhat">
          The {SHOWN} most expensive of {rows.length}.
        </div>
      ) : null}
    </li>
  );
}

function PriceTable({ rows }: { rows: ListedPrice[] }) {
  return (
    <div className="wide-table">
      <table className="sbTable">
        <thead>
          <tr>
            <th>Card</th>
            <th>We ask</th>
            <th>We sold one for</th>
            <th>Look for yourself</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <strong>{row.serial}</strong> {row.description}
              </td>
              <td>{row.price_cents === null ? "No price" : formatCents(row.price_cents)}</td>
              <td>
                {row.worth_cents === null
                  ? "—"
                  : `${formatCents(row.worth_cents)} ${row.sold_where} on ${dayWords(row.sold_on)}`}
              </td>
              <td>
                <SeeOnEbay forSale={row.listed_search_url} sold={row.sold_search_url} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const dayWords = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
