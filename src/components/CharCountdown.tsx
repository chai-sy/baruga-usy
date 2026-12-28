import React from 'react';

interface CharCountdownProps {
  current: number;
  max: number;
  threshold?: number;
}

/**
 * Displays a compact circular ring and remaining character countdown
 * only during the final `threshold` characters (default: 40).
 */
export function CharCountdown({ current, max, threshold = 40 }: CharCountdownProps) {
  const remaining = max - current;
  if (remaining > threshold) return null;

  const progress = Math.max(0, Math.min(1, (threshold - remaining) / threshold));
  const size = 28;
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const isCritical = remaining <= 10;
  const isWarning = !isCritical && remaining <= 20;

  const ringColor = isCritical
    ? '#C62C90'
    : isWarning
    ? '#D97706'
    : '#673A94';

  const textClass = isCritical
    ? 'text-[#C62C90] dark:text-[#F4A6D6]'
    : isWarning
    ? 'text-[#B45309] dark:text-[#FBBF24]'
    : 'text-[#673A94] dark:text-[#CFA6F7]';

  return (
    <div
      className="relative w-7 h-7 inline-flex items-center justify-center shrink-0"
      aria-live="polite"
      aria-label={`Sisa ${remaining} karakter`}
      title={`Sisa ${remaining} dari ${max} karakter`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-[#E4E7F0] dark:text-[#262B3D]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset,stroke] duration-150"
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-mono text-[10px] font-bold tabular-nums leading-none ${textClass}`}
      >
        {remaining}
      </span>
    </div>
  );
}
