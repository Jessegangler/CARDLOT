// What Sabo's seller assistant says while eBay isn't ready to list on. Connecting it is a guide on the Connections page.

import { guideOf } from "../../../lib/connections";
import { goTo } from "../../../lib/goTo";
import { NotConnected } from "../../../lib/NotConnected";
import { can } from "../../../lib/whoIsIn";
import type { EbayStatus } from "./saboSellerApi";

export function EbaySetup({ status }: { status: EbayStatus }) {
  if (!status.connected) {
    return (
      <NotConnected
        kind="connect"
        what="I can list cards once eBay is connected. The price check works without it, from our own sales."
        needs={["ebay"]}
      />
    );
  }
  if (!status.ready_to_list) {
    return (
      <div className="not-connected not-connected-service" role="note">
        <div>
          <b>eBay is connected. One thing is left.</b>
          <div>I can list cards once your shipping, return and payment policies are chosen.</div>
        </div>
        {can("connect") && can("business") ? (
          <div className="not-connected-buttons">
            <button className="btn" onClick={() => goTo(guideOf("ebay"))}>
              Choose policies
            </button>
          </div>
        ) : (
          <span>Ask the owner to choose them.</span>
        )}
      </div>
    );
  }
  return status.environment === "sandbox" ? (
    <div className="saboSeller-setup">
      Test mode: listings go to eBay&apos;s pretend site, and prices are pretend too.
    </div>
  ) : null;
}
