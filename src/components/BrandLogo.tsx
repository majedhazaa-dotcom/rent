import React from 'react';

export const BrandLogo: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  light?: boolean;
  companyName?: string;
  companyActivity?: string;
}> = ({
  size = 'md',
  light = false,
  companyName = 'فيلا لأعمال السمسرة',
  companyActivity = 'إدارة العقارات والاستثمارات — الكويت',
}) => {
  const dims = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';
  return (
    <div className="flex items-center gap-3 select-none">
      <div
        className={`${dims} rounded-xl flex items-center justify-center shadow-sm ${
          light
            ? 'bg-white/15 text-white border border-white/25'
            : 'bg-gradient-to-br from-emerald-700 to-emerald-900 text-white'
        }`}
      >
        <svg viewBox="0 0 36 36" fill="none" className="w-6 h-6">
          <path
            d="M4 16L18 5L32 16V30C32 30.55 31.55 31 31 31H22V22H14V31H5C4.45 31 4 30.55 4 30V16Z"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          <path d="M18 11V17M15 14H21" stroke="#A7F3D0" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
      <div>
        <div className={`font-extrabold tracking-tight ${size === 'lg' ? 'text-xl' : 'text-base'} ${light ? 'text-white' : 'text-emerald-950'}`}>
          {companyName}
        </div>
        <div className={`text-[11px] font-medium ${light ? 'text-emerald-100' : 'text-emerald-700'}`}>
          {companyActivity}
        </div>
      </div>
    </div>
  );
};
