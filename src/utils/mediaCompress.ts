/**
 * Compresses an image File client-side using HTML5 Canvas while preserving aspect ratio and good visual quality.
 * Falls back to the original file if compression is unsupported or produces a larger file.
 */
export async function compressImageFile(file: File, maxDimension = 1600, quality = 0.8): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/**
 * Renders an image URL with the Villa Real Estate watermark logo for external sharing,
 * leaving the original stored image untouched.
 */
export async function createWatermarkedImageDataUrl(imageUrl: string, logoUrl = '/villa-logo.png'): Promise<string | null> {
  try {
    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = src;
      });
    const img = await loadImg(imageUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);

    try {
      const logo = await loadImg(logoUrl);
      const targetW = Math.min(180, Math.round(img.width * 0.22));
      const targetH = Math.round((logo.height * targetW) / logo.width);
      ctx.globalAlpha = 0.65;
      ctx.drawImage(logo, img.width - targetW - 20, img.height - targetH - 20, targetW, targetH);
      ctx.globalAlpha = 1;
    } catch {
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = '#142840';
      ctx.font = 'bold 28px Cairo, sans-serif';
      ctx.fillText('VILLA Real Estate', 24, img.height - 28);
      ctx.globalAlpha = 1;
    }
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  }
}
