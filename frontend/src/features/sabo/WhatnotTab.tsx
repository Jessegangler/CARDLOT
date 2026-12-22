// Whatnot: nothing is listed from CARDLOT yet, so this says how to do it by hand.
/* BACKEND (Whatnot): its seller API was a closed beta, so confirm access before any work. The fallback is a file in
   Whatnot's bulk upload format. */

import { NotConnected } from "../../lib/NotConnected";

export function WhatnotTab() {
  return (
    <div className="sbSec">
      <div className="sbWhat">
        For now, list on Whatnot by hand in the Whatnot app. Then open the card and set it to Listed, with Assigned to:
        Whatnot, so inventory and the books stay right.
      </div>
      <NotConnected what="Listing cards on Whatnot will happen here." connection="Whatnot, its seller API" />
    </div>
  );
}
