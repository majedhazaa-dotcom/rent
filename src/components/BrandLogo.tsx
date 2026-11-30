import React from 'react';

export const BrandLogo: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  light?: boolean;
  companyName?: string;
  companyActivity?: string;
  companyLogo?: string;
}> = ({
  size = 'md',
  light = false,
  companyName = 'فيلا لأعمال السمسرة',
  companyActivity = 'إدارة العقارات والاستثمارات — الكويت',
  companyLogo = '/villa-logo.jpg',
}) => {
  const dims = size === 'sm' ? 'w-11 h-11' : size === 'lg' ? 'w-20 h-20' : 'w-14 h-14';
  return (
    <div className="flex items-center gap-3 select-none">
      <div
        className={`${dims} rounded-xl overflow-hidden flex items-center justify-center shrink-0 p-1 ${
          light
            ? 'bg-emerald-950/90 border border-amber-300/40 shadow-sm'
            : 'bg-emerald-900 border border-emerald-700 shadow-sm'
        }`}
      >
        <img
          src={companyLogo || '/villa-logo.jpg'}
          alt={companyName}
          className="w-full h-full object-contain mix-blend-lighten scale-105"
        />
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
