/** One line saying what an uploaded file brought in, for the dashboard and the Xero set-up screen. */

import type { UploadResult } from "../api";

export function describeUpload(result: UploadResult): string {
  if (result.summary) return result.summary;
  if (result.payouts.length) {
    const waiting = result.payouts.filter((payout) => payout.status === "draft").length;
    return `${result.payouts.length} payout(s) imported${waiting ? `, ${waiting} waiting for review` : ", posted"}.`;
  }
  return `${result.feed_lines_added} statement lines added, ${result.feed_lines_skipped} already imported.`;
}
