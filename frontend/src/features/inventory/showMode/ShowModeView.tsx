// Show mode (flowchart B1 C and B4 B): a full-screen view for a phone at a card show.
// Open a show, then log each sale (find the card by serial, price, how they paid) and each buy (booked at once, paid
// from show cash). Close: count the cash; sales and the count go to the server in one entry, as Drafts for Jesse.
// The open show is on the server, so closing the browser loses nothing and another device can pick it up.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { putInLot } from "../cards/cardsApi";
import { newLotFor } from "../purchase/purchaseApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { describeDifference } from "../showCash/showCashLogic";
import { NameBox, TitleBox } from "../suggest/FormBoxes";
import {
  bookBuy,
  closeShow,
  findCard,
  loadOpenShow,
  logSale,
  openShow,
  removeSale,
  type FoundCard,
} from "./showModeApi";
import {
  SHOW_PAYMENT_LABELS,
  browserShow,
  buysFrom,
  forgetBrowserShow,
  hasSaved,
  michiganTaxCents,
  newClientId,
  salesCents,
  type OpenShow,
  type ShowPayment,
} from "./showModeLogic";

type Panel = "sell" | "buy" | "close";
const LOOK_AGAIN_MS = 5000;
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

/** The open show, on whichever device it was opened. One still kept in this browser goes to the server first. */
async function findShow(): Promise<OpenShow | null> {
  const found = await loadOpenShow();
  const kept = browserShow();
  if (!kept || (found && found.client_id !== kept.client_id)) return found; // It waits until the other show is closed.
  const brought = await openShow(kept);
  forgetBrowserShow();
  return brought.closed ? null : brought;
}

