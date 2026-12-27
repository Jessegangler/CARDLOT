// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Operations hub: documents vault, mileage log and the business history.
// The view only renders; every value and handler comes from the view model (v).

import { uses } from "../../lib/features";
import { useState } from "react";
import type { Item, ViewProps } from "../../app/types";
import { mayOpen } from "../../lib/access";
import { SlidingRow } from "../../lib/SlidingRow";
import { can } from "../../lib/whoIsIn";
import { DocumentsTab } from "./DocumentsTab";
import { RunsOutSoon } from "./documents/RunsOutSoon";
import { BusinessHistory } from "./history/BusinessHistory";
import { MileageLog } from "./mileage/MileageLog";
import { WhatWeTrack } from "./track/WhatWeTrack";
import { WorkersTab } from "./workers/WorkersTab";

export function OperationsView({ v }: ViewProps) {
  /** The paper opened from "Runs out soon"; `times` opens Documents afresh, also for the same paper. */
  const [paper, setPaper] = useState({ name: "", times: 0 });
  const [paperChanges, setPaperChanges] = useState(0);
  return (
    <>
      <main className="page-main page-middle" style={{ maxWidth: "1200px" }}>
        <div>
          <h1 className="h2" style={{ margin: "0" }}>
            Operations
          </h1>
          <div style={{ color: "var(--muted)", fontSize: "13px", marginTop: "2px" }}>
            Company files, {uses("mileage") ? "the mileage log, " : ""}and the history of everything done in the
            business.
          </div>
        </div>
        {mayOpen("ops", "docs") ? (
          <RunsOutSoon
            changes={paperChanges}
            open={(name) => {
              setPaper({ name, times: paper.times + 1 });
              v.goOps("docs");
            }}
          />
        ) : can("log_own") ? (
          // On Documents for who may open that. Everyone else who has expenses logs them here.
          <button className="btn2" style={{ justifySelf: "start", alignSelf: "start" }} onClick={v.openExpense}>
            + New expense
          </button>
        ) : null}
        <SlidingRow className="tab-row" open={v.opsTab}>
          {(v.opsTabs ?? []).map((t: Item) => (
            <button key={t.l} className={t.cls} aria-current={t.isOpen ? "page" : undefined} onClick={t.go}>
              {t.l}
            </button>
          ))}
        </SlidingRow>
        {v.opsDocs ? (
          <DocumentsTab
            key={paper.times}
            v={v}
            startSearch={paper.name}
            changed={() => {
              setPaperChanges((count) => count + 1);
              v.loadPaperDates();
            }}
          />
        ) : null}
        {v.opsMiles ? <MileageLog v={v} /> : null}
        {v.opsWorkers ? <WorkersTab say={v.sayMileage} /> : null}
        {v.opsHistory ? <BusinessHistory v={v} /> : null}
        {v.opsTrack ? (
          <WhatWeTrack openSaboWatches={v.openSaboWatches} openGoals={() => v.openSettings("business")} />
        ) : null}
      </main>
    </>
  );
}
