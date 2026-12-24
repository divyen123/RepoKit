import { useId } from 'react';

export default function RepoKitMark({ className = 'h-9 w-9' }) {
  const gradientId = `repokit-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg className={className} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="3" y1="2" x2="38" y2="40" gradientUnits="userSpaceOnUse">
          <stop stopColor="#818cf8" />
          <stop offset="0.55" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#0f9fbb" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="11" fill={`url(#${gradientId})`} />
      <path d="M20 8.5 30 14v11.5L20 31 10 25.5V14L20 8.5Z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="m10.5 14.3 9.5 5.4 9.5-5.4M20 19.7v10.5M15 11.4l10 5.7v5.1" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
