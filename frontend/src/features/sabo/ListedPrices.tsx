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

export function ListedPrices() {
  const prices = useLoad(loadListedPrices);
  if (!prices.data) return <div className="sbWhat">{prices.error || "Loading…"}</div>;
  const { too_low: low, too_high: high, nothing_to_compare: unknown, nothing_to_compare_count: unknowns } = prices.data;
  if (!low.length && !high.length && !unknowns) return <div className="sbWhat">No card is listed now.</div>;
  return (
    <ul className="sbList">
      <Group words={`${cards(low.length, "looks", "look")} priced too low`} rows={low} watch="listed_too_low" />
      <Group words={`${cards(high.length, "looks", "look")} priced too high`} rows={high} watch="listed_too_high" />
      <Group
        words={`${cards(unknowns, "has", "have")} no sale of ours to compare with`}
        rows={unknown}
        inAll={unknowns}
      />
    </ul>
  );
}

const cards = (count: number, one: string, more: string) =>
  count === 1 ? `1 listed card ${one}` : `${count} listed cards ${more}`;

interface GroupProps {
  words: string;
  rows: ListedPrice[];
  watch?: string;
  /** When the server sent only the first rows: how many there are. */
  inAll?: number;
}

function Group({ words, rows, watch, inAll = rows.length }: GroupProps) {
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
      {open ? <PriceTable rows={rows} /> : null}
      {open && inAll > rows.length ? (
        <div className="sbWhat">
          The {rows.length} most expensive of {inAll}.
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
