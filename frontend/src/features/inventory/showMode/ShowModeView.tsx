// Show mode (flowchart B1 C and B4 B): a full-screen view for a phone or a laptop at a card show.
// Open a show, then book each buyer's sale and each buy. Close: count the cash.
// The open show is on the server, so closing the browser loses nothing and another device can pick it up.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { putInLot } from "../cards/cardsApi";
import { newLotFor } from "../purchase/purchaseApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { tradedCards } from "../trade/tradeApi";
import type { TradeInput } from "../trade/tradeLogic";
import { TradeModal } from "../trade/TradeModal";
import {
  buysFrom,
  buyToSend,
  checkBuy,
  emptyBuy,
  isTyped,
  keepBuy,
  keptBuy,
  BUY_PAYMENT_LABELS,
  type BuyDraft,
} from "./buyLogic";
import { BuyPanel } from "./BuyPanel";
import {
  bookBuy,
  bookTrade,
  closeShow,
  loadLastShow,
  loadOpenShow,
  loadWaiting,
  openAgain,
  openShow,
  postAll,
  undoBuy,
  undoSale,
} from "./showModeApi";
import {
  browserShow,
  forgetBrowserShow,
  hasSaved,
  newClientId,
  type OpenShow,
  type ShowBuy,
  type ShowResult,
  type WaitingShow,
} from "./showModeLogic";
import { LastShow } from "./LastShow";
import { SellPanel } from "./SellPanel";
import { SoldList } from "./SoldList";
import { TotalsBar } from "./TotalsBar";
import { WaitingShows } from "./WaitingShows";
import { WrapUpPanel } from "./WrapUpPanel";
import { useSales } from "./useSales";

type Panel = "sell" | "buy" | "close";
const TABS = { sell: "Sell", buy: "Buy", trade: "Trade" };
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

