import { useEffect, useRef } from "react";

/** A picture the server sent as a file. Its address only works in this tab, and is let go when the picture changes. */
export function BlobPicture({ blob, name }: { blob: Blob; name: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={image} alt={name} />;
}
