// Show mode (flowchart B1 C and B4 B): a full-screen view for a phone or a laptop at a card show.
// Open a show, then book each buyer's sale and each buy (paid from show cash). Close: count the cash.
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
import { bookBuy, closeShow, loadOpenShow, openShow, undoSale } from "./showModeApi";
import {
  browserShow,
  buysFrom,
  forgetBrowserShow,
  hasSaved,
  newClientId,
  salesCents,
  type OpenShow,
} from "./showModeLogic";
import { SellPanel } from "./SellPanel";
import { SoldList } from "./SoldList";
import { useSales } from "./useSales";

type Panel = "sell" | "buy" | "close";
const LOOK_AGAIN_MS = 5000;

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

type Update = (send: () => Promise<OpenShow>) => Promise<void>;

/** Runs a button's work: `busy` while it lasts, and `error` when it fails. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  return { busy, error, setError, run };
}

export function ShowModeView({ v }: ViewProps) {
  useEscapeToClose(v.closeShowMode);
  const [show, setShow] = useState<OpenShow | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The id of the show being opened, so trying again is safe.
  const [clientId, setClientId] = useState(newClientId);
  // Counts our own changes, so an answer asked for before one doesn't put the old show back.
  const changes = useRef(0);
  const [name, setName] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [startCash, setStartCash] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const { busy, error, run } = useRun();

  const look = useCallback(() => {
    const asked = changes.current;
    return findShow().then((found) => {
      if (asked === changes.current) setShow(found);
      setLoaded(true);
    });
  }, []);
  useEffect(() => {
    // Shown only while there is nothing on screen: later misses are made up for by the next look.
    look().catch((problem: unknown) => setLoadError(messageOf(problem)));
    const timer = setInterval(() => document.hidden || look().catch(() => undefined), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [look]);

  /** Sends a change and shows the server's answer. */
  const update = useCallback<Update>(async (send) => {
    changes.current += 1;
    const saved = await send();
    changes.current += 1;
    setShow(saved);
  }, []);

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
              await update(() => openShow({ client_id: clientId, ...start }));
              setClientId(newClientId());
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

  return <RunningShow key={show.id} v={v} show={show} update={update} look={look} />;
}

interface RunningShowProps extends ViewProps {
  show: OpenShow;
  update: Update;
  look: () => Promise<void>;
}

function RunningShow({ v, show, update, look }: RunningShowProps) {
  const [panel, setPanel] = useState<Panel>("sell");
  const [price, setPrice] = useState("");
  const [buyName, setBuyName] = useState("");
  const [vendor, setVendor] = useState("");
  const [counted, setCounted] = useState("");
  // The id of the buy being typed. It changes once that one is saved, so trying again is safe.
  const [buyId, setBuyId] = useState(newClientId);
  const { busy, error, setError, run } = useRun();
  const sales = useSales(show, update);

  /** The vendor stays, ready for the next card from the same table. */
  const emptyBuy = () => {
    setBuyId(newClientId());
    setPrice("");
    setBuyName("");
  };
  // The buy was saved although its answer got lost.
  if (hasSaved(show, buyId) && !busy) {
    emptyBuy();
    setError(null);
  }

  const priceCents = parseDollarsToCents(price);
  const countedCents = parseDollarsToCents(counted);
  const unfinished = sales.waiting.length > 0 || sales.draft.cards.length > 0;

  const addBuy = () =>
    run(async () => {
      if (!priceCents) return;
      // Cards are bought one at a time here, so the second one from a vendor makes it a lot, with the first one in it.
      // Everything from that vendor at this show is one purchase, so later cards go in the same lot.
      const earlier = buysFrom(show, vendor);
      const vendorName = earlier[0]?.vendor ?? vendor.trim();
      const lot = earlier.find((one) => one.lot)?.lot ?? (await newLotFor(vendorName, earlier.length + 1));
      const buy = {
        client_id: buyId,
        description: buyName.trim(),
        price_cents: priceCents,
        vendor: vendorName,
        lot,
      };
      await update(() => bookBuy(show.id, buy));
      emptyBuy();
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
      v.sayShowMode(`Show closed: ${show.sales.length} sold, ${show.buys.length} bought.`);
    });

  return (
    <div className="show-mode show-mode-open">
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

      <div className="show-mode-side">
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

        {panel === "sell" ? <SellPanel sales={sales} /> : null}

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
            {unfinished ? (
              <div role="alert" className="purchase-error">
                A sale isn&apos;t finished or isn&apos;t saved yet. Finish it or take its cards out first.
              </div>
            ) : null}
            <button
              className="btn show-mode-big"
              disabled={countedCents === null || counted.trim() === "" || unfinished || busy}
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
      </div>
      <div className="show-mode-side">
        <SoldList
          show={show}
          sales={sales}
          busy={busy}
          run={run}
          undo={(sale) => update(() => undoSale(show.id, sale.client_id))}
          onFix={() => setPanel("sell")}
        />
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
    </div>
  );
}
