// A card show that is on (#233): book each buyer's sale, each buy and each trade as it happens, and see all of it in one
// list. "Finish event" counts the cash and leaves only the difference to book.

import { useEffect, useState } from "react";
import type { ViewProps } from "../../app/types";
import { ApiError } from "../../lib/apiClient";
import { useAction } from "../bookkeeping/useLoad";
import { putInLot } from "../inventory/cards/cardsApi";
import {
  buyToSend,
  checkBuy,
  emptyBuy,
  isTyped,
  keepBuy,
  keptBuy,
  type BuyDraft,
} from "../inventory/showMode/buyLogic";
import { BuyPanel } from "../inventory/showMode/BuyPanel";
import { SellPanel } from "../inventory/showMode/SellPanel";
import { bookBuy, bookTrade, closeShow } from "../inventory/showMode/showModeApi";
import { hasSaved, newClientId, type OpenShow } from "../inventory/showMode/showModeLogic";
import { TotalsBar } from "../inventory/showMode/TotalsBar";
import { useSales } from "../inventory/showMode/useSales";
import { vendorLot } from "../inventory/showMode/vendorLot";
import { WrapUpPanel } from "../inventory/showMode/WrapUpPanel";
import { tradedCards } from "../inventory/trade/tradeApi";
import type { TradeInput } from "../inventory/trade/tradeLogic";
import { TradeModal } from "../inventory/trade/TradeModal";
import type { Update } from "./CardShowPage";
import { RunningList } from "./RunningList";
import { WaitingSales } from "./WaitingSales";

type Panel = "sell" | "buy" | "close";
const TABS = { sell: "Sell", buy: "Buy", trade: "Trade" };

interface RunningShowProps extends ViewProps {
  show: OpenShow;
  update: Update;
  look: () => Promise<void>;
}

export function RunningShow({ v, show, update, look }: RunningShowProps) {
  const [panel, setPanel] = useState<Panel>("sell");
  const [buy, setBuy] = useState(() => keptBuy(show.id));
  useEffect(() => keepBuy(show.id, buy), [show.id, buy]);
  // The id of the trade being typed, so sending it twice books it once. Null while the trade screen is closed.
  const [tradeId, setTradeId] = useState<string | null>(null);
  const { busy, error, run, clearError } = useAction();
  const sales = useSales(show, update);

  // The buy was saved although its answer got lost.
  if (hasSaved(show, buy.id) && !busy) {
    setBuy(emptyBuy(buy.vendor));
    clearError();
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

  /** Books what came from a vendor, together with what came from them before (vendorLot.ts). */
  const bookFrom = async (typed: string, count: number, book: (vendor: string, lot: string) => Promise<OpenShow>) => {
    const { vendor, lot, loose } = await vendorLot(show, typed, count);
    await update(() => book(vendor, lot));
    return { lot, loose };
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
    void run(async () => {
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
    <>
      <TotalsBar show={show} />

      <div className="show-mode-side">
        <div className="show-mode-tabs">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((each) => (
            <button
              key={each}
              className={panel === each ? "btn show-mode-big" : "btn2 show-mode-big"}
              onClick={() => {
                clearError();
                // A trade has a screen of its own, over this one.
                if (each === "trade") setTradeId(newClientId());
                else setPanel(each);
              }}
            >
              {TABS[each]}
            </button>
          ))}
          <button
            className={panel === "close" ? "btn show-mode-big" : "btn2 show-mode-big"}
            onClick={() => setPanel("close")}
          >
            Finish event
          </button>
        </div>

        {panel === "sell" ? (
          <SellPanel
            draft={sales.draft}
            setDraft={sales.setDraft}
            onTheirWay={sales.waiting.map((sale) => sale.draft)}
            hideCosts={sales.hideCosts}
            setHideCosts={sales.setHideCosts}
            onSell={sales.sell}
          />
        ) : null}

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
            onClose={(countedCents) => void run(() => update(() => closeShow(show.id, countedCents)))}
          />
        ) : null}

        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
      <div className="show-mode-side">
        <WaitingSales sales={sales} busy={busy} run={run} onFix={() => setPanel("sell")} />
        <RunningList v={v} show={show} update={update} hideCosts={sales.hideCosts} />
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
    </>
  );
}
