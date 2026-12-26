// Settings › My business: the business's own places to sell (#493). Each has a name, what it keeps, who collects the
// sales tax there and the account it pays into.

import { useState, type FormEvent } from "react";
import { paymentName } from "../../lib/moneyAccounts";
import { allPlaces, type SellingPlace } from "../../lib/places";
import { collectsSalesTax } from "../../lib/salesTax";
import { useAction } from "../bookkeeping/useLoad";
import { parseDollarsToCents } from "../inventory/purchase/purchaseLogic";
import { SALE_PAYMENT_LABELS, waysToBePaid, type SalePayment } from "../inventory/sale/saleLogic";
import { savePlace, showPlace, type PlaceDetails } from "./businessApi";

const LONGEST_NAME = 40;
const NAMES = { ...SALE_PAYMENT_LABELS, show_cash: "Cash on hand", bank: "Business bank" };

/** The accounts a place can pay into. Zelle lands in the business bank. */
const accountsToPayInto = (): [string, string][] => [
  ["bank", NAMES.bank],
  ...waysToBePaid()
    .filter(([payment]) => payment !== "zelle")
    .map(([payment]): [string, string] => [payment, paymentName(payment, NAMES)]),
];

/** "2.9% + $0.30", or "no fee". */
function feeWords({ percent, fixed_cents }: SellingPlace["fee"]): string {
  const parts = [
    ...(percent === "0" ? [] : [`${percent}%`]),
    ...(fixed_cents ? [`$${(fixed_cents / 100).toFixed(2)}`] : []),
  ];
  return parts.length ? `keeps ${parts.join(" + ")}` : "no fee";
}

export function SellingPlaces({ say, reload }: { say: (text: string) => void; reload: () => void }) {
  const [open, setOpen] = useState<SellingPlace | "new" | null>(null);
  const change = useAction();
  const done = (said: string) => {
    setOpen(null);
    say(said);
    reload();
  };

  return (
    <section className="card set-card" aria-label="Your own places to sell">
      <div>
        <b>Your own places to sell</b>
        <div className="set-about">
          Anywhere beside eBay, Whatnot, direct and in person, such as Facebook, your own website or a shop. You type in
          the sales there with Sell to a buyer.
        </div>
      </div>
      {allPlaces().map((place) => (
        <div key={place.id} className="set-row">
          <div>
            {place.name}
            <div className="set-about">
              {feeWords(place.fee)}, pays into {paymentName(place.payment_method as SalePayment, NAMES)}
              {place.collects_tax ? ", collects the sales tax itself" : ""}
              {place.active ? "" : ". Off the list: its past sales stay."}
            </div>
          </div>
          <div className="set-row-buttons">
            <button className="btn2" aria-label={`Change ${place.name}`} onClick={() => setOpen(place)}>
              Change
            </button>
            <button
              className="btn2"
              aria-label={`${place.active ? "Take off" : "Put back"} ${place.name}`}
              disabled={change.busy}
              onClick={() =>
                void change.run(
                  () => showPlace(place.id, !place.active),
                  () => done(place.active ? `${place.name} is off the list.` : `${place.name} is back.`),
                )
              }
            >
              {place.active ? "Take off the list" : "Put back"}
            </button>
          </div>
        </div>
      ))}
      {change.error ? (
        <div role="alert" className="set-error">
          {change.error}
        </div>
      ) : null}
      {open ? (
        <PlaceForm
          key={open === "new" ? "new" : open.id}
          place={open === "new" ? null : open}
          close={() => setOpen(null)}
          saved={(name) => done(`${name} is saved.`)}
        />
      ) : (
        <button className="btn" onClick={() => setOpen("new")}>
          Add a place
        </button>
      )}
    </section>
  );
}

function PlaceForm(props: { place: SellingPlace | null; close: () => void; saved: (name: string) => void }) {
  const { place, close, saved } = props;
  const [name, setName] = useState(place?.name ?? "");
  const [percent, setPercent] = useState(place && place.fee.percent !== "0" ? place.fee.percent : "");
  const [fixed, setFixed] = useState(place?.fee.fixed_cents ? (place.fee.fixed_cents / 100).toFixed(2) : "");
  const [paysInto, setPaysInto] = useState<string>(place?.payment_method ?? "");
  // Asked without an answer filled in: a wrong guess is tax that nobody pays, or that is paid twice.
  const [taxBy, setTaxBy] = useState(place ? (place.collects_tax ? "them" : "us") : collectsSalesTax() ? "" : "us");
  const saving = useAction();

  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(
      async () => {
        const cents = parseDollarsToCents(fixed);
        if (cents === null) throw new Error("Type the fixed fee as dollars, such as 0.30.");
        const details: PlaceDetails = {
          name,
          payment_method: paysInto,
          collects_tax: taxBy === "them",
          fee: { percent: percent.trim() || "0", fixed_cents: cents },
        };
        await savePlace(place?.id ?? null, details);
      },
      () => saved(name.trim()),
    );
  };

  return (
    <form onSubmit={save} aria-label={place ? `Change ${place.name}` : "New place to sell"}>
      <div className="purchase-grid">
        <label>
          <span className="lbl">Name *</span>
          <input className="in" value={name} maxLength={LONGEST_NAME} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span className="lbl">It pays into *</span>
          <select className="in" value={paysInto} onChange={(e) => setPaysInto(e.target.value)}>
            <option value="">Pick an account</option>
            {accountsToPayInto().map(([payment, label]) => (
              <option key={payment} value={payment}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="lbl">It keeps, in %</span>
          <input
            className="in"
            value={percent}
            maxLength={6}
            inputMode="decimal"
            placeholder="0"
            onChange={(e) => setPercent(e.target.value)}
          />
        </label>
        <label>
          <span className="lbl">And for each sale</span>
          <input
            className="in"
            value={fixed}
            maxLength={7}
            inputMode="decimal"
            placeholder="$0.00"
            onChange={(e) => setFixed(e.target.value)}
          />
        </label>
        {collectsSalesTax() || place?.collects_tax ? (
          <label>
            <span className="lbl">Who collects the sales tax there? *</span>
            <select className="in" value={taxBy} onChange={(e) => setTaxBy(e.target.value)}>
              <option value="">Pick one</option>
              <option value="us">We do, and we pay it to the state</option>
              <option value="them">The place does, and pays it to the state itself</option>
            </select>
          </label>
        ) : null}
      </div>
      <div className="set-row-buttons">
        <button type="button" className="btn2" onClick={close}>
          Cancel
        </button>
        <button className="btn" disabled={saving.busy || !name.trim() || !paysInto || !taxBy}>
          Save the place
        </button>
      </div>
      {place ? <div className="set-about">A change counts for new sales. Past ones stay as they are.</div> : null}
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </form>
  );
}
