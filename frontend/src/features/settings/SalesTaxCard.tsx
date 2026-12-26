// Settings › My business: where the business collects sales tax (#431). It types its own rates and answers. CARDLOT
// keeps no table of rates and gives no tax advice.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import {
  loadSalesTax,
  saveSalesTax,
  type FilingPeriod,
  type SalesTaxSettings,
  type StateTax,
  type TaxRate,
} from "./salesTaxApi";
import { STATES } from "./states";

/** The government's own page that leads to each state's tax office. */
const STATE_PAGES = "https://www.usa.gov/state-taxes";

const FILES: Record<FilingPeriod, string> = { month: "Every month", quarter: "Every quarter", year: "Every year" };

const QUESTIONS: { field: "shipping_taxed" | "shows_include_tax" | "trade_in_off"; ask: string }[] = [
  { field: "shipping_taxed", ask: "Is the shipping a buyer pays taxed too?" },
  { field: "shows_include_tax", ask: "At a card show, is the tax already inside the price you say?" },
  { field: "trade_in_off", ask: "In a trade, is only the cash they add taxed, and not the cards you swap?" },
];

const newRate = (): TaxRate => ({ percent: "", from_date: "", place: "" });

interface SalesTaxCardProps {
  isApprover: boolean;
  say: (text: string) => void;
}

export function SalesTaxCard({ isApprover, say }: SalesTaxCardProps) {
  const saved = useLoad(loadSalesTax);
  if (!saved.data) return saved.error ? <section className="card set-card">{saved.error}</section> : null;
  return <SalesTaxForm saved={saved.data} isApprover={isApprover} say={say} />;
}

function SalesTaxForm(props: SalesTaxCardProps & { saved: SalesTaxSettings }) {
  const { saved, isApprover, say } = props;
  const [kept, setKept] = useState(saved.states);
  /** The list as it is being changed, or null while it is as saved. */
  const [changed, setChanged] = useState<StateTax[] | null>(null);
  const saving = useAction();
  const states = changed ?? kept;
  const free = STATES.filter((state) => !states.some((each) => each.state === state));

  const change = (index: number, part: Partial<StateTax>) =>
    setChanged(states.map((each, at) => (at === index ? { ...each, ...part } : each)));
  const add = (state: string) =>
    setChanged([
      ...states,
      {
        state,
        files: "quarter",
        rates: [newRate()],
        shipping_taxed: null,
        shows_include_tax: null,
        trade_in_off: null,
      },
    ]);
  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      setKept((await saveSalesTax(states)).states);
      setChanged(null);
      say("Sales tax saved. What is in the books already stays as it is.");
    });
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Sales tax you collect</b>
      <div className="set-about">
        Add each state where you collect it, and type the rate that state gives you. CARDLOT doesn&apos;t look rates up.{" "}
        <a href={STATE_PAGES} target="_blank" rel="noreferrer">
          Find your state&apos;s own tax page
        </a>
      </div>
      {states.length ? null : <div>You collect none, so CARDLOT leaves sales tax out everywhere.</div>}
      {states.map((tax, index) => (
        <OneState
          key={tax.state}
          tax={tax}
          disabled={!isApprover}
          change={(part) => change(index, part)}
          remove={() => setChanged(states.filter((_, at) => at !== index))}
        />
      ))}
      {isApprover ? (
        <div className="set-row">
          <select
            className="in set-select"
            aria-label="Add a state"
            value=""
            onChange={(event) => add(event.target.value)}
          >
            <option value="">Add a state</option>
            {free.map((state) => (
              <option key={state}>{state}</option>
            ))}
          </select>
          <button className="btn" disabled={!changed || saving.busy}>
            Save sales tax
          </button>
        </div>
      ) : null}
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </form>
  );
}

function OneState(props: {
  tax: StateTax;
  disabled: boolean;
  change: (part: Partial<StateTax>) => void;
  remove: () => void;
}) {
  const { tax, disabled, change, remove } = props;
  const changeRate = (index: number, part: Partial<TaxRate>) =>
    change({ rates: tax.rates.map((rate, at) => (at === index ? { ...rate, ...part } : rate)) });
  return (
    <fieldset className="set-card" disabled={disabled}>
      <legend>
        <b>{tax.state}</b>
      </legend>
      <label>
        How often you file{" "}
        <select
          className="in set-select"
          value={tax.files}
          onChange={(event) => change({ files: event.target.value as FilingPeriod })}
        >
          {Object.entries(FILES).map(([period, label]) => (
            <option key={period} value={period}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {tax.rates.map((rate, index) => (
        <div key={index} className="set-row">
          <label>
            Rate in %
            <input
              className="in"
              value={rate.percent}
              inputMode="decimal"
              placeholder="0.00"
              required
              onChange={(event) => changeRate(index, { percent: event.target.value })}
            />
          </label>
          <label>
            From (empty: always)
            <input
              className="in"
              type="date"
              value={rate.from_date}
              onChange={(event) => changeRate(index, { from_date: event.target.value })}
            />
          </label>
          <label>
            Only at this show or town (empty: the usual rate)
            <input
              className="in"
              value={rate.place}
              maxLength={80}
              onChange={(event) => changeRate(index, { place: event.target.value })}
            />
          </label>
          {tax.rates.length > 1 ? (
            <button
              type="button"
              className="btn2"
              aria-label={`Remove rate ${index + 1} of ${tax.state}`}
              onClick={() => change({ rates: tax.rates.filter((_, at) => at !== index) })}
            >
              Remove
            </button>
          ) : null}
        </div>
      ))}
      <div className="set-about">
        When a rate changes, add the new one with the day it starts. Leave the old one in.
      </div>
      {QUESTIONS.map(({ field, ask }) => (
        <label key={field}>
          {ask}{" "}
          <select
            className="in set-select"
            value={tax[field] === null ? "" : String(tax[field])}
            onChange={(event) => change({ [field]: event.target.value ? event.target.value === "true" : null })}
          >
            <option value="">Not answered</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
          {tax[field] === null ? (
            <span className="set-about">
              {" "}
              Check with your state or accountant. Until then CARDLOT won&apos;t guess.
            </span>
          ) : null}
        </label>
      ))}
      <div className="set-row">
        <button type="button" className="btn2" onClick={() => change({ rates: [...tax.rates, newRate()] })}>
          Add a rate
        </button>
        <button type="button" className="btn2" aria-label={`Remove ${tax.state}`} onClick={remove}>
          Remove this state
        </button>
      </div>
    </fieldset>
  );
}
