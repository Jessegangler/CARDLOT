import { useAction } from "../bookkeeping/useLoad";
import { letSupportIn, untilWhen, useSupport } from "./supportApi";

/** Settings › Users, for the owner. Not on your own computer: whoever runs CARDLOT there is you. */
export function LetSupportIn() {
  const support = useSupport();
  const letIn = useAction();
  if (!support?.can_be_let_in) return null;
  return (
    <section className="card set-card">
      <div>
        <b>Let CARDLOT support look</b>
        <div className="set-about">
          When you asked for help, support can look at the same pages as you for 24 hours, your books included. They
          can&apos;t change or download anything. Everyone sees a line at the top of each page while it lasts, and it is
          in your History. Nobody at CARDLOT can look without this.
        </div>
      </div>
      <button className="btn2" disabled={letIn.busy} onClick={() => letIn.run(letSupportIn)}>
        {support.until ? "Make it 24 hours from now" : "Let CARDLOT support in for 24 hours"}
      </button>
      {support.until ? (
        <div className="set-about" role="status">
          Support can look until {untilWhen(support.until)}. Stop it at the top of this page.
        </div>
      ) : null}
      {letIn.error ? (
        <div className="set-error" role="alert">
          {letIn.error}
        </div>
      ) : null}
    </section>
  );
}
