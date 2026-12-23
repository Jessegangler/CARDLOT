// DEVELOPMENT TOOLS (#258): Settings › Development, the buttons that only help us build and test CARDLOT. This whole
// folder goes before go-live (backend/cardlot/development/README.md). Only the approver sees it, and only while
// sign-in is off; the server refuses the tools otherwise too.

import { CardlotVersion } from "../settings/CardlotVersion"; // stays in Settings › Backups when this page goes
import { ClearInventoryButton } from "./ClearInventoryButton";
import "./development.css";

export function DevelopmentTab({ say }: { say: (text: string) => void }) {
  return (
    <>
      <CardlotVersion canUpdate />
      <section className="card set-card">
        <p className="dev-intro">
          Tools for building and testing CARDLOT. This page goes away before we use CARDLOT for real.
        </p>
        <div className="dev-tool">
          <ClearInventoryButton onCleared={say} />
          <p className="set-about">
            Removes every card so you can test an import again. It saves a backup first. Cards already sold in CARDLOT
            stay.
          </p>
        </div>
      </section>
    </>
  );
}

/** The tab in Settings' tab strip, kept here so Settings needs only one line for it. */
export function DevelopmentTabButton({ on, open }: { on: boolean; open: () => void }) {
  return (
    <button role="tab" aria-selected={on} className={on ? "acctTab acctTabOn" : "acctTab"} onClick={open}>
      Development
    </button>
  );
}
