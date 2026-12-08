import React, { useEffect, useState } from 'react';
import { blobGet, blobSet } from '../db';
import { fetchProtectedBlob, mediaUrl, toRelativeMediaPath } from '../api';

export default function CachedImg({ src, className = '', alt = '', style }) {
  const [url, setUrl] = useState(() => (src && src.startsWith('data:') ? src : ''));

  useEffect(() => {
    if (!src) return;
    if (src.startsWith('data:') || src.startsWith('blob:')) {
      setUrl(src);
      return;
    }
    let alive = true;
    let objUrl = '';
    const key = 'img:' + src;

    (async () => {
      const cached = await blobGet(key);
      if (cached && cached.blob) {
        objUrl = URL.createObjectURL(cached.blob);
        if (alive) setUrl(objUrl);
        return;
      }
      if (!navigator.onLine) return;
      if (toRelativeMediaPath(src)) {
        try {
          const { blob, mime } = await fetchProtectedBlob(src);
          await blobSet(key, blob, mime);
          objUrl = URL.createObjectURL(blob);
          if (alive) setUrl(objUrl);
          return;
        } catch {}
      }
      if (alive) setUrl(mediaUrl(src));
    })();

    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [src]);

  if (!url) return null;
  return <img src={url} className={className} alt={alt} style={style} loading="lazy" />;
}
