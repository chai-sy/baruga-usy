import React, { useEffect, useState } from 'react';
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

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const sw = ACCENT_SWATCHES[accent] || ACCENT_SWATCHES.indigo;
  const cleanPhoto = photoUrl && !imgFailed ? photoUrl : '';

  if (cleanPhoto) {
    return (
      <img
        src={cleanPhoto}
        alt={name}
        onError={() => setImgFailed(true)}
        referrerPolicy="no-referrer"
        className={`${className} ${roundedClassName} object-cover shrink-0 bg-white dark:bg-[#1E2233] border border-[#E4E7F0] dark:border-[#2C3247]`}
      />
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
