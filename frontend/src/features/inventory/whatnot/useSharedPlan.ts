// The Whatnot show being planned, kept on the server as it is made so any partner can carry on with it (#262).
// Changes are saved a moment after the last keystroke. If someone else saved in between, nothing is overwritten:
// the screen says so and offers their version.

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../../lib/apiClient";
import { can } from "../../../lib/whoIsIn";
import { todayLocal } from "../../performance/dateRange";
import { dropPlan, loadPlan, savePlan, type SharedPlan } from "./whatnotApi";
import { loadDraft, storeDraft, type ShowDraft } from "./whatnotLogic";

const SAVE_AFTER_MS = 600;

export interface PlanState {
  /** null while loading. */
  draft: ShowDraft | null;
  /** Picked cards that can't go in the show any more, by card id, with their status now. */
  gone: Record<number, string>;
  /** Another partner saved while this one was open: nothing more is saved until the latest is loaded. */
  changedMeanwhile: string;
  /** A plan kept only in this browser, from before plans were shared, while the shared one also exists. */
  olderHere: ShowDraft | null;
  error: string;
  update: (changed: Partial<ShowDraft>) => void;
  loadLatest: () => void;
  takeOlderHere: () => void;
  keepShared: () => void;
  /** After the show is saved: the plan is done with. */
  finish: () => Promise<void>;
}

const NEW_PLAN = (): ShowDraft => ({ name: "", date: todayLocal(), cards: [], giveawayCards: 0 });
const hasContent = (draft: ShowDraft) => Boolean(draft.name.trim() || draft.cards.length);

export function useSharedPlan(): PlanState {
  const [draft, setDraft] = useState<ShowDraft | null>(null);
  const [gone, setGone] = useState<Record<number, string>>({});
  const [changedMeanwhile, setChangedMeanwhile] = useState("");
  const [olderHere, setOlderHere] = useState<ShowDraft | null>(null);
  const [error, setError] = useState("");
  const version = useRef<number | null>(null);
  const pending = useRef<ShowDraft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopped = useRef(false);

  const took = useCallback((plan: SharedPlan) => {
    version.current = plan.version;
    setGone(plan.gone);
  }, []);

  const saveNow = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    pending.current = null;
    if (!next || stopped.current) return;
    try {
      took(await savePlan(next, version.current));
      setError("");
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) {
        stopped.current = true;
        setChangedMeanwhile(reason.message);
      } else {
        setError(reason instanceof Error ? reason.message : "The plan could not be saved.");
      }
    }
  }, [took]);

  /** Shows the plan the server gave, or brings this browser's over. Runs only once the answer has come. */
  const opened = useCallback(
    async (plan: Awaited<ReturnType<typeof loadPlan>>) => {
      try {
        setChangedMeanwhile("");
        if (!can("sell")) {
          // They only look: nothing is saved, and a plan of this browser stays for who can bring it over.
          setGone(plan?.gone ?? {});
          setDraft(plan?.draft ?? NEW_PLAN());
          return;
        }
        const here = loadDraft();
        if (plan) {
          took(plan);
          setDraft(plan.draft);
          setOlderHere(here && hasContent(here) ? here : null);
          if (!here || !hasContent(here)) storeDraft(null);
        } else if (here && hasContent(here)) {
          // Brought over once from this browser, then forgotten here.
          version.current = null;
          const saved = await savePlan(here, null);
          took(saved);
          setDraft(saved.draft);
          storeDraft(null);
        } else {
          version.current = null;
          setDraft(NEW_PLAN());
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "The plan could not be loaded.");
        setDraft((shown) => shown ?? loadDraft() ?? NEW_PLAN());
      }
    },
    [took],
  );

  const failedOpen = useCallback((reason: unknown) => {
    setError(reason instanceof Error ? reason.message : "The plan could not be loaded.");
    setDraft((shown) => shown ?? loadDraft() ?? NEW_PLAN());
  }, []);

  const open = useCallback(() => {
    stopped.current = false;
    return loadPlan().then(opened, failedOpen);
  }, [opened, failedOpen]);

  useEffect(() => {
    void open();
    return () => void saveNow(); // closing the window saves what was typed last
  }, [open, saveNow]);

  const update = useCallback(
    (changed: Partial<ShowDraft>) => {
      setDraft((shown) => {
        const next = { ...(shown ?? NEW_PLAN()), ...changed };
        pending.current = next;
        return next;
      });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_AFTER_MS);
    },
    [saveNow],
  );

  return {
    draft,
    gone,
    changedMeanwhile,
    olderHere,
    error,
    update,
    loadLatest: () => {
      pending.current = null;
      void open();
    },
    takeOlderHere: () => {
      if (!olderHere) return;
      setOlderHere(null);
      storeDraft(null);
      update(olderHere);
    },
    keepShared: () => {
      setOlderHere(null);
      storeDraft(null);
    },
    finish: async () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      stopped.current = true;
      if (version.current !== null) await dropPlan(version.current);
      storeDraft(null);
    },
  };
}
