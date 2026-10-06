'use client';

import clsx from 'clsx';

export function AnimatedChart({
  positive = true,
  className,
  id = 'chart',
  height = 120,
}: {
  positive?: boolean;
  className?: string;
  id?: string;
  height?: number;
}) {
  const color = positive ? '#00e676' : '#ff5252';
  const path = positive
    ? 'M0,80 C30,75 50,60 80,55 S130,25 160,20 S220,35 280,15 S340,5 400,10'
    : 'M0,20 C30,25 50,40 80,45 S130,75 160,80 S220,65 280,85 S340,95 400,90';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 100"
      className={clsx('w-full', className)}
      style={{ height }}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-glow`}>
          <feGaussianBlur stdDeviation="2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {[20, 40, 60, 80].map((y) => (
        <line key={y} x1="0" y1={y} x2="400" y2={y} stroke="white" strokeOpacity="0.04" />
      ))}
      <path d={`${path} L400,100 L0,100 Z`} fill={`url(#${id}-fill)`} className="animate-chart-fill" />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        filter={`url(#${id}-glow)`}
        className="animate-chart-draw"
        pathLength="1"
      />
      <circle cx="400" cy={positive ? 10 : 90} r="3" fill={color} className="animate-pulse-glow">
        <animate attributeName="r" values="3;4;3" dur="2s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}
