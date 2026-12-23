// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Operations hub: documents vault, mileage log and the business history.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment, useState } from "react";
import type { Item, ViewProps } from "../../app/types";
import { DocumentsTab } from "./DocumentsTab";
import { RunsOutSoon } from "./documents/RunsOutSoon";
import { BusinessHistory } from "./history/BusinessHistory";
import { MileageLog } from "./mileage/MileageLog";
import { WhatWeTrack } from "./track/WhatWeTrack";

export function OperationsView({ v }: ViewProps) {
  /** The paper opened from "Runs out soon"; `times` opens Documents afresh, also for the same paper. */
  const [paper, setPaper] = useState({ name: "", times: 0 });
  const [paperChanges, setPaperChanges] = useState(0);
  return (
    <>
      <main
        style={{
          padding: "24px",
          maxWidth: "1200px",
          margin: "0 auto",
          width: "100%",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
        }}
      >
        <div>
          <h1 className="h2" style={{ margin: "0" }}>
            Operations
          </h1>
          <div style={{ color: "var(--muted)", fontSize: "13px", marginTop: "2px" }}>
            Company files, the mileage log, and the history of everything done in the business.
          </div>
        </div>
        <RunsOutSoon
          changes={paperChanges}
          open={(name) => {
            setPaper({ name, times: paper.times + 1 });
            v.goOps("docs");
          }}
        />
        <div style={{ display: "flex", gap: "2px", borderBottom: "1px solid var(--line)" }}>
          {(v.opsTabs ?? []).map((t: Item, tIndex: number) => (
            <Fragment key={tIndex}>
              <button className={t.cls} onClick={t.go}>
                {t.l}
              </button>
            </Fragment>
          ))}
        </div>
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
        {v.opsHistory ? <BusinessHistory v={v} /> : null}
        {v.opsTrack ? <WhatWeTrack openSaboWatches={v.openSaboWatches} /> : null}
      </main>
    </>
  );
}
