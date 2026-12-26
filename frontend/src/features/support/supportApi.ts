// Letting CARDLOT support look inside for 24 hours (backend/cardlot/routes/support.py).

import { useEffect, useState } from "react";
import { deleteJson, getJson, postJson } from "../../lib/apiClient";
import { serverTime } from "../../lib/serverTime";

export interface Support {
  /** On your own computer there is no support to let in. */
  can_be_let_in: boolean;
  until: string | null;
  /** The one who is signed in is support. */
  is_support: boolean;
}

const CHANGED = "cardlot-support";
const LOOK_AGAIN_MS = 60_000;

const tell = (support: Support) => {
  window.dispatchEvent(new CustomEvent<Support>(CHANGED, { detail: support }));
};

export const letSupportIn = async () => tell(await postJson<Support>("/api/support", {}));
export const stopSupport = async () => tell(await deleteJson<Support>("/api/support"));

/** Null until the server has said. It looks again every minute, because the owner may let support in on another
 * computer, and it ends by itself. */
export function useSupport(): Support | null {
  const [support, setSupport] = useState<Support | null>(null);
  const looksAgain = support?.can_be_let_in ?? false;

  useEffect(() => {
    let current = true;
    const look = () => {
      getJson<Support>("/api/support").then(
        (said) => current && setSupport(said),
        () => {}, // as it was: the page itself says when CARDLOT doesn't answer
      );
    };
    const heard = (event: Event) => setSupport((event as CustomEvent<Support>).detail);
    if (!looksAgain) look();
    const timer = looksAgain ? setInterval(look, LOOK_AGAIN_MS) : undefined;
    window.addEventListener(CHANGED, heard);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener(CHANGED, heard);
    };
  }, [looksAgain]);

  return support;
}

/** "Sun, Dec 27, 3:05 PM" */
export const untilWhen = (stamp: string) =>
  serverTime(stamp).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
