import { useLoad } from "../features/bookkeeping/useLoad";
import { loadClosing, longDay } from "../lib/accountClosing";
import "./practiceCopyBanner.css";

/** Says on every page that the account closes, because nothing can be changed until then. */
export function ClosingBanner() {
  const deleteOn = useLoad(loadClosing).data?.delete_on;
  if (!deleteOn) return null;
  return (
    <div className="practiceCopyBanner" role="note">
      <b>This account closes on {longDay(deleteOn)}</b> Until then you can look and download, but not change anything.
      An owner can keep it under Settings › Backups.
    </div>
  );
}
