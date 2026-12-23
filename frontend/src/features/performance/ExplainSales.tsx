// Explains any group of sales (#327), the same way everywhere: one line, against the period before, what is worth
// knowing, the cards, a way to narrow it down, and the next questions. Escape or "Back" closes one step at a time.

import { useState } from "react";
import { useEscape } from "../../lib/useEscape";
import { goTo } from "../../lib/goTo";
import { BreakdownTable } from "./BreakdownTable";
import { byGroup, byPrice } from "./breakdownLogic";
import { sentence, sortedSales, worthKnowing, type SortKey } from "./explainLogic";
import type { Sale } from "./performanceApi";
import { change, groupOf, money, total, type Split } from "./salesLogic";
import "./explain.css";

type Question = Split | "price";

const QUESTIONS: { key: Question; ask: string; first: string }[] = [
  { key: "channel", ask: "Where did these sell?", first: "Where" },
  { key: "lot", ask: "Which lot were they from?", first: "Lot" },
  { key: "sport", ask: "Which sport?", first: "Sport" },
  { key: "price", ask: "At what price?", first: "Sold for" },
];
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "price_cents", label: "Sold for" },
  { key: "cost_cents", label: "Cost" },
  { key: "fees", label: "Fees" },
  { key: "profit_cents", label: "Left over" },
  { key: "days_to_sell", label: "Days to sell" },
];

interface ExplainSalesProps {
  sales: Sale[];
  /** The sales of the period before, and what to call it: "the week before". Left out where there is none. */
  before?: { sales: Sale[]; label: string } | null;
  /** Every sale on the page, to say what is faster or slower than usual. */
  usual: Sale[];
  picked: number[];
  setPicked: (ids: number[]) => void;
  setHovered: (id: number | null) => void;
  onClose: () => void;
}

type Narrowed = Partial<Record<Question, string>>;

const rowsBy = (sales: Sale[], question: Question) =>
  question === "price" ? byPrice(sales) : byGroup(sales, question);

function inGroup(sale: Sale, question: Question, group: string): boolean {
  return question === "price" ? byPrice([sale])[0]?.label === group : groupOf(sale, question) === group;
}

export function ExplainSales(props: ExplainSalesProps) {
  const { sales, before = null, usual, picked, setPicked, setHovered, onClose } = props;
  const [asked, setAsked] = useState<Question | null>(null);
  const [narrowed, setNarrowed] = useState<Narrowed>({});
  const [choosing, setChoosing] = useState(false);
  const [sort, setSort] = useState<SortKey>("price_cents");
  const picks = Object.entries(narrowed) as [Question, string][];
  const only = (all: Sale[]) =>
    all.filter((sale) => picks.every(([question, group]) => inGroup(sale, question, group)));
  const shown = only(sales);
  const earlier = before ? only(before.sales) : [];

  const back = () => {
    if (asked) setAsked(null);
    else if (picks.length) setNarrowed({});
    else onClose();
  };
  useEscape(true, back);
  const narrow = (question: Question, group: string) => {
    setNarrowed({ ...narrowed, [question]: group });
    setAsked(null);
    setPicked([]);
  };
  const next = QUESTIONS.filter(({ key }) => !narrowed[key] && rowsBy(shown, key).length > 1).slice(0, 3);
  const question = QUESTIONS.find(({ key }) => key === asked);

  return (
    <div className="explain">
      <div className="explain-head">
        <button className="btn2" onClick={back}>
          ← {asked || picks.length ? "Back" : "Close"}
        </button>
        {picks.map(([key, group]) => (
          <b key={key}>{group}</b>
        ))}
      </div>
      <p className="explain-line">{sentence(shown)}</p>
      {earlier.length ? (
        <p className="perf-note">
          {change("profit", total(shown, "profit"), total(earlier, "profit")).text} profit against {before?.label}:{" "}
          {sentence(earlier)}
        </p>
      ) : null}
      {worthKnowing(shown, usual).map((line) => (
        <p key={line} className="explain-know">
          {line}
        </p>
      ))}
      {question ? (
        <>
          <b>{question.ask}</b> <span className="perf-note">Click one to see only those.</span>
          <BreakdownTable
            first={question.first}
            rows={rowsBy(shown, question.key)}
            pick={(group) => narrow(question.key, group)}
          />
        </>
      ) : (
        <CardsTable
          sales={sortedSales(shown, sort)}
          sort={sort}
          setSort={setSort}
          picked={picked}
          setPicked={setPicked}
          setHovered={setHovered}
        />
      )}
      <div className="explain-next">
        {asked
          ? null
          : next.map(({ key, ask }) => (
              <button key={key} className="btn2" onClick={() => setAsked(key)}>
                {ask}
              </button>
            ))}
        <button className="btn2" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
          Narrow it down
        </button>
        {picks.length ? (
          <button className="btn2" onClick={() => setNarrowed({})}>
            Show all of them
          </button>
        ) : null}
      </div>
      {choosing ? (
        <div className="explain-next">
          {QUESTIONS.map(({ key, first }) => (
            <label key={key}>
              <span className="lbl">{first}</span>
              <select
                className="in"
                value={narrowed[key] ?? ""}
                onChange={(e) => {
                  const { [key]: _, ...others } = narrowed;
                  setNarrowed(e.target.value ? { ...others, [key]: e.target.value } : others);
                  setPicked([]);
                }}
              >
                <option value="">All</option>
                {rowsBy(sales, key).map((row) => (
                  <option key={row.label}>{row.label}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface CardsTableProps {
  sales: Sale[];
  sort: SortKey;
  setSort: (key: SortKey) => void;
  picked: number[];
  setPicked: (ids: number[]) => void;
  setHovered: (id: number | null) => void;
}

/** Ticking compares a group of sales in the bar; a card's name opens the card. */
function CardsTable({ sales, sort, setSort, picked, setPicked, setHovered }: CardsTableProps) {
  const tick = (id: number, on: boolean) => setPicked(on ? [...picked, id] : picked.filter((each) => each !== id));
  return (
    <div className="perf-table explain-cards">
      <table>
        <thead>
          <tr>
            <th>Card</th>
            {COLUMNS.map(({ key, label }) => (
              <th key={key} aria-sort={sort === key ? "descending" : undefined}>
                <button className="perf-expand" onClick={() => setSort(key)}>
                  {label}
                  {sort === key ? " ▼" : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sales.map((sale) => (
            <tr key={sale.card_id} onMouseEnter={() => setHovered(sale.card_id)} onMouseLeave={() => setHovered(null)}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Pick ${sale.description}`}
                  checked={picked.includes(sale.card_id)}
                  onChange={(e) => tick(sale.card_id, e.target.checked)}
                />{" "}
                <button className="perf-expand" onClick={() => goTo({ screen: "performance", card: sale.serial })}>
                  {sale.description}
                </button>
              </td>
              <td>{money(sale.price_cents, true)}</td>
              <td>{sale.cost_known === false ? "Not known" : money(sale.cost_cents, true)}</td>
              <td>{sale.fees_known ? money(sale.price_cents - sale.net_cents, true) : "Not known"}</td>
              <td className={sale.profit_cents < 0 ? "perf-loss" : ""}>
                {sale.cost_known === false ? "Not known" : money(sale.profit_cents, true)}
              </td>
              <td>{sale.days_to_sell ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
