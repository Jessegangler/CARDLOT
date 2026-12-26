import { useEffect, useState } from "react";
import { PaperPage } from "../features/papers/PaperPage";
import { paperInAddress } from "../features/papers/papersApi";
import { cameBackFromEbay } from "../features/sabo/ebayReturn";
import { EbayComesBack } from "../features/sabo/EbayComesBack";
import { AppView } from "./AppView";
import { useAppLogic } from "./useAppLogic";

/** The terms and the other papers are pages of their own, which open without signing in. So is the one eBay sends people
 * back to. */
export function App() {
  const [paper, setPaper] = useState(() => paperInAddress(window.location.hash));
  useEffect(() => {
    const follow = () => setPaper(paperInAddress(window.location.hash));
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  if (cameBackFromEbay) return <EbayComesBack address={cameBackFromEbay} />;
  return paper ? <PaperPage paperKey={paper.key} version={paper.version} /> : <Cardlot />;
}

function Cardlot() {
  const v = useAppLogic();
  return <AppView v={v} />;
}
