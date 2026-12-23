// The card's front and back pictures in Card details. Nothing shows for a card without one.

import { BlobPicture } from "../../../lib/BlobPicture";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadPhoto, type PhotoSide } from "../saboSeller/saboSellerApi";

interface CardPicturesProps {
  cardId: number;
  serial: string;
  sides: PhotoSide[];
}

export function CardPictures({ cardId, serial, sides }: CardPicturesProps) {
  if (sides.length === 0) return null;
  return (
    <div className="card-pictures">
      {sides.map((side) => (
        <CardSide key={side} cardId={cardId} name={`${side} of ${serial}`} side={side} />
      ))}
    </div>
  );
}

function CardSide({ cardId, name, side }: { cardId: number; name: string; side: PhotoSide }) {
  const picture = useLoad(() => loadPhoto(cardId, side), `${cardId}-${side}`);
  if (picture.data) return <BlobPicture blob={picture.data} name={name} />;
  return <span className="lbl">{picture.error || "Loading the picture…"}</span>;
}
