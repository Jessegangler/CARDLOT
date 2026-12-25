// The lots that were split, joined or renamed, with an Undo for each.

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction, type Loaded } from "../../bookkeeping/useLoad";
import { undoLotChange, type LotChange } from "./lotChangesApi";
import { describeChange } from "./lotChangeLogic";

export function LotChanges({ loaded, onUndone }: { loaded: Loaded<LotChange[]>; onUndone: (message: string) => void }) {
  const [asking, setAsking] = useState<number | null>(null);
  const { busy, error, run } = useAction();
  const problem = error || loaded.error;
  if (!loaded.data?.length && !problem) return null;
  return (
    <section className="card">
      <div className="lbl">Split, joined and renamed</div>
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      <table className="purchase-lines">
        <tbody>
          {(loaded.data ?? []).map((change) => (
            <tr key={change.id}>
              <td className="memo">{change.created_at.slice(0, 10)}</td>
              <td className="low-value-move">{describeChange(change)}</td>
              <td className="amount">
                {asking === change.id ? (
                  <>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => undoLotChange(change.id),
                          () => onUndone("Undone. The lots are as before."),
                        )
                      }
                    >
                      Yes, undo
                    </button>{" "}
                    <button className="btn2" onClick={() => setAsking(null)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button
                    hidden={!can("bulk_change")}
                    className="btn2"
                    aria-label={`Undo ${describeChange(change)}`}
                    onClick={() => setAsking(change.id)}
                  >
                    Undo
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
