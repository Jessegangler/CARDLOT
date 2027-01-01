import { isLookingAround, stopLookingAround } from "../lib/lookingAround";
import "./practiceCopyBanner.css";

/** On every page of the made-up business (#441), so nobody takes it for their own. */
export function LookingAroundBanner() {
  if (!isLookingAround()) return null;
  return (
    <div className="practiceCopyBanner" role="note">
      <b>Looking around.</b> Everything here is made up. Click anything: it never gets into your own business.{" "}
      <button className="bannerButton" onClick={stopLookingAround}>
        Go to my own business
      </button>
    </div>
  );
}
