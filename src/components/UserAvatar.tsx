import React, { useEffect, useState } from 'react';
import { getInitials } from '../lib/constants';
import { UserRole } from '../types';

interface UserAvatarProps {
  name: string;
  role?: UserRole | string;
  photoUrl?: string;
  className?: string;
  textClassName?: string;
  variant?: 'default' | 'pdti-gradient';
}

export function UserAvatar({
  name,
  role = 'mahasiswa',
  photoUrl,
  className = 'w-10 h-10',
  textClassName = 'text-xs',
  variant = 'default',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const cleanPhoto = photoUrl && !imgFailed ? photoUrl : '';

  const fallbackBg =
    variant === 'pdti-gradient' || role === 'admin'
      ? 'bg-pdti-gradient'
      : role === 'dosen'
      ? 'bg-[#673A94]'
      : role === 'staf'
      ? 'bg-[#C62C90]'
      : 'bg-[#3E4095]';

  if (cleanPhoto) {
    return (
      <img
        src={cleanPhoto}
        alt={name}
        onError={() => setImgFailed(true)}
        referrerPolicy="no-referrer"
        className={`${className} rounded-full object-cover shrink-0 bg-[#E4E7F0] dark:bg-[#262B3D]`}
      />
    );
  }

  return (
    <div
      className={`${className} rounded-full ${fallbackBg} text-white ${textClassName} font-bold flex items-center justify-center shrink-0 select-none`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}
