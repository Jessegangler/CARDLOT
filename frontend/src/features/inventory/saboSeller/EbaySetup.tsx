// What Sabo's seller assistant says while eBay isn't ready to list on. Connecting it is a guide on the Connections page.

import { NotConnected } from "../../../lib/NotConnected";
import type { EbayStatus } from "./saboSellerApi";

export function EbaySetup({ status }: { status: EbayStatus }) {
  if (!status.ready_to_list) {
    return (
      <NotConnected
        kind="connect"
        what={
          status.connected
            ? "Choose your eBay policies there, and I can list cards."
            : "I can list cards once eBay is connected. The price check works without it, from our own sales."
        }
        needs={["ebay"]}
      />
    );
  }
  return status.environment === "sandbox" ? (
    <div className="saboSeller-setup">
      Test mode: listings go to eBay&apos;s pretend site, and prices are pretend too.
    </div>
  ) : null;
}
