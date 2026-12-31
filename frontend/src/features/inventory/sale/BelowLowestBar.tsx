/**
 * The bar on every page for whoever may sell below the lowest price, while someone asks them for a yes (#583). A yes
 * sells nothing: the one who asked saves the sale again.
 */

import { useEffect } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../purchase/purchaseLogic";
import { answerBelowLowest, loadBelowLowest, type BelowLowestRequest } from "./belowLowestApi";
import "./belowLowest.css";

const LOOK_AGAIN_MS = 15_000;

export function BelowLowestBar() {
  const { data, reload } = useLoad(loadBelowLowest);
  useEffect(() => {
    const timer = setInterval(() => document.hidden || reload(), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [reload]);

  if (!data?.length) return null;
  return (
    <section className="below-lowest" role="status" aria-label="Asks for your yes">
      {data.map((request) => (
        <OneRequest key={request.id} request={request} reload={reload} />
      ))}
    </section>
  );
}

function OneRequest({ request, reload }: { request: BelowLowestRequest; reload: () => void }) {
  const { busy, error, run } = useAction();
  const say = (answer: "yes" | "no") => void run(() => answerBelowLowest(request.id, answer), reload);
  return (
    <div className="below-lowest-one">
      <span>
        <b>{request.asked_by}</b> asks to sell {request.serial} {request.description} for{" "}
        <b>{formatCents(request.price_cents)}</b>. Its lowest price is {formatCents(request.lowest_price_cents)}.
      </span>
      <button className="btn" disabled={busy} onClick={() => say("yes")}>
        Yes
      </button>
      <button className="btn2" disabled={busy} onClick={() => say("no")}>
        No
      </button>
      {error ? <span role="alert">{error}</span> : null}
    </div>
  );
}
