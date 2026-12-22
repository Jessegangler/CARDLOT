// Show mode (flowchart B1 C and B4 B): a full-screen view for a phone at a card show.
// Open a show, then log each sale (find the card by serial, price, how they paid) and each buy (booked at once, paid
// from show cash). Close: count the cash; sales and the count go to the server in one entry, as Drafts for Jesse.
// The open show is kept on the phone (showModeLogic.ts), so closing the browser loses nothing.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { putInLot } from "../cards/cardsApi";
import { newLotFor } from "../purchase/purchaseApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { describeDifference } from "../showCash/showCashLogic";
import { NameBox, TitleBox } from "../suggest/FormBoxes";
import { bookBuy, closeShowOnServer, findCard, type FoundCard } from "./showModeApi";
import {
  SHOW_PAYMENT_LABELS,
  alreadySold,
  buysFrom,
  loadShow,
  michiganTaxCents,
  showTotals,
  storeShow,
  type OpenShow,
  type ShowPayment,
} from "./showModeLogic";

type Panel = "sell" | "buy" | "close";
const PAYMENTS: ShowPayment[] = ["show_cash", "venmo", "paypal", "zelle"];

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

export function ShowModeView({ v }: ViewProps) {
  useEscapeToClose(v.closeShowMode);
  const [show, setShow] = useState<OpenShow | null>(loadShow);
  const [panel, setPanel] = useState<Panel>("sell");
  const [name, setName] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [startCash, setStartCash] = useState("");
  const [serial, setSerial] = useState("");
  const [card, setCard] = useState<FoundCard | null>(null);
  const [price, setPrice] = useState("");
  const [payment, setPayment] = useState<ShowPayment>("show_cash");
  const [buyName, setBuyName] = useState("");
  const [vendor, setVendor] = useState("");
  const [counted, setCounted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (next: OpenShow | null) => {
    setShow(next);
    storeShow(next);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(false);
  };

  if (!show) {
    const startCents = parseDollarsToCents(startCash);
    const canOpen = name.trim() !== "" && startCents !== null;
    return (
      <div className="show-mode">
        <div className="show-mode-top">
          <h2 className="h2">Open a show</h2>
          <button className="btn2" onClick={v.closeShowMode} aria-label="Close">
            ✕
          </button>
        </div>
        <label>
          <span className="lbl">Show *</span>
          <input className="in" value={name} onChange={(e) => setName(e.target.value)} placeholder="Novi card show" />
        </label>
        <label>
          <span className="lbl">Date *</span>
          <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          <span className="lbl">Cash in the box now *</span>
          <input
            className="in"
            value={startCash}
            onChange={(e) => setStartCash(e.target.value)}
            placeholder="$0.00"
            inputMode="decimal"
          />
        </label>
        <div className="lbl">Take the cash out of the bank first, with Show cash.</div>
        <button
          className="btn show-mode-big"
          disabled={!canOpen}
          onClick={() => update({ name: name.trim(), date, startCashCents: startCents ?? 0, sales: [], buys: [] })}
        >
          Open the show
        </button>
      </div>
    );
  }

  const totals = showTotals(show);
  const priceCents = parseDollarsToCents(price);
  const taxCents = priceCents ? michiganTaxCents(priceCents) : 0;
  const countedCents = parseDollarsToCents(counted);

  const find = () =>
    run(async () => {
      setCard(null);
      const found = await findCard(serial);
      if (alreadySold(show, found.id)) throw new ApiError(`${found.serial} is already sold at this show.`, 0);
      setCard(found);
    });

  const addSale = () => {
    if (!card || !priceCents) return;
    const sale = { cardId: card.id, serial: card.serial, description: card.description, priceCents, taxCents, payment };
    update({ ...show, sales: [...show.sales, sale] });
    setCard(null);
    setSerial("");
    setPrice("");
  };

  const addBuy = () =>
    run(async () => {
      if (!priceCents) return;
      // Cards are bought one at a time here, so the second one from a vendor makes it a lot, with the first one in it.
      // Everything from that vendor at this show is one purchase, so later cards go in the same lot.
      const earlier = buysFrom(show, vendor);
      const vendorName = earlier[0]?.vendor ?? vendor.trim();
      const lot = earlier.find((one) => one.lot)?.lot ?? (await newLotFor(vendorName, earlier.length + 1));
      const buy = { description: buyName.trim(), priceCents, vendor: vendorName };
      const booked = await bookBuy(show, { ...buy, lot });
      const next = { ...show, buys: [...show.buys, { ...buy, ...booked, lot }] };
      update(next);
      // The vendor stays, ready for the next card from the same table.
      setBuyName("");
      setPrice("");
      const loose = earlier.filter((one) => !one.lot);
      if (loose.length === 0) return;
      try {
        await putInLot(
          loose.flatMap((one) => one.cardId ?? []),
          lot,
        );
      } catch {
        // Tried again with the next card from this vendor.
        throw new ApiError(`The card is booked, but an earlier card is not in the ${lot} lot yet.`, 0);
      }
      update({ ...next, buys: next.buys.map((one) => (loose.includes(one) ? { ...one, lot } : one)) });
    });

  const close = () =>
    run(async () => {
      await closeShowOnServer(show, countedCents ?? 0);
      update(null);
      v.closeShowMode();
      v.sayShowMode(`Show closed: ${show.sales.length} sold, ${show.buys.length} bought. Drafts for Jesse.`);
    });

  return (
    <div className="show-mode">
      <div className="show-mode-top">
        <div>
          <h2 className="h2">{show.name}</h2>
          <div className="lbl">
            Cash in the box should be {formatCents(totals.expectedCashCents)} · Sold {formatCents(totals.salesCents)}
          </div>
        </div>
        <button className="btn2" onClick={v.closeShowMode} aria-label="Hide show mode">
          Hide
        </button>
      </div>

      <div className="show-mode-tabs">
        {(["sell", "buy", "close"] as Panel[]).map((each) => (
          <button
            key={each}
            className={panel === each ? "btn show-mode-big" : "btn2 show-mode-big"}
            onClick={() => {
              setPanel(each);
              setPrice("");
              setError(null);
            }}
          >
            {each === "sell" ? "Sell" : each === "buy" ? "Buy" : "Close"}
          </button>
        ))}
      </div>

      {panel === "sell" ? (
        <>
          <div className="show-mode-row">
            <input
              className="in"
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              placeholder="Serial, e.g. CL-000412"
              aria-label="Serial"
            />
            <button className="btn2" disabled={serial.trim() === "" || busy} onClick={find}>
              Find
            </button>
          </div>
          {card ? (
            <>
              <div className="show-mode-card">{card.description}</div>
              <input
                className="in"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Price"
                inputMode="decimal"
                aria-label="Price"
              />
              <div className="show-mode-tabs">
                {PAYMENTS.map((each) => (
                  <button key={each} className={payment === each ? "btn" : "btn2"} onClick={() => setPayment(each)}>
                    {SHOW_PAYMENT_LABELS[each]}
                  </button>
                ))}
              </div>
              {priceCents ? (
                <div className="lbl">
                  Plus {formatCents(taxCents)} Michigan tax. Collect {formatCents(priceCents + taxCents)}.
                </div>
              ) : null}
              <button className="btn show-mode-big" disabled={!priceCents} onClick={addSale}>
                Add sale
              </button>
            </>
          ) : null}
        </>
      ) : null}

      {panel === "buy" ? (
        <>
          <NameBox
            kind="vendor"
            value={vendor}
            onChange={setVendor}
            placeholder="Vendor: who we're buying from"
            ariaLabel="Vendor"
          />
          <TitleBox
            value={buyName}
            onChange={setBuyName}
            placeholder="Year, set, player, number"
            ariaLabel="Card bought"
          />
          <input
            className="in"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Cash paid"
            inputMode="decimal"
            aria-label="Cash paid"
          />
          <button
            className="btn show-mode-big"
            disabled={!priceCents || vendor.trim() === "" || buyName.trim() === "" || busy}
            onClick={addBuy}
          >
            {busy ? "Booking…" : "Book buy (show cash)"}
          </button>
        </>
      ) : null}

      {panel === "close" ? (
        <>
          <div className="lbl">Should be in the box: {formatCents(totals.expectedCashCents)}</div>
          <input
            className="in"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            placeholder="Cash counted"
            inputMode="decimal"
            aria-label="Cash counted"
          />
          {countedCents !== null && counted.trim() !== "" ? (
            <div className="lbl">{describeDifference(countedCents - totals.expectedCashCents, formatCents)}</div>
          ) : null}
          <button
            className="btn show-mode-big"
            disabled={countedCents === null || counted.trim() === "" || busy}
            onClick={close}
          >
            {busy ? "Closing…" : "Close the show"}
          </button>
        </>
      ) : null}

      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}

      <div className="lbl show-mode-list-head">Sold ({show.sales.length})</div>
      {show.sales.map((sale, index) => (
        <div key={sale.cardId} className="show-mode-line">
          <span>
            {sale.serial} {sale.description}
          </span>
          <span>
            {formatCents(sale.priceCents)} {SHOW_PAYMENT_LABELS[sale.payment]}
          </span>
          <button
            className="btn2"
            aria-label={`Remove sale ${sale.serial}`}
            onClick={() => update({ ...show, sales: show.sales.filter((_, i) => i !== index) })}
          >
            ✕
          </button>
        </div>
      ))}
      <div className="lbl show-mode-list-head">Bought ({show.buys.length}, booked as drafts)</div>
      {show.buys.map((buy) => (
        <div key={buy.entryId} className="show-mode-line">
          <span>
            {buy.description}
            {buy.vendor ? ` · ${buy.lot || buy.vendor}` : ""}
          </span>
          <span>{formatCents(buy.priceCents)}</span>
        </div>
      ))}
    </div>
  );
}
