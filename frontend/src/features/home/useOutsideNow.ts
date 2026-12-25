import type { Loaded } from "../bookkeeping/useLoad";
import type { OutsideFigures } from "../performance/performanceApi";
import { useOutsideFigures } from "../performance/useOutsideFigures";
import type { OutsideNow } from "./outsideNews";

/** All three outside services for the home page, kept up to date while it is open. */
export function useOutsideNow(): OutsideNow {
  const ebay = useOutsideFigures("ebay");
  const whatnot = useOutsideFigures("whatnot");
  const youtube = useOutsideFigures("youtube");
  return { ebay: figuresOf(ebay), whatnot: figuresOf(whatnot), youtube: figuresOf(youtube) };
}

/** A server that could not be reached reads the same as a service that could not. */
function figuresOf({ data, error }: Loaded<OutsideFigures | null>): OutsideFigures | null {
  return error ? { state: "error", error, figures: {}, show_title: "", show_date: "" } : data;
}
