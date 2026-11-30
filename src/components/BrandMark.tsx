import React from 'react';

export const BrandMark: React.FC<{ size?: number; className?: string }> = ({
  size = 28,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <polygon
      points="32,4 56,18 56,46 32,60 8,46 8,18"
      fill="#0B111B"
      stroke="#22D3EE"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
    <polygon
      points="32,14 48,32 32,50 16,32"
      fill="rgba(16, 185, 129, 0.14)"
      stroke="#10B981"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <line x1="32" y1="4" x2="32" y2="23" stroke="#38BDF8" strokeWidth="1.8" />
    <line x1="32" y1="41" x2="32" y2="60" stroke="#38BDF8" strokeWidth="1.8" />
    <line x1="8" y1="32" x2="23" y2="32" stroke="#38BDF8" strokeWidth="1.8" />
    <line x1="41" y1="32" x2="56" y2="32" stroke="#38BDF8" strokeWidth="1.8" />
    <circle cx="32" cy="32" r="5" fill="#06090F" stroke="#F59E0B" strokeWidth="2.2" />
    <circle cx="32" cy="32" r="2" fill="#22D3EE" />
  </svg>
);
