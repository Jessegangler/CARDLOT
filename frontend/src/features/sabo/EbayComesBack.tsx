// The page eBay sends people back to after they signed in there (#444). The tab they came from goes on by itself.

import { useEffect, useState } from "react";
import { finishEbaySignIn } from "../inventory/saboSeller/saboSellerApi";
import { sayConnected } from "./ebayReturn";

const CONNECTED = "eBay is connected. You can close this tab and go on in the one you came from.";
const SAID_NO = "You didn't give CARDLOT permission on eBay's page, so nothing was connected.";

let finishing: Promise<string> | null = null;

/** Only once, also when React draws the page twice: eBay's code doesn't work a second time. */
function finish(address: string): Promise<string> {
  const { searchParams } = new URL(address);
  if (!searchParams.has("code") && searchParams.get("error") !== "invalid_scope") return Promise.resolve(SAID_NO);
  finishing ??= finishEbaySignIn(address).then(
    () => {
      sayConnected();
      return CONNECTED;
    },
    (problem) => (problem instanceof Error ? problem.message : "That did not work. Connect eBay again."),
  );
  return finishing;
}

export function EbayComesBack({ address }: { address: string }) {
  const [says, setSays] = useState("Connecting eBay…");
  useEffect(() => {
    finish(address).then(setSays);
  }, [address]);
  return (
    <main className="th-light fits-phone" style={{ minHeight: "100vh", padding: "48px 16px" }}>
      <div className="card" role="status" style={{ maxWidth: 480, margin: "0 auto", padding: 24 }}>
        <h1 className="h2">eBay</h1>
        <p>{says}</p>
        <a href="/">Open CARDLOT</a>
      </div>
    </main>
  );
}
