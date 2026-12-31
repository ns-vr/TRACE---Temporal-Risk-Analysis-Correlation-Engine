import React from 'react';

interface TraceLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function TraceLogo({ size = 28, showWordmark = true, className = '' }: TraceLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="32" cy="32" r="26" stroke="#A855F7" strokeOpacity="0.28" strokeWidth="1.6" strokeDasharray="4 5" />
        <ellipse
          cx="32"
          cy="32"
          rx="27"
          ry="12.5"
          transform="rotate(-28 32 32)"
          stroke="#A855F7"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <ellipse
          cx="32"
          cy="32"
          rx="24"
          ry="10"
          transform="rotate(34 32 32)"
          stroke="#00D5C0"
          strokeOpacity="0.9"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M16.5 23.5L32 32L49 22"
          stroke="#F0EFF8"
          strokeOpacity="0.52"
          strokeWidth="1.4"
        />
        <circle cx="32" cy="32" r="5" fill="#F0EFF8" />
        <circle cx="32" cy="32" r="9" stroke="#A855F7" strokeOpacity="0.6" strokeWidth="1.3" />
        <circle cx="51" cy="21" r="3" fill="#00D5C0" />
        <circle cx="14" cy="41.5" r="2.8" fill="#A855F7" />
        <circle cx="22.5" cy="16.5" r="2.1" fill="#F0EFF8" fillOpacity="0.88" />
      </svg>
      {showWordmark && (
        <span className="font-display text-[17px] font-semibold tracking-[0.22em] text-[#F0EFF8] whitespace-nowrap">
          TRACE
        </span>
      )}
    </span>
  );
}
