// Sabo's Operations: show to-dos and deadlines from the calendar, the run sheet from inventory, and what still has to ship.
/* BACKEND (deadlines): calendar and paper dates show (Deadlines.tsx). Left: the oldest ended month that isn't locked
   needs a read of the locked months, and the year-end package has no date of its own. */

import { uses } from "../../lib/features";
import { useState, type ReactNode } from "react";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { inMenu } from "../../lib/access";
import { can } from "../../lib/whoIsIn";
import { Deadlines } from "./Deadlines";
import { useLoad } from "../bookkeeping/useLoad";
import { costLabel } from "../inventory/cards/cardTableLogic";
import { loadCards } from "../inventory/cards/cardsApi";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { holdFirst } from "./saboLogic";
import { ShippingWatch } from "./ShippingWatch";
import { EbayAutoEndSwitch } from "./EbayAutoEndSwitch";
import { EbayConnection } from "./EbayConnection";
import { loadEbayHealth } from "./ebayHealthApi";
import { ListAgain } from "./ListAgain";
import { MatchListings } from "./MatchListings";
import { ShowDayTodos } from "./ShowDayTodos";
import { StillLiveOnEbay } from "./StillLiveOnEbay";
import { loadStillLive } from "./stillLiveApi";
import { loadTablePrices, saleWords, type TablePrice } from "./tablePricesApi";

const ROWS_PER_STEP = 25;

interface Props {
  openOperations: (tab: "miles" | "docs") => void;
  /** Home reads the to-dos at sign-in, so it has to be told to read them again. */
  refreshTodos: () => void;
}

export function SaboOperationsTab({ openOperations, refreshTodos }: Props) {
  return (
    <>
      <StillLiveSection />
      {uses("ebay") && can("list_on_ebay") ? (
        <Section
          title="Match your eBay listings"
          about="Tells CARDLOT which card each listing you already have on eBay is, so a sale there takes the right card."
        >
          <MatchListings />
        </Section>
      ) : null}
      {uses("in_person") ? (
        <Section
          title="Show day planner"
          about={
            uses("todos")
              ? "Everyone's to-dos for a show, and the cards to bring to the table."
              : "The cards to bring to the table."
          }
        >
          {uses("todos") ? <ShowDayTodos canChange={can("team")} onTodosAdded={refreshTodos} /> : null}
          <RunSheet />
        </Section>
      ) : null}
      <Section title="Shipping watch" about="Sold cards that still have to go in the mail, oldest first.">
        <ShippingWatch canChange={can("sell")} />
      </Section>
      <Section title="Deadlines" about="Tax, renewals and other dates from the calendar, with a checklist for each.">
        <Deadlines canChange={can("team") && uses("todos")} onTodosAdded={refreshTodos} />
      </Section>
      <Section
        title={uses("mileage") ? "Files and mileage" : "Files"}
        about={
          uses("mileage")
            ? "Company files and the mileage log live in Operations."
            : "Company files live in Operations."
        }
      >
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {inMenu("ops", "miles") ? (
            <button className="btn" onClick={() => openOperations("miles")}>
              Open the mileage log
            </button>
          ) : null}
          <button className="btn2" hidden={!inMenu("ops", "docs")} onClick={() => openOperations("docs")}>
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

/** With eBay turned off (#492), only while a card can still sell there with nobody to stop it: one that left us and may
 * still be live, or a card that is listed while the connection to eBay doesn't work. */
function StillLiveSection() {
  const isNeeded = useLoad(async () => {
    if (uses("ebay")) return true;
    const [stillLive, health] = await Promise.all([loadStillLive(), loadEbayHealth()]);
    return Boolean(stillLive.length || health.problem || health.at_risk.length);
  });
  if (!uses("ebay") && !isNeeded.data && !isNeeded.error) return null;
  return (
    <Section title="Still live on eBay" about="Cards sold, traded or taken off while they were listed on eBay.">
      <EbayConnection />
      <EbayAutoEndSwitch />
      <StillLiveOnEbay />
      <ListAgain />
    </Section>
  );
}

function RunSheet() {
  const seesCost = can("see_cost");
  const [limit, setLimit] = useState(ROWS_PER_STEP);
  const cards = useLoad(() => loadCards({ ...holdFirst(), limit }), String(limit));
  useCardSaved(cards.reload);
  const rows = cards.data?.items ?? [];
  const total = cards.data?.total ?? rows.length;
  const ids = rows.map((card) => card.id);
  const prices = useLoad(async () => (seesCost && ids.length ? loadTablePrices(ids) : null), JSON.stringify(rows));
  return (
    <div className="card" style={{ padding: "0", overflow: "auto" }}>
      <div style={{ padding: "12px 14px" }} className="lbl">
        Run sheet: cards on Hold{total ? ` (${total})` : ""}
      </div>
      {cards.error || prices.error ? (
        <div role="alert" className="purchase-error">
          {cards.error || prices.error}
        </div>
      ) : null}
      {rows.length && seesCost ? (
        <p className="sbWhat" style={{ padding: "0 14px" }}>
          Ask goes by what we sold the same card for away from eBay in the last 180 days. The lowest price leaves us 20%
          of it. Both are before sales tax, and you decide.
        </p>
      ) : null}
      {cards.data && rows.length === 0 ? <p style={{ padding: "0 14px" }}>No cards on Hold.</p> : null}
      {rows.length ? (
        <div className="wide-table">
          <table>
            <thead>
              <tr>
                <th>Card</th>
                <th>Location</th>
                {seesCost ? (
                  <>
                    <th>We paid</th>
                    <th>Lowest</th>
                    <th>Ask</th>
                    <th>We sold one for</th>
                  </>
                ) : null}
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
                  {seesCost ? (
                    <>
                      <td style={{ fontWeight: "700", whiteSpace: "nowrap" }}>{costLabel(card, formatCents)}</td>
                      <Prices price={prices.data?.get(card.id)} />
                    </>
                  ) : null}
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

function Prices({ price }: { price: TablePrice | undefined }) {
  const words = (cents: number | null | undefined) => (cents == null ? "—" : formatCents(cents));
  return (
    <>
      <td>{words(price?.lowest_cents)}</td>
      <td style={{ fontWeight: "700" }}>{words(price?.asking_cents)}</td>
      <td style={{ fontSize: "13px" }}>{price?.own_sale ? saleWords(price.own_sale) : "—"}</td>
    </>
  );
}
