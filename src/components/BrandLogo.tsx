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
  companyLogo = '/villa-logo.png',
}) => {
  const dims = size === 'sm' ? 'w-11 h-11' : size === 'lg' ? 'w-20 h-20' : 'w-14 h-14';
  const resolvedLogo = !companyLogo || companyLogo === '/villa-logo.jpg' ? '/villa-logo.png' : companyLogo;
  return (
    <div className="flex items-center gap-3 select-none">
      <div className={`${dims} flex items-center justify-center shrink-0 bg-transparent`}>
        <img
          src={resolvedLogo}
          alt={companyName}
          className="w-full h-full object-contain drop-shadow-sm"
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
