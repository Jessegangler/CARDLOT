// A card show that is on (#233): enter each buyer's sale, each buy and each trade as it happens, and see all of it in one
// list. "Finish event" counts the cash. Nothing is in the books until the OK after that (BookkeepingPage.tsx).

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { useAction } from "../bookkeeping/useLoad";
import { checkBuy, lotFor } from "../inventory/showMode/buyLogic";
import { BuyPanel } from "../inventory/showMode/BuyPanel";
import { checkSale } from "../inventory/showMode/saleLogic";
import { SellPanel } from "../inventory/showMode/SellPanel";
import { closeShow } from "../inventory/showMode/showModeApi";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import { TotalsBar } from "../inventory/showMode/TotalsBar";
import { WrapUpPanel } from "../inventory/showMode/WrapUpPanel";
import { TradeModal } from "../inventory/trade/TradeModal";
import type { Update } from "./CardShowPage";
import { isStarted, KINDS, type EntryKind } from "./entries";
import { RunningList } from "./RunningList";
import { UnbookedEntries } from "./UnbookedEntries";
import { useEntries } from "./useEntries";

type Panel = "sale" | "buy" | "close";
const TABS: Record<EntryKind, string> = { sale: "Sell", buy: "Buy", trade: "Trade" };
const count = (many: number, one: string, more: string) => `${many} ${many === 1 ? one : more}`;

interface RunningShowProps extends ViewProps {
  show: OpenShow;
  update: Update;
  offline: boolean;
}

export function RunningShow({ v, show, update, offline }: RunningShowProps) {
  const [panel, setPanel] = useState<Panel>(show.has_cash_box ? "sale" : "buy");
  const [trading, setTrading] = useState(false);
  const { busy, error, run, clearError } = useAction();
  const entries = useEntries(show, update);
  const { drafts, waiting } = entries;
  // What is typed or waiting here is on this screen already.
  const ours = [...KINDS.map((kind) => drafts[kind].id), ...waiting.map((entry) => entry.draft.id)];
  const elsewhere = show.drafts.filter((each) => !ours.includes(each.client_id));

  /** A trade has a screen of its own, over this one. */
  const open = (kind: EntryKind) => {
    clearError();
    if (kind === "trade") setTrading(true);
    else setPanel(kind);
  };
  const unfinished = [
    waiting.length > 0 && {
      what: `${count(waiting.length, "entry isn't", "entries aren't")} saved yet.`,
      button: "Try again",
      go: () => waiting.filter((entry) => entry.problem).forEach(entries.tryAgain),
    },
    ...KINDS.filter((kind) => isStarted(kind, drafts)).map((kind) => ({
      what: `A ${kind} is half filled in. Finish it, or clear it.`,
      button: `Go to the ${kind}`,
      go: () => open(kind),
    })),
  ].filter((one) => one !== false);

  return (
    <>
      {offline ? (
        <div role="alert" className="events-offline">
          No connection. {waiting.length ? `${count(waiting.length, "entry", "entries")} waiting to be sent. ` : ""}
          Keep going: it is kept on this device, and sent by itself when the connection is back.
        </div>
      ) : null}
      <TotalsBar show={show} />

      <div className="show-mode-side">
        <div className="show-mode-tabs">
          {KINDS.map((kind) => (
            <button
              key={kind}
              className={panel === kind ? "btn show-mode-big" : "btn2 show-mode-big"}
              onClick={() => open(kind)}
            >
              {TABS[kind]}
            </button>
          ))}
          <button
            className={panel === "close" ? "btn show-mode-big" : "btn2 show-mode-big"}
            onClick={() => setPanel("close")}
          >
            Finish event
          </button>
        </div>

        {panel === "sale" ? (
          <SellPanel
            draft={drafts.sale}
            setDraft={(part) => entries.change("sale", part)}
            onTheirWay={waiting.flatMap((entry) => (entry.kind === "sale" ? entry.draft : []))}
            hideCosts={entries.hideCosts}
            setHideCosts={entries.setHideCosts}
            onSell={() => (checkSale(drafts.sale).problem ? undefined : entries.finish("sale"))}
          />
        ) : null}

        {panel === "buy" ? (
          <BuyPanel
            draft={drafts.buy}
            setDraft={(part) => entries.change("buy", part)}
            suggestedLot={lotFor(show, drafts.buy.vendor)}
            busy={false}
            onBook={() => (checkBuy(drafts.buy).problem ? undefined : entries.finish("buy"))}
          />
        ) : null}

        {panel !== "close" && isStarted(panel, drafts) ? (
          <button className="btn2" onClick={() => entries.clear(panel)}>
            Clear this {panel}
          </button>
        ) : null}

        {panel === "close" ? (
          <>
            {elsewhere.length ? (
              <div role="status">
                {count(elsewhere.length, "entry is", "entries are")} still half typed on another device. You can finish
                without {elsewhere.length === 1 ? "it" : "them"}.
              </div>
            ) : null}
            <WrapUpPanel
              expectedCents={show.has_cash_box ? show.expected_cash_cents : null}
              unfinished={unfinished}
              busy={busy}
              onClose={(countedCents) => void run(() => update(() => closeShow(show.id, countedCents)))}
            />
          </>
        ) : null}

        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
      <div className="show-mode-side">
        <UnbookedEntries entries={entries} elsewhere={elsewhere} busy={busy} offline={offline} run={run} open={open} />
        <RunningList v={v} show={show} update={update} hideCosts={entries.hideCosts} />
      </div>
      {trading ? (
        <TradeModal
          key={drafts.trade.id}
          v={v}
          atShow={{
            name: show.name,
            hideCosts: entries.hideCosts,
            close: () => setTrading(false),
            save: (vendor, trade) => {
              entries.finish("trade", { vendor, trade });
              setTrading(false);
            },
            start: drafts.trade,
            onTyped: (vendor, trade) => entries.change("trade", { vendor, trade }),
            clear: () => {
              entries.clear("trade");
              setTrading(false);
            },
          }}
        />
      ) : null}
    </>
  );
}
