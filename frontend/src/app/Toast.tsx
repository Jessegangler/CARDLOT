// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Short confirmation message at the bottom of the screen.
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "./types";

export function Toast({ v }: ViewProps) {
  return (
    <>
      <div className="toast fadeIn" role="status">
        {v.toast}
      </div>
    </>
  );
}
