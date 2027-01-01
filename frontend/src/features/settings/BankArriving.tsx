// The finish of the bank's guide (#463): the first transactions come in without a click, and this counts them. A bank can
// take a few minutes to send them, so CARDLOT asks again while someone looks.

import { useEffect, useState } from "react";
import { booksApi } from "../bookkeeping/api";
import { loadConnections } from "./connectionsApi";

const ASK_EVERY_MS = 10_000;
const MOST_TIMES = 18; // three minutes; after that the regular check brings them in

export function BankArriving() {
  const [count, setCount] = useState(0);
  const [asked, setAsked] = useState(0);
  const isLooking = asked < MOST_TIMES;

  useEffect(() => {
    if (!isLooking) return;
    let here = true;
    const look = async () => {
      // The first time it is only counted: signing in just asked the bank.
      if (asked > 0) {
        const { connections } = await booksApi.bankConnections();
        await Promise.all(connections.filter((each) => !each.needs_sign_in).map((each) => booksApi.checkBank(each.id)));
      }
      return (await loadConnections()).find((row) => row.key === "bank")?.brought_in ?? 0;
    };
    const timer = setTimeout(
      () =>
        look().then(
          (now) => {
            if (!here) return;
            // The same number twice: the bank has sent everything.
            setAsked(now > 0 && now === count ? MOST_TIMES : asked + 1);
            setCount(now);
          },
          () => here && setAsked(asked + 1),
        ),
      asked ? ASK_EVERY_MS : 0,
    );
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [asked, count, isLooking]);

  const soFar = `${count.toLocaleString("en-US")} ${count === 1 ? "transaction" : "transactions"}`;
  if (isLooking) return <p role="status">Bringing in your transactions… {soFar} so far. You can leave this page.</p>;
  return (
    <p role="status">
      {count ? `✓ ${soFar} came in.` : "The bank hasn't sent any yet. They come in by themselves, often within a day."}
    </p>
  );
}
