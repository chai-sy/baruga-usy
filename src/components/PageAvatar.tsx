import React, { useEffect, useRef, useState } from 'react';
import { ACCENT_SWATCHES, getInitials } from '../lib/constants';
import { PageAccent } from '../types';

interface PageAvatarProps {
  name: string;
  accent?: PageAccent;
  photoUrl?: string;
  className?: string;
  roundedClassName?: string;
  textClassName?: string;
}

export function PageAvatar({
  name,
  accent = 'indigo',
  photoUrl,
  className = 'w-10 h-10',
  roundedClassName = 'rounded-xl',
  textClassName = 'text-sm',
}: PageAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(() => Boolean(photoUrl && photoUrl.startsWith('data:')));
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
    if (!photoUrl) {
      setImgLoaded(false);
      return;
    }
    if (photoUrl.startsWith('data:')) {
      setImgLoaded(true);
      return;
    }
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [photoUrl]);

  const sw = ACCENT_SWATCHES[accent] || ACCENT_SWATCHES.indigo;
  const cleanPhoto = photoUrl && !imgFailed ? photoUrl : '';

  if (cleanPhoto) {
    return (
      <span
        className={`relative inline-block ${className} ${roundedClassName} overflow-hidden shrink-0 bg-white dark:bg-[#1E2233] border border-[#E4E7F0] dark:border-[#2C3247]`}
      >
        {!imgLoaded && (
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-[#DDE1EE] dark:bg-[#2A3045] animate-pulse"
          />
        )}
        <img
          ref={imgRef}
          src={cleanPhoto}
          alt={name}
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgFailed(true)}
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover transition-opacity duration-150 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </span>
    );
  }

  return (
    <div
      className={`${className} ${roundedClassName} shrink-0 flex items-center justify-center text-white font-bold ${textClassName} ${sw.bg} select-none`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}
