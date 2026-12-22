// Buy check: at a show table, whether their price is a good one. Waits for sold prices and the card scanner.
/* BACKEND (Buy check): POST /sabo/buy-check { photo | text, ask } -> { match, comps, market, maxBuy, verdict }.
   maxBuy = market x (1 - 0.15 fees - 0.30 margin) - $0.75 supplies.
   Verdict: ask <= maxBuy BUY, ask <= maxBuy x 1.3 COUNTER at maxBuy, else PASS. "Bought it" writes a draft row to a
   show lot, not to the books. */

import { NotConnected } from "../../lib/NotConnected";

export function BuyCheckTab() {
  return (
    <div className="sbSec">
      <div className="sbWhat">
        Tell Sabo the card and what they are asking. She will say buy, pass, or what to offer instead.
      </div>
      <NotConnected
        what="Buy, counter or pass will show here for any card."
        connection="eBay sold prices, and the card scanner"
      />
    </div>
  );
}