function paidHow(buy: ShowBuy): string {
  if (buy.cards_out.length === 0) return BUY_PAYMENT_LABELS[buy.payment_method];
  if (buy.received_cents) return "they paid us";
  return buy.price_cents ? "we paid them" : "no cash";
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
  // The show that was closed last, while no other is open. Right after closing it comes before the form.
  const [last, setLast] = useState<ShowResult | null>(null);
  const [waiting, setWaiting] = useState<WaitingShow[]>([]);
  const [justClosed, setJustClosed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { busy, error, run } = useRun();

  const look = useCallback(() => {
    const asked = changes.current;
    return findShow()
      .then(async (found) => ({ found, closed: found ? null : await loadLastShow(), toPost: await loadWaiting() }))
      .then(({ found, closed, toPost }) => {
        if (asked === changes.current) {
          setShow(found);
          setWaiting(toPost);
          setLast(closed);
        }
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

  const close = async (showId: number, countedCents: number) => {
    changes.current += 1;
    await closeShow(showId, countedCents);
    changes.current += 1;
    setJustClosed(true);
    await look();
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

  const waitingShows = (
    <WaitingShows
      shows={waiting}
      isApprover={v.role === "approver"}
      busy={busy}
      onPostAll={(showId) =>
        run(async () => {
          changes.current += 1;
          setWaiting(await postAll(showId));
          changes.current += 1;
        })
      }
    />
  );

  if (!show) {
    const startCents = parseDollarsToCents(startCash);
    const lastShow = last ? (
      <LastShow result={last} busy={busy} onOpenAgain={() => run(() => update(() => openAgain(last.show.id)))} />
    ) : null;
    const canOpen = name.trim() !== "" && startCents !== null;
    return (
      <div className="show-mode">
        {justClosed ? lastShow : null}
        {waitingShows}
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
        {justClosed ? null : lastShow}
      </div>
    );
  }

  return <RunningShow key={show.id} v={v} show={show} update={update} look={look} onClose={close} />;
}

interface RunningShowProps extends ViewProps {
  show: OpenShow;
  update: Update;
  look: () => Promise<void>;
  onClose: (showId: number, countedCents: number) => Promise<void>;
}

function RunningShow({ v, show, update, look, onClose }: RunningShowProps) {
  const [panel, setPanel] = useState<Panel>("sell");
  const [buy, setBuy] = useState(() => keptBuy(show.id));
  useEffect(() => keepBuy(show.id, buy), [show.id, buy]);
  // The id of the trade being typed, so sending it twice books it once. Null while the trade screen is closed.
  const [tradeId, setTradeId] = useState<string | null>(null);
  const { busy, error, setError, run } = useRun();
  const sales = useSales(show, update);

  // The buy was saved although its answer got lost.
  if (hasSaved(show, buy.id) && !busy) {
    setBuy(emptyBuy(buy.vendor));
    setError(null);
  }

  const unsaved = sales.waiting.length;
  const unfinished = [
    unsaved > 0 && {
      what: unsaved === 1 ? "1 sale isn't saved yet." : `${unsaved} sales aren't saved yet.`,
      button: "Try again",
      go: () => sales.waiting.filter((sale) => sale.problem).forEach(sales.tryAgain),
    },
    sales.draft.cards.length > 0 && {
      what: "A sale is half filled in. Finish it, or take its cards out.",
      button: "Go to the sale",
      go: () => setPanel("sell"),
    },
    isTyped(buy) && {
      what: "A buy is half filled in. Finish it, or empty its boxes.",
      button: "Go to the buy",
      go: () => setPanel("buy"),
    },
  ].filter((one) => one !== false);

  /** Books what came from a vendor. Everything from one vendor at this show is one purchase, so several cards are a lot,
   * and later ones go in it, together with a first card that came alone. */
  const bookFrom = async (typed: string, count: number, book: (vendor: string, lot: string) => Promise<OpenShow>) => {
    const earlier = buysFrom(show, typed);
    const vendor = earlier[0]?.vendor ?? typed.trim();
    const cardCount = earlier.reduce((sum, one) => sum + one.cards.length, count);
    const lot = earlier.find((one) => one.lot)?.lot ?? (await newLotFor(vendor, cardCount));
    await update(() => book(vendor, lot));
    return { lot, loose: lot ? earlier.filter((one) => !one.lot).flatMap((one) => one.cards) : [] };
  };
  const joinLot = async ({ lot, loose }: Awaited<ReturnType<typeof bookFrom>>) => {
    if (loose.length === 0) return;
    try {
      await putInLot(
        loose.map((card) => card.card_id),
        lot,
      );
    } catch {
      // Tried again with the next cards from this vendor.
      throw new ApiError(`It is booked, but an earlier card is not in the ${lot} lot yet.`, 0);
    }
    await look().catch(() => undefined); // Only to show the lot sooner.
  };

  const addBuy = () =>
    run(async () => {
      if (checkBuy(buy).problem) return;
      const count = buyToSend(buy, "", "").cards.length;
      const booked = await bookFrom(buy.vendor, count, (vendor, lot) => bookBuy(show.id, buyToSend(buy, vendor, lot)));
      setBuy(emptyBuy(buy.vendor.trim()));
      await joinLot(booked);
    });

  const saveTrade = async (typed: string, trade: TradeInput) => {
    const booked = await bookFrom(typed, trade.cardsIn.length, (vendor, lot) =>
      bookTrade(show.id, { client_id: tradeId ?? "", vendor, lot, ...tradedCards(trade) }),
    );
    setTradeId(null);
    await run(() => joinLot(booked));
  };

  return (
    <div className="show-mode show-mode-open">
      <div className="show-mode-top">
        <div>
          <h2 className="h2">{show.name}</h2>
        </div>
        <div className="show-mode-row">
          <button className={panel === "close" ? "btn" : "btn2"} onClick={() => setPanel("close")}>
            Done, wrap it up
          </button>
          <button className="btn2" onClick={v.closeShowMode} aria-label="Hide show mode">
            Hide
          </button>
        </div>
      </div>
      <TotalsBar show={show} />

      <div className="show-mode-side">
        <div className="show-mode-tabs">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((each) => (
            <button
              key={each}
              className={panel === each ? "btn show-mode-big" : "btn2 show-mode-big"}
              onClick={() => {
                setError(null);
                // A trade has a screen of its own, over this one.
                if (each === "trade") setTradeId(newClientId());
                else setPanel(each);
              }}
            >
              {TABS[each]}
            </button>
          ))}
        </div>

        {panel === "sell" ? <SellPanel sales={sales} /> : null}

        {panel === "buy" ? (
          <BuyPanel
            draft={buy}
            setDraft={(change: Partial<BuyDraft>) => setBuy((now) => ({ ...now, ...change }))}
            busy={busy}
            onBook={addBuy}
          />
        ) : null}

        {panel === "close" ? (
          <WrapUpPanel
            expectedCents={show.expected_cash_cents}
            unfinished={unfinished}
            busy={busy}
            onClose={(countedCents) => run(() => onClose(show.id, countedCents))}
          />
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
        <div className="lbl show-mode-list-head">Bought and traded ({show.buys.length})</div>
        {[...show.buys].reverse().map((one) => (
          <div key={one.client_id} className="show-mode-line">
            <div className="show-mode-what">
              {one.cards.map((card) => (
                <div key={card.card_id}>{card.description}</div>
              ))}
              <small>
                {one.lot || one.vendor}
                {one.cards_out.length
                  ? ` · Traded for our ${one.cards_out.map((card) => `${card.description} (${card.serial})`).join(", ")}`
                  : ""}
                {one.cards_out.some((card) => card.was_listed) ? <b> · Marked Listed. Check eBay.</b> : null}
              </small>
            </div>
            <span className="show-mode-paid">
              {one.cards_out.length && !one.price_cents && !one.received_cents
                ? "Trade"
                : formatCents(one.price_cents || one.received_cents)}
              <small>{paidHow(one)}</small>
            </span>
            <button
              className="btn2"
              aria-label={`Undo ${one.cards_out.length ? "trade" : "buy"} ${one.description} from ${one.vendor}`}
              disabled={busy}
              onClick={() => run(() => update(() => undoBuy(show.id, one.client_id)))}
            >
              Undo
            </button>
          </div>
        ))}
      </div>
      {tradeId ? (
        <TradeModal
          v={v}
          atShow={{
            name: show.name,
            hideCosts: sales.hideCosts,
            close: () => setTradeId(null),
            save: saveTrade,
          }}
        />
      ) : null}
    </div>
  );
}