export function ShowModeView({ v }: ViewProps) {
  useEscapeToClose(v.closeShowMode);
  const [show, setShow] = useState<OpenShow | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The id of the show, sale or buy being typed. It changes once that one is saved, so trying again is safe.
  const clientId = useRef("");
  // Counts our own changes, so an answer asked for before one doesn't put the old show back.
  const changes = useRef(0);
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
  const [loadError, setLoadError] = useState<string | null>(null);

  /** Shows the show as the server has it. What is being typed may have been saved although its answer got lost: then the
   * form is emptied. The vendor stays, ready for the next card from the same table. */
  const accept = useCallback((found: OpenShow | null) => {
    setShow(found);
    if (clientId.current && !(found && hasSaved(found, clientId.current))) return;
    clientId.current = newClientId();
    setCard(null);
    setSerial("");
    setPrice("");
    setBuyName("");
    setError(null);
  }, []);
  const look = useCallback(() => {
    const asked = changes.current;
    return findShow().then((found) => {
      if (asked === changes.current) accept(found);
      setLoaded(true);
    });
  }, [accept]);
  useEffect(() => {
    // Shown only while there is nothing on screen: later misses are made up for by the next look.
    look().catch((problem: unknown) => setLoadError(messageOf(problem)));
    const timer = setInterval(() => document.hidden || look().catch(() => undefined), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [look]);

  /** Sends a change and shows the server's answer. */
  const update = async (send: () => Promise<OpenShow>): Promise<void> => {
    changes.current += 1;
    const saved = await send();
    changes.current += 1;
    accept(saved);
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

  if (!loaded) {
    return (
      <div className="show-mode">
        <div className="show-mode-top">
          <h2 className="h2">Show mode</h2>
          <button className="btn2" onClick={v.closeShowMode} aria-label="Close">
            ✕
          </button>
        </div>
        <div role={loadError ? "alert" : undefined} className={loadError ? "purchase-error" : "lbl"}>
          {loadError ?? "Looking for an open show…"}
        </div>
      </div>
    );
  }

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
          disabled={!canOpen || busy}
          onClick={() =>
            run(async () => {
              const start = { name: name.trim(), show_date: date, start_cash_cents: startCents ?? 0 };
              await update(() => openShow({ client_id: clientId.current, ...start }));
            })
          }
        >
          Open the show
        </button>
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
    );
  }

  const priceCents = parseDollarsToCents(price);
  const taxCents = priceCents ? michiganTaxCents(priceCents) : 0;
  const countedCents = parseDollarsToCents(counted);

  const find = () =>
    run(async () => {
      setCard(null);
      setCard(await findCard(serial));
    });

  const addSale = () =>
    run(async () => {
      if (!card || !priceCents) return;
      const cards = [{ card_id: card.id, price_cents: priceCents }];
      await update(() => logSale(show.id, { client_id: clientId.current, payment_method: payment, cards }));
    });

  const addBuy = () =>
    run(async () => {
      if (!priceCents) return;
      // Cards are bought one at a time here, so the second one from a vendor makes it a lot, with the first one in it.
      // Everything from that vendor at this show is one purchase, so later cards go in the same lot.
      const earlier = buysFrom(show, vendor);
      const vendorName = earlier[0]?.vendor ?? vendor.trim();
      const lot = earlier.find((one) => one.lot)?.lot ?? (await newLotFor(vendorName, earlier.length + 1));
      const buy = {
        client_id: clientId.current,
        description: buyName.trim(),
        price_cents: priceCents,
        vendor: vendorName,
        lot,
      };
      await update(() => bookBuy(show.id, buy));
      const loose = earlier.filter((one) => !one.lot);
      if (loose.length === 0) return;
      try {
        await putInLot(
          loose.flatMap((one) => one.card_id ?? []),
          lot,
        );
      } catch {
        // Tried again with the next card from this vendor.
        throw new ApiError(`The card is booked, but an earlier card is not in the ${lot} lot yet.`, 0);
      }
      await look().catch(() => undefined); // Only to show the lot sooner.
    });

  const close = () =>
    run(async () => {
      await closeShow(show.id, countedCents ?? 0);
      v.closeShowMode();
      v.sayShowMode(`Show closed: ${show.sales.length} sold, ${show.buys.length} bought. Drafts for Jesse.`);
    });

  return (
    <div className="show-mode">
      <div className="show-mode-top">
        <div>
          <h2 className="h2">{show.name}</h2>
          <div className="lbl">
            Cash in the box should be {formatCents(show.expected_cash_cents)} · Sold {formatCents(salesCents(show))}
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
              <button className="btn show-mode-big" disabled={!priceCents || busy} onClick={addSale}>
                {busy ? "Saving…" : "Add sale"}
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
          <div className="lbl">Should be in the box: {formatCents(show.expected_cash_cents)}</div>
          <input
            className="in"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            placeholder="Cash counted"
            inputMode="decimal"
            aria-label="Cash counted"
          />
          {countedCents !== null && counted.trim() !== "" ? (
            <div className="lbl">{describeDifference(countedCents - show.expected_cash_cents, formatCents)}</div>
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
      {show.sales.map((sale) => {
        const what = sale.lines.map((line) => `${line.serial} ${line.description}`.trim()).join(", ");
        const cents = sale.lines.reduce((sum, line) => sum + line.price_cents, 0);
        return (
          <div key={sale.client_id} className="show-mode-line">
            <span>{what}</span>
            <span>
              {formatCents(cents)} {SHOW_PAYMENT_LABELS[sale.payment_method]}
            </span>
            <button
              className="btn2"
              aria-label={`Remove sale ${sale.lines[0]?.serial ?? what}`}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await update(() => removeSale(show.id, sale.client_id));
                })
              }
            >
              ✕
            </button>
          </div>
        );
      })}
      <div className="lbl show-mode-list-head">Bought ({show.buys.length}, booked as drafts)</div>
      {show.buys.map((buy) => (
        <div key={buy.client_id} className="show-mode-line">
          <span>
            {buy.description}
            {buy.vendor ? ` · ${buy.lot || buy.vendor}` : ""}
          </span>
          <span>{formatCents(buy.price_cents)}</span>
        </div>
      ))}
    </div>
  );
}
