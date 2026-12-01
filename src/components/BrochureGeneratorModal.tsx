import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Share2, Image as ImageIcon, Eye, EyeOff } from 'lucide-react';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP } from '../../shared/constants.js';

interface BrochureGeneratorModalProps {
  property: any;
  user: any;
  companySettings?: Record<string, string>;
  onClose: () => void;
}

export const BrochureGeneratorModal: React.FC<BrochureGeneratorModalProps> = ({
  property,
  user,
  companySettings = {},
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [format, setFormat] = useState<'story' | 'square'>('story'); // 1080x1920 vs 1080x1080
  const [showPrice, setShowPrice] = useState(true);
  const [rendering, setRendering] = useState(false);

  const width = 1080;
  const height = format === 'story' ? 1920 : 1080;

  const companyName = companySettings.company_name || 'فيلا للسمسرة العقارية';
  const companyPhone = user?.phone || companySettings.company_phone || '22458899';
  const companyLogoUrl = !companySettings.company_logo || companySettings.company_logo === '/villa-logo.jpg'
    ? '/villa-logo.png'
    : companySettings.company_logo;

  const opLabel = OPERATION_TYPES.find((o) => o.value === property.operation_type)?.label || 'بيع';
  const typeLabel = PROPERTY_TYPE_MAP[property.property_type]?.label || property.property_type;

  const allMedia = Array.isArray(property.media) ? property.media : [];
  const coverMedia = allMedia.find((m: any) => m.media_type === 'image' && m.media_category !== 'floorplan') ||
    (property.cover_image ? { file_path: property.cover_image } : null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    setRendering(true);

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        if (!src) return resolve(null);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });

    const drawRoundRect = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    };

    Promise.all([
      loadImg(coverMedia?.file_path || ''),
      loadImg(companyLogoUrl),
    ]).then(([propImg, logoImg]) => {
      if (cancelled) return;

      // Background
      ctx.fillStyle = '#FBF9F5';
      ctx.fillRect(0, 0, width, height);

      // Top Dual Color Bar
      ctx.fillStyle = '#8D91AC';
      ctx.fillRect(0, 0, width * 0.65, 18);
      ctx.fillStyle = '#D4B48E';
      ctx.fillRect(width * 0.65, 0, width * 0.35, 18);

      // Header Area
      if (logoImg) {
        const logoH = format === 'story' ? 130 : 95;
        const logoW = (logoImg.width / logoImg.height) * logoH;
        ctx.drawImage(logoImg, width - logoW - 60, 48, logoW, logoH);
      }

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 40px Cairo, Tajawal, Segoe UI, sans-serif';
      ctx.fillText(companyName, width - 60, format === 'story' ? 225 : 175);

      // Badge (top left)
      drawRoundRect(60, 56, 330, 74, 20, '#F4EFE6', '#D4B48E');
      ctx.textAlign = 'center';
      ctx.fillStyle = '#064e3b';
      ctx.font = 'bold 34px Cairo, Tajawal, Segoe UI, sans-serif';
      ctx.fillText(`عرض ${opLabel} • ${typeLabel}`, 225, 105);

      // Property Image Frame
      const imgY = format === 'story' ? 265 : 210;
      const imgH = format === 'story' ? 760 : 370;
      const imgW = width - 120;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(60, imgY, imgW, imgH, 32);
      ctx.clip();

      if (propImg) {
        const scale = Math.max(imgW / propImg.width, imgH / propImg.height);
        const dw = propImg.width * scale;
        const dh = propImg.height * scale;
        ctx.drawImage(propImg, 60 + (imgW - dw) / 2, imgY + (imgH - dh) / 2, dw, dh);
      } else {
        const grad = ctx.createLinearGradient(60, imgY, 60 + imgW, imgY + imgH);
        grad.addColorStop(0, '#064e3b');
        grad.addColorStop(1, '#8D91AC');
        ctx.fillStyle = grad;
        ctx.fillRect(60, imgY, imgW, imgH);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 48px Cairo, Tajawal, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${typeLabel} — ${property.area || ''}`, width / 2, imgY + imgH / 2);
      }
      ctx.restore();

      ctx.strokeStyle = '#D4B48E';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(60, imgY, imgW, imgH, 32);
      ctx.stroke();

      // 4 Key Specs Grid (2x2) — strictly NO owner phone and NO PACI number!
      const specsY = imgY + imgH + (format === 'story' ? 50 : 28);
      const cellW = (imgW - 28) / 2;
      const cellH = format === 'story' ? 165 : 105;
      const specs = [
        { label: 'نوع العقار', val: `${typeLabel} (${opLabel})` },
        { label: 'المحافظة والمنطقة', val: `${property.governorate || '-'} — ${property.area || '-'}` },
        { label: 'المساحة', val: property.area_sqm ? `${Number(property.area_sqm).toLocaleString('en-US')} م²` : 'مساحة مميزة' },
        { label: 'الموقع والمواصفات', val: property.site_nature || property.land_shape || 'موقع متميز' },
      ];

      specs.forEach((sp, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = col === 0 ? 60 + cellW + 28 : 60;
        const cy = specsY + row * (cellH + 22);
        drawRoundRect(cx, cy, cellW, cellH, 24, '#ffffff', '#e2e8f0');

        ctx.textAlign = 'right';
        ctx.fillStyle = '#8D91AC';
        ctx.font = `bold ${format === 'story' ? 28 : 22}px Cairo, Tajawal, Segoe UI, sans-serif`;
        ctx.fillText(sp.label, cx + cellW - 28, cy + (format === 'story' ? 52 : 38));

        ctx.fillStyle = '#0f172a';
        ctx.font = `bold ${format === 'story' ? 36 : 27}px Cairo, Tajawal, Segoe UI, sans-serif`;
        ctx.fillText(sp.val.slice(0, 26), cx + cellW - 28, cy + (format === 'story' ? 115 : 80));
      });

      // Price Banner (Toggleable)
      const priceY = specsY + 2 * (cellH + 22) + (format === 'story' ? 25 : 8);
      const priceH = format === 'story' ? 160 : 95;
      drawRoundRect(60, priceY, imgW, priceH, 28, '#F4EFE6', '#D4B48E');
      ctx.textAlign = 'center';
      if (showPrice) {
        ctx.fillStyle = '#64748b';
        ctx.font = `bold ${format === 'story' ? 28 : 22}px Cairo, Tajawal, Segoe UI, sans-serif`;
        ctx.fillText('السعر المطلوب', width / 2, priceY + (format === 'story' ? 52 : 34));
        ctx.fillStyle = '#064e3b';
        ctx.font = `bold ${format === 'story' ? 56 : 38}px Cairo, Tajawal, Segoe UI, sans-serif`;
        const priceTxt = property.asking_price
          ? `${Number(property.asking_price).toLocaleString('en-US')} د.ك`
          : 'على السوم';
        ctx.fillText(priceTxt, width / 2, priceY + (format === 'story' ? 122 : 76));
      } else {
        ctx.fillStyle = '#064e3b';
        ctx.font = `bold ${format === 'story' ? 40 : 30}px Cairo, Tajawal, Segoe UI, sans-serif`;
        ctx.fillText('للاستفسار والسعر يرجى التواصل', width / 2, priceY + priceH / 2 + 14);
      }

      // Footer Contact Strip (Office/Employee Contact ONLY)
      const footY = height - (format === 'story' ? 155 : 100);
      drawRoundRect(60, footY, imgW, format === 'story' ? 105 : 72, 22, '#064e3b');
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${format === 'story' ? 36 : 26}px Cairo, Tajawal, Segoe UI, sans-serif`;
      ctx.fillText(`للتواصل: ${companyPhone}  |  ${companyName}`, width / 2, footY + (format === 'story' ? 66 : 46));

      setRendering(false);
    });

    return () => { cancelled = true; };
  }, [property, format, showPrice, companyName, companyPhone, companyLogoUrl, width, height]);

  const handleDownload = (ext: 'png' | 'jpeg') => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL(`image/${ext}`, 0.94);
    const a = document.createElement('a');
    a.href = url;
    a.download = `villa-brochure-${property.property_code || property.id}-${format}.${ext === 'jpeg' ? 'jpg' : 'png'}`;
    a.click();
  };

  const handleShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (blob && navigator.share && navigator.canShare) {
        const file = new File([blob], `villa-${property.property_code || property.id}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `${typeLabel} في ${property.area}`,
          });
          return;
        }
      }
      handleDownload('png');
    }, 'image/png');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border-2 border-[#D4B48E] rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden">
        <div className="bg-emerald-900 text-white px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <ImageIcon className="w-4 h-4 text-lime-300" />
            <span>صانع البروشور المصوّر الفوري للسوشيال ميديا</span>
          </div>
          <button type="button" onClick={onClose} className="text-emerald-200 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Controls */}
          <div className="md:col-span-5 space-y-4">
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-slate-700">اختر مقاس التصميم:</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormat('story')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                    format === 'story' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  عمودي (1080×1920)
                  <div className="text-[10px] opacity-80">حالات واتساب / ستوري</div>
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('square')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                    format === 'square' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  مربع (1080×1080)
                  <div className="text-[10px] opacity-80">إنستغرام / واتساب</div>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowPrice(!showPrice)}
              className={`w-full py-2.5 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between cursor-pointer ${
                showPrice ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <span>{showPrice ? 'إظهار السعر في البروشور' : 'إخفاء السعر (للاستفسار)'}</span>
              {showPrice ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] text-slate-600">
              يتم إخفاء رقم المالك والرقم الآلي للقسيمة تلقائياً من البروشور لحفظ حقوق المكتب.
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                disabled={rendering}
                onClick={() => handleDownload('png')}
                className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                تحميل البروشور (PNG عالي الجودة)
              </button>
              <button
                type="button"
                disabled={rendering}
                onClick={() => handleDownload('jpeg')}
                className="w-full bg-[#8D91AC] hover:bg-[#767a96] text-white py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                تحميل البروشور (JPG)
              </button>
              <button
                type="button"
                disabled={rendering}
                onClick={handleShare}
                className="w-full bg-[#D4B48E]/30 hover:bg-[#D4B48E]/50 border border-[#D4B48E] text-slate-900 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                مشاركة فورية
              </button>
            </div>
          </div>

          {/* Live Canvas Preview */}
          <div className="md:col-span-7 bg-slate-100 rounded-2xl p-3 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={width}
              height={height}
              className="max-h-[460px] w-auto rounded-xl shadow-lg border border-slate-200"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
