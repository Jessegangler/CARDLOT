// The front or back picture of a card: click to add one, or to replace it.

import { useEffect, useRef } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { loadPhoto, savePhoto, type PhotoSide } from "./saboSellerApi";

interface CardPhotoSlotProps {
  cardId: number;
  serial: string;
  side: PhotoSide;
  hasPhoto: boolean;
  onAdded: () => void;
}

export function CardPhotoSlot({ cardId, serial, side, hasPhoto, onAdded }: CardPhotoSlotProps) {
  const photo = useLoad(async () => (hasPhoto ? loadPhoto(cardId, side) : null), `${cardId}-${side}-${hasPhoto}`);
  const { busy, error, run } = useAction();

  const add = (file: File | undefined) => {
    if (!file) return;
    run(
      () => savePhoto(cardId, side, file),
      () => {
        photo.reload();
        onAdded();
      },
    );
  };

  return (
    <label
      className="saboSeller-photo"
      title={error || photo.error || `${hasPhoto ? "Replace" : "Add"} the ${side} photo`}
    >
      {photo.data ? (
        <Picture blob={photo.data} name={`${side} of ${serial}`} />
      ) : (
        <span>{busy ? "…" : `+ ${side}`}</span>
      )}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label={`${side} photo of ${serial}`}
        onChange={(e) => add(e.target.files?.[0])}
      />
      {error ? <span role="alert">{error}</span> : null}
    </label>
  );
}

/** The picture itself. Its address only works in this tab, and is let go when the picture changes. */
function Picture({ blob, name }: { blob: Blob; name: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={image} alt={name} />;
}
