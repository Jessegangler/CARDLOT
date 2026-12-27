// Settings › My business: the business's name and logo on the sign-in page (#494). Only someone who may change the
// business settings sees it, and not on a server with several businesses: they share one sign-in page.

import { loadSignInPage, saveSignInPage } from "../../lib/signInPage";
import { useSignInByEmail } from "../../lib/useSignInByEmail";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import type { Business } from "./businessApi";

interface OnSignInPageProps {
  business: Business;
  say: (text: string) => void;
}

export function OnSignInPage(props: OnSignInPageProps) {
  return useSignInByEmail() === false ? <Choice {...props} /> : null;
}

function Choice({ business, say }: OnSignInPageProps) {
  const page = useLoad(loadSignInPage);
  const saving = useAction();
  // The server leaves the legal name out too (services/sign_in_page.py).
  const isLegalName = business.display_name.toLowerCase() === business.legal_name.toLowerCase();
  const problem = saving.error || page.error;
  const save = (shown: boolean) =>
    saving.run(async () => {
      await saveSignInPage(shown);
      say(shown ? "The sign-in page is yours now." : "The sign-in page is CARDLOT's again.");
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
      <div className="set-about">
        {isLegalName
          ? "Only your logo will show: your legal name stays off this page. To show a name, type another one under “Name to show” above."
          : `The name that will show is “${business.display_name}”.`}{" "}
        Everyone who can open the sign-in page sees it, also without a login.
      </div>
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}
