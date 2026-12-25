// DEVELOPMENT TOOLS (#258): Settings › Development, the buttons that only help us build and test CARDLOT. Only the
// approver sees it, in the practice copy; the server refuses the tools anywhere else (backend/cardlot/development/README.md).

import { CardlotVersion } from "../settings/CardlotVersion"; // stays in Settings › Backups when this page goes
import { ClearInventoryButton } from "./ClearInventoryButton";
import "./development.css";

export function DevelopmentTab({ say }: { say: (text: string) => void }) {
  return (
    <>
      <CardlotVersion canUpdate />
      <section className="card set-card">
        <p className="dev-intro">Tools for testing CARDLOT. They are only in the practice copy.</p>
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
