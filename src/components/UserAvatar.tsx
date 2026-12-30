import React, { useEffect, useRef, useState } from 'react';
import { Laptop, Smartphone } from 'lucide-react';
import { getInitials } from '../lib/constants';
import { UserRole } from '../types';

interface UserAvatarProps {
  name: string;
  role?: UserRole | string;
  photoUrl?: string;
  className?: string;
  textClassName?: string;
  variant?: 'default' | 'pdti-gradient';
  isOnline?: boolean;
  onlineDevice?: 'mobile' | 'web';
}

function getAvatarBadgeSize(className: string): 'dot' | 'sm' | 'md' {
  if (/(^|\s)(w-[1-8]|sm:w-[1-8])(\s|$)/.test(className) && !/(sm:w-(9|10|11|12|14|16|20|24))/.test(className)) {
    return 'dot';
  }
  if (/(^|\s)(w-(14|16|20|24|28)|sm:w-(14|16|20|24|28))(\s|$)/.test(className)) {
    return 'md';
  }
  return 'sm';
}

export function UserAvatar({
  name,
  role = 'mahasiswa',
  photoUrl,
  className = 'w-10 h-10',
  textClassName = 'text-xs',
  variant = 'default',
  isOnline,
  onlineDevice,
}: UserAvatarProps) {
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

  const cleanPhoto = photoUrl && !imgFailed ? photoUrl : '';

  const fallbackBg =
    variant === 'pdti-gradient' || role === 'admin'
      ? 'bg-pdti-gradient'
      : role === 'dosen'
      ? 'bg-[#673A94]'
      : role === 'staf'
      ? 'bg-[#C62C90]'
      : 'bg-[#3E4095]';

  const avatarEl = cleanPhoto ? (
    <span className={`relative inline-block ${className} rounded-full overflow-hidden shrink-0 bg-[#E4E7F0] dark:bg-[#262B3D]`}>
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
  ) : (
    <div
      className={`${className} rounded-full ${fallbackBg} text-white ${textClassName} font-bold flex items-center justify-center shrink-0 select-none`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );

  if (typeof isOnline !== 'boolean' || !isOnline) {
    return avatarEl;
  }

  const badgeSize = getAvatarBadgeSize(className);
  const showDeviceIcon = badgeSize !== 'dot' && (onlineDevice === 'mobile' || onlineDevice === 'web');
  const statusLabel =
    onlineDevice === 'mobile'
      ? 'Aktif sekarang (HP)'
      : onlineDevice === 'web'
      ? 'Aktif sekarang (Web/Laptop)'
      : 'Aktif sekarang';

  return (
    <span
      className="relative inline-flex items-center justify-center shrink-0 rounded-full overflow-visible"
      title={statusLabel}
      aria-label={statusLabel}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[3px] rounded-full pdti-online-glow"
      />
      <span className="relative z-10 inline-flex rounded-full">
        {avatarEl}
      </span>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute z-20 rounded-full bg-pdti-gradient ring-[1.5px] ring-white dark:ring-[#151824] flex items-center justify-center text-white shadow-xs ${
          showDeviceIcon
            ? badgeSize === 'md'
              ? 'bottom-0 right-0 w-5 h-5'
              : 'bottom-[-1px] right-[-1px] w-[15px] h-[15px]'
            : 'bottom-0 right-0 w-2.5 h-2.5'
        }`}
      >
        {showDeviceIcon &&
          (onlineDevice === 'mobile' ? (
            <Smartphone className={badgeSize === 'md' ? 'w-3 h-3 stroke-[2.25]' : 'w-[9px] h-[9px] stroke-[2.5]'} />
          ) : (
            <Laptop className={badgeSize === 'md' ? 'w-3 h-3 stroke-[2.25]' : 'w-[9px] h-[9px] stroke-[2.5]'} />
          ))}
      </span>
    </span>
  );
}

