/** Reporting › All reports: every report by kind, with what it answers. */

import { useState } from "react";
import { Card } from "../../ui";
import { REPORTS, REPORT_GROUPS, type ReportKey } from "./reportList";

export function AllReports({ onOpen }: { onOpen: (key: ReportKey) => void }) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const found = REPORTS.filter((report) => `${report.label} ${report.answers}`.toLowerCase().includes(needle));

  return (
    <>
      <input
        className="in bkSearch"
        type="search"
        placeholder="Find a report"
        aria-label="Find a report"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {found.length ? null : <p className="bkMuted">No report matches “{search}”.</p>}
      <div className="bkGrid">
        {REPORT_GROUPS.map((group) => {
          const reports = found.filter((report) => report.group === group);
          return reports.length ? (
            <Card key={group} title={group}>
              {reports.map((report) => (
                <button key={report.key} className="bkTask" onClick={() => onOpen(report.key)}>
                  <span className="bkTaskLabel">{report.label}</span>
                  <span className="bkMuted">{report.answers}</span>
                </button>
              ))}
            </Card>
          ) : null;
        })}
      </div>
    </>
  );
}
