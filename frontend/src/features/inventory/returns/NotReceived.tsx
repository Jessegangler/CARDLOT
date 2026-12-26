// eBay orders whose buyers say they never arrived (#318), at the top of the lost cards. CARDLOT only reads them: a person
// answers on eBay. Refunded, a card is marked Lost by itself, or listed here when it isn't clear which one it is.

import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { dayLabel } from "../../performance/dateRange";
import { cardLink, useCardSaved } from "../cards/cardLink";
import { loadNotReceived, postNotReceivedDone, type NotReceived } from "./lostCardsApi";

const WHAT: Record<NotReceived["state"], string> = {
  open: "Answer the buyer on eBay in time.",
  waiting: "Closed on eBay. Waiting for the refund, or for the payout with its sale.",
  look: "Refunded. Mark the card that is lost, then press Done.",
};

export function NotReceivedList() {
  const asked = useLoad(loadNotReceived);
  const { busy, error, run } = useAction();
  useCardSaved(asked.reload);
  const { requests = [], problem = "" } = asked.data ?? {};
  return (
    <>
      {requests.map((request) => (
        <div className="returns-sale" key={request.inquiry_id}>
          <div className="returns-item">
            <span className="returns-item-name">
              {request.cards.length
                ? request.cards.map((card) => (
                    <div key={card.id} {...cardLink({ id: card.id, title: card.description })}>
                      <span className="card-table-serial">{card.serial}</span> {card.description}
                    </div>
                  ))
                : "An order CARDLOT doesn't know yet"}
            </span>
            <span className="chip returns-waiting">Buyer says it hasn't arrived</span>
          </div>
          <div className="low-value-intro">
            Order {request.order_id}, since {dayLabel(request.opened_on, true)}. {WHAT[request.state]}
          </div>
          {request.state === "look" && can("bulk_change") ? (
            <div className="returns-buttons">
              <button
                className="btn2"
                disabled={busy}
                onClick={() => run(() => postNotReceivedDone(request.inquiry_id), asked.reload)}
              >
                Done
              </button>
            </div>
          ) : null}
        </div>
      ))}
      {problem ? (
        <div className="low-value-intro">CARDLOT can't see which buyers say a card never arrived: {problem}</div>
      ) : null}
      {asked.error || error ? (
        <div role="alert" className="purchase-error">
          {asked.error || error}
        </div>
      ) : null}
    </>
  );
}
