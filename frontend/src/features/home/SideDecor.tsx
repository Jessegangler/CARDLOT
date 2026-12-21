// Pictures for the empty bottom of the home page's side columns: drawn trading cards, a graded slab and a sealed
// hobby pack (art/CardArt.tsx). Still pictures, just for the look. Hidden from screen readers.

import "./home.css";
import { GradedSlab, HobbyPack, TradingCard } from "./art/CardArt";

export function SideDecor({ side }: { side: "left" | "right" }) {
  if (side === "left") {
    return (
      <div className="side-decor side-decor-left" aria-hidden="true">
        <div className="side-art tilt-left">
          <HobbyPack id="deco-pack-left" width={112} />
        </div>
        <div className="side-art tilt-right">
          <TradingCard id="deco-rookie" sport="baseball" finish="blue" stamp="RC" plate="ROOKIE" width={132} />
        </div>
        <div className="side-art tilt-left">
          <TradingCard
            id="deco-numbered"
            sport="basketball"
            finish="red"
            serial="07/99"
            plate="REFRACTOR"
            width={132}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="side-decor side-decor-right" aria-hidden="true">
      <div className="side-art tilt-left">
        <GradedSlab id="deco-slab" width={104} />
      </div>
      <div className="side-art tilt-right">
        <TradingCard id="deco-gold" sport="football" finish="gold" serial="1/1" plate="ONE OF ONE" width={96} />
      </div>
    </div>
  );
}
