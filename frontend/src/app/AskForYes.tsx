// "Ask for a yes" (#583). It opens by itself when the server refuses something that someone else can say yes to
// (lib/apiClient.ts), over whatever is on the screen. What they typed stays there, to send again after the yes.

import { useEffect, useState } from "react";
import { useAction } from "../features/bookkeeping/useLoad";
import { formatCents } from "../features/inventory/purchase/purchaseLogic";
import { askBelowLowest } from "../features/inventory/sale/belowLowestApi";
import { onNeedsYes, type NeedsYes } from "../lib/apiClient";
import { Overlay } from "../lib/Overlay";
import { useEscapeToClose } from "../lib/useEscape";

/** It can open from inside any window, and those of Bookkeeping lie over the others. */
const ABOVE_EVERY_WINDOW = 101;

interface Open {
  ask: NeedsYes;
  reason: string;
}

export function AskForYes() {
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    onNeedsYes((ask, reason) => setOpen({ ask, reason }));
    return () => onNeedsYes(null);
  }, []);
  if (!open) return null;
  return (
    <div style={{ position: "relative", zIndex: ABOVE_EVERY_WINDOW }}>
      <Question key={`${open.ask.card_id} ${open.ask.price_cents}`} {...open} close={() => setOpen(null)} />
    </div>
  );
}

function Question({ ask, reason, close }: Open & { close: () => void }) {
  const [isAsked, setIsAsked] = useState(false);
  const { busy, error, run } = useAction();
  useEscapeToClose(close);
  return (
    <Overlay label="Ask for a yes">
      <div className="card" style={{ display: "grid", gap: "14px", width: "min(100%, 420px)" }}>
        <h2 className="h2">{isAsked ? "Asked" : "Ask for a yes?"}</h2>
        <div role="status" style={{ fontSize: "14px" }}>
          {isAsked
            ? "Nothing is sold yet. The bell tells you the answer. After a yes, save the sale again."
            : `${reason} The price is ${formatCents(ask.price_cents)}, before sales tax.`}
        </div>
        {error ? (
          <div role="alert" style={{ color: "var(--danger)", fontSize: "14px" }}>
            {error}
          </div>
        ) : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {isAsked ? null : (
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(
                  () => askBelowLowest(ask),
                  () => setIsAsked(true),
                )
              }
            >
              Ask
            </button>
          )}
          <button className="btn2" onClick={close}>
            {isAsked ? "Close" : "Not now"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
