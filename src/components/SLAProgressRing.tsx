import React from 'react';

interface SLAProgressRingProps {
  remainingSec: number;
  totalSec?: number;
  statusLabel: string;
  breached: boolean;
  acknowledged: boolean;
}

export const SLAProgressRing: React.FC<SLAProgressRingProps> = ({
  remainingSec,
  totalSec = 60,
  statusLabel,
  breached,
  acknowledged,
}) => {
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const pct = acknowledged ? 1 : breached ? 0 : Math.max(0, Math.min(1, remainingSec / totalSec));
  const strokeDashoffset = circumference * (1 - pct);

  const strokeColor = acknowledged
    ? '#10B981'
    : breached
    ? '#EF4444'
    : remainingSec <= 15
    ? '#F59E0B'
    : '#22D3EE';

  return (
    <div className="inline-flex items-center gap-2" aria-label={`SLA Status: ${statusLabel}`}>
      <svg width="34" height="34" viewBox="0 0 34 34" className="shrink-0">
        <circle
          cx="17"
          cy="17"
          r={radius}
          fill="none"
          stroke="rgba(148,163,184,0.18)"
          strokeWidth="3"
        />
        <circle
          cx="17"
          cy="17"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="3"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          transform="rotate(-90 17 17)"
        />
        <text
          x="17"
          y="20"
          textAnchor="middle"
          className="fill-slate-100 font-mono text-[9px] font-semibold"
        >
          {acknowledged ? 'OK' : breached ? '!' : `${remainingSec}s`}
        </text>
      </svg>
      <span
        className={`text-[11px] font-medium whitespace-nowrap ${
          acknowledged
            ? 'text-emerald-400'
            : breached
            ? 'text-rose-400'
            : remainingSec <= 15
            ? 'text-amber-400'
            : 'text-cyan-300'
        }`}
      >
        {statusLabel}
      </span>
    </div>
  );
};
