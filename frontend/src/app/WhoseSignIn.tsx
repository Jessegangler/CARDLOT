// The line under CARDLOT's logo on the sign-in page: the business's own name and logo once its owner puts them there
// (#494), and CARDLOT's own line until then.

import { useEffect, useState } from "react";
import { BlobPicture } from "../lib/BlobPicture";
import { loadSignInLogo, loadSignInPage, type SignInPage } from "../lib/signInPage";

const OUR_LINE = "SPORTS CARDS · HQ";

/** `ask`: this server belongs to one business, so it can say whose sign-in page this is. */
export function WhoseSignIn({ ask }: { ask: boolean }) {
  const [page, setPage] = useState<SignInPage | null>(null);
  const [logo, setLogo] = useState<Blob | null>(null);
  useEffect(() => {
    if (!ask) return;
    // Without an answer our own line stays: nobody needs this to sign in.
    void loadSignInPage()
      .then(async (found) => {
        setPage(found);
        if (found.has_logo) setLogo(await loadSignInLogo());
      })
      .catch(() => undefined);
  }, [ask]);

  return (
    <div style={{ textAlign: "center", font: "700 12px Inter", letterSpacing: ".2em", color: "var(--accent)" }}>
      {logo ? (
        <div className="business-logo">
          <BlobPicture blob={logo} name="Logo" />
        </div>
      ) : null}
      {page?.name || OUR_LINE}
    </div>
  );
}
