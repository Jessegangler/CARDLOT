// Sabo's Operations: show to-dos and deadlines from the calendar, and the run sheet from inventory. Shipping waits.
/* BACKEND (show day planner): still open is a floor and ask price per Hold card for a show. It can't come from
   eBay's data without eBay's written consent. */
/* BACKEND (shipping watch): needs a shipped date on a sale. ship_by comes from the order (eBay handling time). Remind
   Jaren 24 hours before. "Mark shipped" later uploads tracking to eBay (Fulfillment API) and saves shipped_at. */
/* BACKEND (deadlines): calendar and paper dates show (Deadlines.tsx). Left: the oldest ended month that isn't locked
   needs a read of the locked months, and the year-end package has no date of its own. */

import { useState, type ReactNode } from "react";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { NotConnected } from "../../lib/NotConnected";
import { Deadlines } from "./Deadlines";
import { useLoad } from "../bookkeeping/useLoad";
import { costLabel } from "../inventory/cards/cardTableLogic";
import { loadCards } from "../inventory/cards/cardsApi";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { HOLD_BY_COST } from "./saboLogic";
import { EbayAutoEndSwitch } from "./EbayAutoEndSwitch";
import { EbayConnection } from "./EbayConnection";
import { ListAgain } from "./ListAgain";
import { ShowDayTodos } from "./ShowDayTodos";
import { StillLiveOnEbay } from "./StillLiveOnEbay";

const ROWS_PER_STEP = 25;

interface Props {
  openOperations: (tab: "miles" | "docs") => void;
  canChange: boolean;
  /** Home reads the to-dos at sign-in, so it has to be told to read them again. */
  refreshTodos: () => void;
}

export function SaboOperationsTab({ openOperations, canChange, refreshTodos }: Props) {
  return (
    <>
      <Section title="Still live on eBay" about="Cards sold, traded or taken off while they were listed on eBay.">
        <EbayConnection />
        <EbayAutoEndSwitch />
        <StillLiveOnEbay />
        <ListAgain />
      </Section>
      <Section title="Show day planner" about="Everyone's to-dos for a show, and the cards to bring to the table.">
        <ShowDayTodos canChange={canChange} onTodosAdded={refreshTodos} />
        <NotConnected
          kind="build"
          what="The asking and lowest price per card for a show will be drafted here."
          plan={153}
        />
        <RunSheet />
      </Section>
      <Section title="Shipping watch" about="Every sold card until it ships, with a reminder before it is late.">
        <NotConnected kind="build" what="Sold cards that still have to ship will show here." plan={153} />
      </Section>
      <Section title="Deadlines" about="Tax, renewals and other dates from the calendar, with a checklist for each.">
        <Deadlines canChange={canChange} onTodosAdded={refreshTodos} />
      </Section>
      <Section title="Files and mileage" about="Company files and the mileage log live in Operations.">
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button className="btn" onClick={() => openOperations("miles")}>
            Open the mileage log
          </button>
          <button className="btn2" onClick={() => openOperations("docs")}>
            Open company files
          </button>
        </div>
      </Section>
    </>
  );
}

function Section({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section className="sbSec" aria-label={title} style={{ marginBottom: "10px" }}>
      <div>
        <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
          {title}
        </h2>
        <div className="sbWhat">{about}</div>
      </div>
      {children}
    </section>
  );
}

function RunSheet() {
  const [limit, setLimit] = useState(ROWS_PER_STEP);
  const cards = useLoad(() => loadCards({ ...HOLD_BY_COST, limit }), String(limit));
  useCardSaved(cards.reload);
  const rows = cards.data?.items ?? [];
  const total = cards.data?.total ?? rows.length;
  return (
    <div className="card" style={{ padding: "0", overflow: "auto" }}>
      <div style={{ padding: "12px 14px" }} className="lbl">
        Run sheet: cards on Hold{total ? ` (${total})` : ""}
      </div>
      {cards.error ? (
        <div role="alert" className="purchase-error">
          {cards.error}
        </div>
      ) : null}
      {cards.data && rows.length === 0 ? <p style={{ padding: "0 14px" }}>No cards on Hold.</p> : null}
      {rows.length ? (
        <div className="wide-table">
          <table>
            <thead>
              <tr>
                <th>Card</th>
                <th>Location</th>
                <th>We paid</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((card) => (
                <tr
                  key={card.id}
                  className="tr"
                  {...cardLink({ id: card.id, title: card.description, sport: card.sport })}
                >
                  <td style={{ fontSize: "13px" }}>
                    <span style={{ fontFamily: "monospace", color: "var(--muted)" }}>{card.serial}</span>{" "}
                    {card.description}
                  </td>
                  <td style={{ fontSize: "13px" }}>{card.location || "—"}</td>
                  <td style={{ fontWeight: "700", whiteSpace: "nowrap" }}>{costLabel(card, formatCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {rows.length < total ? (
        <div style={{ padding: "12px 14px" }}>
          <button className="btn2" disabled={cards.loading} onClick={() => setLimit(limit + ROWS_PER_STEP)}>
            Show {Math.min(ROWS_PER_STEP, total - rows.length)} more
          </button>
        </div>
      ) : null}
    </div>
  );
}
