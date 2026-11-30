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
  const dims = size === 'sm' ? 'w-10 h-10' : size === 'lg' ? 'w-16 h-16' : 'w-12 h-12';
  return (
    <div className="flex items-center gap-3 select-none">
      <div
        className={`${dims} rounded-xl overflow-hidden flex items-center justify-center shadow-sm shrink-0 bg-[#142333] border ${
          light ? 'border-amber-300/40' : 'border-emerald-700/30'
        }`}
      >
        <img
          src={companyLogo || '/villa-logo.jpg'}
          alt={companyName}
          className="w-full h-full object-contain"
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
