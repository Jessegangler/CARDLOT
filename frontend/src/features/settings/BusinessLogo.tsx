// The business's logo (#428), shown from memory: an <img> cannot send the sign-in token itself.

import { BlobPicture } from "../../lib/BlobPicture";
import { useLoad } from "../bookkeeping/useLoad";
import { loadLogo } from "./businessApi";

/** Nothing when there is no logo. `name` is the profile's `logo_name`. */
export function BusinessLogo({ name }: { name: string | undefined }) {
  return name ? <Picture key={name} /> : null;
}

function Picture() {
  const logo = useLoad(loadLogo);
  return logo.data ? (
    <div className="business-logo">
      <BlobPicture blob={logo.data} name="Logo" />
    </div>
  ) : null;
}
