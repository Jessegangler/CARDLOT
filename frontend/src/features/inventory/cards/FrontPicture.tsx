/** The front of a card, small, next to its name in a list. Nothing when it has no photo or it can't be loaded. */

import { BlobPicture } from "../../../lib/BlobPicture";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadPhoto } from "../saboSeller/saboSellerApi";

export function FrontPicture({ cardId, serial }: { cardId: number; serial: string }) {
  const photo = useLoad(() => loadPhoto(cardId, "front"), String(cardId));
  return photo.data ? (
    <span className="card-front-small">
      <BlobPicture blob={photo.data} name={`Front of ${serial}`} />
    </span>
  ) : null;
}
