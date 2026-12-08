'use client';

import { useState } from 'react';
import Image from 'next/image';

// next.config.mjs > images.remotePatterns ile aynı tutulmalı.
// Bu adreslerdeki görseller Next tarafından küçültülüp WebP/AVIF'e çevrilir;
// diğerleri (blob/data önizlemeleri, bilinmeyen alan adları) olduğu gibi gösterilir.
function canOptimize(src) {
  if (typeof src !== 'string') return false;
  if (src.startsWith('/') && !src.startsWith('//')) return true;
  try {
    const { protocol, hostname } = new URL(src);
    if (protocol !== 'https:') return false;
    return (
      hostname.endsWith('.supabase.co') ||
      hostname === 'supabase.kitaplab.com' ||
      hostname === 'api.dicebear.com'
    );
  } catch {
    return false;
  }
}

export default function BookCoverImage({
  src,
  alt = 'Kitap kapağı',
  className = '',
  fallbackClassName = '',
  fill = false,
  sizes,
  width,
  height,
  objectFit = 'cover',
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const fallbackClasses = [
    fill ? 'absolute inset-0 w-full h-full' : className,
    'bg-gray-100 dark:bg-white/5 flex items-center justify-center text-center leading-tight text-[7px] md:text-[8px] font-black text-gray-400 dark:text-gray-600 tracking-widest px-1',
    fallbackClassName,
  ]
    .filter(Boolean)
    .join(' ');

  if (!src || imageFailed) {
    return <div className={fallbackClasses}>KAPAK YOK</div>;
  }

  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        unoptimized={!canOptimize(src)}
        className={className}
        onError={() => setImageFailed(true)}
        style={{ objectFit }}
      />
    );
  }

  if (width && height) {
    return (
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        unoptimized={!canOptimize(src)}
        className={className}
        onError={() => setImageFailed(true)}
        style={{ objectFit }}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={className}
      onError={() => setImageFailed(true)}
    />
  );
}
