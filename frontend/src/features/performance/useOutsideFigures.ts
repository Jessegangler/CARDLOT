import { usesChannel } from "../../lib/features";
import { useEffect } from "react";
import { can } from "../../lib/whoIsIn";
import { useLoad, type Loaded } from "../bookkeeping/useLoad";
import { loadOutsideFigures, type OutsideFigures, type OutsideSourceKey } from "./performanceApi";

/** How often an open page asks again. The server keeps a figure for 15 minutes (eBay's for 6 hours, #275), and answers
 * from what it kept, so asking often costs nothing. */
const REFRESH_MS = 5 * 60 * 1000;

/** What eBay, Whatnot or YouTube counts, kept up to date while the page is open. */
export function useOutsideFigures(source: OutsideSourceKey): Loaded<OutsideFigures | null> {
  const loaded = useLoad(async () => (can("see_cost") && usesChannel(source) ? loadOutsideFigures(source) : null));
  const { reload } = loaded;
  useEffect(() => {
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return loaded;
}
