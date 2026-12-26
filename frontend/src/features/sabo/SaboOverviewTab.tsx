// Sabo's overview: what Sabo found (SaboSuggestions), then the four jobs, with a count where CARDLOT has one, and a
// label saying plainly what works today (issue 199). Sales takes its label from the eBay connection, so it changes
// by itself.

import { uses } from "../../lib/features";
import type { ReactNode } from "react";
import { can } from "../../lib/whoIsIn";
import { booksApi } from "../bookkeeping/api";
import { useLoad } from "../bookkeeping/useLoad";
import { loadCards } from "../inventory/cards/cardsApi";
import { loadEbayStatus } from "../inventory/saboSeller/saboSellerApi";
import { HOLD_BY_COST, salesToday, TODAY_WORDS, type Today } from "./saboLogic";
import { SaboSuggestions } from "./SaboSuggestions";
import type { SaboTab } from "./SaboView";

interface Props {
  openTab: (tab: SaboTab) => void;
  openBooks: (tab: string) => void;
  goTo: (link: object) => void;
}

export function SaboOverviewTab({ openTab, openBooks, goTo }: Props) {
  const seesBooks = can("see_books");
  const hold = useLoad(() => loadCards({ ...HOLD_BY_COST, limit: 1 }));
  const drafts = useLoad(async () => (seesBooks ? booksApi.payouts("draft") : null));
  const ebay = useLoad(loadEbayStatus);
  const problem = hold.error || drafts.error;

  return (
    <>
      <SaboSuggestions goTo={goTo} openWatches={() => openTab("watches")} canChange={can("list_on_ebay")} />
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px" }}>
        {uses("ebay") ? (
          <>
            <Job
              name="Sales"
              who="Listing · eBay"
              color="#d7263d"
              count={hold.data?.total}
              countLabel={hold.data?.total === 1 ? "card on Hold" : "cards on Hold"}
              action="Check prices"
              onOpen={() => openTab("sell")}
              today={salesToday(ebay.data, ebay.error)}
            >
              Checks cards on Hold against our own sales away from eBay and says which are worth selling. You list each
              one with a click.
            </Job>
            <Job
              name="Acquisitions"
              who="Buying"
              color="#1f4fd1"
              action="Open the buy check"
              onOpen={() => openTab("buy")}
              today={{
                works: "part",
                text: "The buy check works. Finding auctions waits for eBay's written yes (#153).",
              }}
            >
              Checks an asking price at the table: buy, counter or pass. Will find eBay auctions ending soon.
            </Job>
          </>
        ) : null}
        {seesBooks ? (
          <Job
            name="Bookkeeping"
            who="The approver approves"
            color="#0e7c86"
            count={drafts.data?.length}
            countLabel={drafts.data?.length === 1 ? "payout to review" : "payouts to review"}
            action="Open payouts"
            onOpen={() => openBooks("payouts")}
            today={{ works: "yes", text: "Payouts are filled in from the payout file, ready for the approver." }}
          >
            Fills in payouts and their cost of goods from the payout file. The approver checks and approves them.
          </Job>
        ) : null}
        <Job
          name="Operations"
          who="Everyone"
          color="#0a1f44"
          action="Open operations"
          onOpen={() => openTab("ops")}
          today={{
            works: "part",
            text: `${uses("todos") ? "Show to-dos, deadlines" : "Deadlines"}, the run sheet, shipping${uses("mileage") ? ", files and mileage" : " and files"} work.`,
          }}
        >
          {uses("todos") ? "Drafts show to-dos, lists" : "Lists"} deadlines and watches what still has to ship. Company
          files{uses("mileage") ? " and the mileage log" : ""} are there too.
        </Job>
      </div>
      <div className="card" style={{ display: "grid", gap: "10px" }}>
        <b>How Sabo works</b>
        <div style={{ fontSize: "13px", lineHeight: "1.6", color: "var(--muted2)" }}>
          Sabo drafts, a partner decides. Nothing is listed, bought, posted or sent on its own. Only the approver
          approves, reverses and locks the books.
        </div>
      </div>
    </>
  );
}

interface JobProps {
  name: string;
  who: string;
  color: string;
  /** Leave out where there is nothing to count yet. */
  count?: number | null;
  countLabel?: string;
  action: string;
  onOpen: () => void;
  /** What works today, in plain words, with a colour: works, partly, or not yet. */
  today: Today;
  children: ReactNode;
}

function Job({ name, who, color, count, countLabel, action, onOpen, today, children }: JobProps) {
  return (
    <div className="pil" style={{ borderTop: `4px solid ${color}` }}>
      <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
        <span className="pilL" style={{ background: color }}>
          {name[0]}
        </span>
        <div>
          <div style={{ fontWeight: "700", fontSize: "15px" }}>{name}</div>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>{who}</div>
        </div>
      </div>
      <div className={`sabo-today sabo-today-${today.works}`}>
        <b>{TODAY_WORDS[today.works]}.</b> {today.text}
      </div>
      {typeof count === "number" ? (
        <div style={{ font: "400 38px 'Bebas Neue', Impact, sans-serif", lineHeight: "1", color: "var(--ink)" }}>
          {count} <span style={{ font: "500 13px Inter", color: "var(--muted)" }}>{countLabel}</span>
        </div>
      ) : null}
      <div style={{ fontSize: "13px", color: "var(--muted2)", minHeight: "38px" }}>{children}</div>
      <button className="btn" onClick={onOpen} style={{ justifySelf: "start" }}>
        {action}
      </button>
    </div>
  );
}
