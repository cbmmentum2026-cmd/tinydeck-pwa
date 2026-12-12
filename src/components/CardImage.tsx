import { useEffect, useState } from 'react';
import { getImage, blobToBase64 } from '@/lib/db';
import { hashKey } from '@/lib/sync';
import type { ProfileId } from '@/lib/types';

const objectUrlCache = new Map<string, string>();
const svgBase64Cache = new Map<string, string>();

/**
 * Resolves any card image source:
 * - raw <svg>...</svg> string -> inline data URL
 * - remote URL -> cached blob from IndexedDB if available, else the URL itself
 * - image key (uploaded blob) -> object URL from IndexedDB
 */
export function useCardImageSrc(src?: string, profile?: ProfileId): string | undefined {
  const [resolved, setResolved] = useState<string | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    if (!src) {
      setResolved(undefined);
      return;
    }

    const trimmed = src.trim();

    if (trimmed.startsWith('<svg')) {
      const cached = svgBase64Cache.get(trimmed);
      if (cached) {
        setResolved(cached);
        return;
      }
      const dataUrl = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed)))}`;
      svgBase64Cache.set(trimmed, dataUrl);
      setResolved(dataUrl);
      return;
    }

    if (/^(blob:|data:)/.test(trimmed)) {
      setResolved(trimmed);
      return;
    }

    if (/^https?:\/\//i.test(trimmed)) {
      setResolved(trimmed);
      // Then try local cache for offline
      const key = hashKey(trimmed);
      getImage(key, profile).then((img) => {
        if (alive && img) {
          blobToBase64(img.blob).then((dataUrl) => alive && setResolved(dataUrl));
        }
      });
      return;
    }

    // Otherwise treat as a blob key in IndexedDB
    const cachedUrl = objectUrlCache.get(trimmed);
    if (cachedUrl) {
      setResolved(cachedUrl);
      return;
    }
    getImage(trimmed, profile).then((img) => {
      if (!alive) return;
      if (img) {
        const url = URL.createObjectURL(img.blob);
        objectUrlCache.set(trimmed, url);
        setResolved(url);
      } else {
        setResolved(undefined);
      }
    });

    return () => {
      alive = false;
    };
  }, [src, profile]);

  return resolved;
}

interface CardImageProps {
  src?: string;
  alt?: string;
  className?: string;
  profile?: ProfileId;
}

export function CardImage({ src, alt, className, profile }: CardImageProps) {
  const resolved = useCardImageSrc(src, profile);
  if (!src || !resolved) return null;
  return <img src={resolved} alt={alt || ''} className={className} draggable={false} />;
}
