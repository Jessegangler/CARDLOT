// "Change my Home": which boxes you see and in what order, saved for you on every computer (#439). Not there when the
// owner decides it for your role, nor while you only look at someone else's CARDLOT (#583): that is their Home.

import { useState } from "react";
import { Overlay } from "../../lib/Overlay";
import { useEscape } from "../../lib/useEscape";
import { useScreenSize } from "../../lib/useScreenSize";
import { can, whoIsSeen } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { BoxList } from "./BoxList";
import { kindOf } from "./homeBoxes";
import { resetHome, saveHome, type HomeSettings } from "./homeLayoutApi";

interface ChangeHomeProps {
  /** Null until the server has said. */
  home: HomeSettings | null;
  changed: (home: HomeSettings) => void;
}

export function ChangeHome({ home, changed }: ChangeHomeProps) {
  const [isOpen, setOpen] = useState(false);
  if (!home || home.is_locked || whoIsSeen()) return null;
  return (
    <>
      <button className="btn2 home-change" onClick={() => setOpen(true)}>
        Change my Home
      </button>
      {isOpen ? <ChangeWindow home={home} changed={changed} close={() => setOpen(false)} /> : null}
    </>
  );
}

function ChangeWindow({
  home,
  changed,
  close,
}: {
  home: HomeSettings;
  changed: ChangeHomeProps["changed"];
  close: () => void;
}) {
  const [layout, setLayout] = useState(home.layout);
  const kind = kindOf(useScreenSize());
  const { busy, error, run } = useAction();
  const isChanged = layout !== home.layout;
  // A stray key doesn't throw changes away.
  useEscape(true, () => {
    if (!isChanged) close();
  });
  const save = (send: () => Promise<HomeSettings>) =>
    run(async () => {
      changed(await send());
      close();
    });
  return (
    <Overlay label="Change my Home">
      <div className="card purchase-card home-change-window">
        <div className="purchase-head">
          <h2 className="h2">Change my Home</h2>
          <button className="btn2" onClick={close} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="home-stat-note">
          Untick what you don&apos;t want to see. Drag a line, or use the arrows, to move it.{" "}
          {kind === "desktop" ? "A phone has an order of its own." : "A computer has an order of its own."}
        </p>
        <BoxList layout={layout} kind={kind} may={can} change={setLayout} />
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
        <div className="home-change-buttons">
          <button className="btn" disabled={busy || !isChanged} onClick={() => save(() => saveHome(layout))}>
            Save
          </button>
          <button className="btn2" disabled={busy || !home.is_own} onClick={() => save(resetHome)}>
            Back to standard
          </button>
        </div>
      </div>
    </Overlay>
  );
}
