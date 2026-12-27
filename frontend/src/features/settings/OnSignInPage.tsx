// Settings › My business: the business's name and logo on the sign-in page (#494). Only someone who may change the
// business settings sees it, and not on a server with several businesses: they share one sign-in page.

import { loadSignInPage, saveSignInPage } from "../../lib/signInPage";
import { useSignInByEmail } from "../../lib/useSignInByEmail";
import { useAction, useLoad } from "../bookkeeping/useLoad";

export function OnSignInPage({ say }: { say: (text: string) => void }) {
  return useSignInByEmail() === false ? <Choice say={say} /> : null;
}

function Choice({ say }: { say: (text: string) => void }) {
  const page = useLoad(loadSignInPage);
  const saving = useAction();
  const problem = saving.error || page.error;
  const save = (shown: boolean) =>
    saving.run(async () => {
      await saveSignInPage(shown);
      say(shown ? "Your name and logo are on the sign-in page." : "The sign-in page is CARDLOT's again.");
    }, page.reload);

  return (
    <section className="card set-card">
      <b>Sign-in page</b>
      {page.data ? (
        <label>
          <input
            type="checkbox"
            checked={page.data.shows_business}
            disabled={saving.busy}
            onChange={(event) => void save(event.target.checked)}
          />{" "}
          Show our name and logo
        </label>
      ) : null}
      <div className="set-about">Everyone who can open the sign-in page sees them, also without a login.</div>
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}
