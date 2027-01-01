// Signing in to the bank: opens its page (Plaid) in a new tab, then asks the server every few seconds whether the person
// is done there. Used by Bank accounts and by the guide on the Connections page.

import { useEffect, useState } from "react";
import { openServicePage } from "../../lib/openServicePage";
import { booksApi, type BankConnection, type BankLink } from "./api";
import { useAction } from "./useLoad";

const ASK_EVERY_MS = 3000;

export function useBankSignIn(accountId: number, startDate: string, onConnected: (bank: BankConnection) => void) {
  const [link, setLink] = useState<BankLink | null>(null);
  const [endedWith, setEndedWith] = useState("");
  const open = useAction();

  useEffect(() => {
    if (!link) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function ask(token: string) {
      try {
        const { connection } = await booksApi.finishBankLink(accountId, token, startDate);
        if (!current) return;
        if (connection) onConnected(connection);
        else timer = setTimeout(() => ask(token), ASK_EVERY_MS);
      } catch (reason) {
        if (!current) return;
        setLink(null);
        setEndedWith(reason instanceof Error ? reason.message : "That did not work.");
      }
    }
    timer = setTimeout(() => ask(link.link_token), ASK_EVERY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // Asking starts over only for a new bank page, not when the parent re-renders with new callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  function openBankPage() {
    setEndedWith("");
    void open.run(async () =>
      setLink(await openServicePage((beforeAsking) => booksApi.startBankLink(accountId, startDate, beforeAsking))),
    );
  }

  return { link, openBankPage, busy: open.busy, error: open.error || endedWith };
}
