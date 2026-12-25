// Settings › My business: the box a card goes to after Whatnot showings with no bids (#494). Only someone who may
// change the business settings sees it.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadBundleBox, saveBundleBox, type BundleBox } from "./businessApi";

// As long, and as many, as backend/cardlot/services/whatnot.py takes.
const NAME_LENGTH = 40;
const MOST_SHOWINGS = 20;

export function BundleBoxCard({ say }: { say: (text: string) => void }) {
  const saved = useLoad(loadBundleBox);
  const saving = useAction();
  /** The box as it is being changed, or null while it is as saved. */
  const [changed, setChanged] = useState<BundleBox | null>(null);
  const box = changed ?? saved.data;
  const problem = saving.error || saved.error;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!box) return;
    void saving.run(async () => {
      await saveBundleBox(box);
      setChanged(null);
      say("Bundle box saved.");
    }, saved.reload);
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Whatnot cards with no bids</b>
      {box ? (
        <>
          <label>
            Showings with no bids before a card goes in the box (0 for no box)
            <br />
            <input
              type="number"
              min="0"
              max={MOST_SHOWINGS}
              required
              value={box.after_showings}
              onChange={(e) => setChanged({ ...box, after_showings: Number(e.target.value) })}
            />
          </label>
          <label>
            Name of the box (cards already in it move to the new name)
            <br />
            <input
              required
              maxLength={NAME_LENGTH}
              value={box.name}
              onChange={(e) => setChanged({ ...box, name: e.target.value })}
            />
          </label>
          <div>
            <button className="btn" disabled={!changed || saving.busy}>
              Save the box
            </button>
          </div>
        </>
      ) : null}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </form>
  );
}
