// A person's round picture, or the first letter of their name when they have none. Pictures need the sign-in
// token, which an <img> can't send, so the file is fetched and shown from memory.

import { useEffect, useState } from "react";
import { fetchBlob } from "./apiClient";

interface AvatarProps {
  name: string;
  /** picture_url from the server, or null for the letter. */
  url: string | null | undefined;
  className?: string;
}

export function Avatar({ name, url, className = "avatar" }: AvatarProps) {
  const [shown, setShown] = useState<{ url: string; objectUrl: string } | null>(null);

  useEffect(() => {
    if (!url) return;
    let objectUrl = "";
    let current = true;
    fetchBlob(url).then(
      (blob) => {
        if (!current) return;
        objectUrl = URL.createObjectURL(blob);
        setShown({ url, objectUrl });
      },
      () => undefined, // A missing file shows the letter.
    );
    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  const letter = (name.trim().charAt(0) || "?").toUpperCase();
  return (
    <span className={className} aria-hidden="true">
      {url && shown?.url === url ? <img src={shown.objectUrl} alt="" /> : letter}
    </span>
  );
}
