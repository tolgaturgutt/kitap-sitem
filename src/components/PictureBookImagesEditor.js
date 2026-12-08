'use client';

import { useRef, useState } from 'react';
import imageCompression from 'browser-image-compression';
import toast from 'react-hot-toast';

import { supabase } from '@/lib/supabase';
import { createParagraphKey } from '@/lib/chapterContent';
import { PICTURE_BOOK_MAX_IMAGES } from '@/lib/pictureBook';

async function getImageDimensions(file) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dimensions;
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(objectUrl);
    };
    image.onerror = () => {
      reject(new Error('Görsel boyutları okunamadı.'));
      URL.revokeObjectURL(objectUrl);
    };
    image.src = objectUrl;
  });
}

async function uploadPictureBookImage(file, userId, bookId) {
  const compressedFile = await imageCompression(file, {
    maxSizeMB: 0.8,
    maxWidthOrHeight: 1800,
    fileType: 'image/webp',
    initialQuality: 0.88,
    useWebWorker: true,
  });
  const dimensions = await getImageDimensions(compressedFile);
  const filePath =
    `chapter-images/${userId}/picture-books/${bookId}/` +
    `${Date.now()}-${crypto.randomUUID()}.webp`;

  const { error } = await supabase.storage
    .from('images')
    .upload(filePath, compressedFile, {
      cacheControl: '31536000',
      contentType: 'image/webp',
      upsert: false,
    });
  if (error) throw error;

  const { data: { publicUrl } } = supabase.storage
    .from('images')
    .getPublicUrl(filePath);

  return { url: publicUrl, ...dimensions };
}

/**
 * Sıralı görsel listesi düzenleyicisi.
 * images: [{ key, url, width, height }]
 */
export default function PictureBookImagesEditor({ bookId, images, onChange }) {
  const inputRef = useRef(null);
  const [uploadingCount, setUploadingCount] = useState(0);

  const remaining = PICTURE_BOOK_MAX_IMAGES - images.length;

  async function handleFilesSelected(event) {
    const files = Array.from(event.target.files || [])
      .filter(file => file.type.startsWith('image/'));
    event.target.value = '';
    if (!files.length) return;

    if (files.length > remaining) {
      toast.error(`Bir bölüme en fazla ${PICTURE_BOOK_MAX_IMAGES} görsel ekleyebilirsin.`);
      files.splice(remaining);
      if (!files.length) return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      toast.error('Oturum bulunamadı.');
      return;
    }

    setUploadingCount(files.length);
    const toastId = toast.loading(`${files.length} görsel yükleniyor...`);
    const uploaded = [];
    let failed = 0;

    // Seçim sırası korunsun diye görseller sırayla yüklenir.
    for (const file of files) {
      try {
        const result = await uploadPictureBookImage(file, user.id, bookId);
        uploaded.push({ key: createParagraphKey(), ...result });
      } catch (error) {
        console.error('Picture book image upload error:', error);
        failed += 1;
      } finally {
        setUploadingCount(count => Math.max(0, count - 1));
      }
    }

    if (uploaded.length) {
      onChange(current => [...current, ...uploaded]);
    }

    if (failed && uploaded.length) {
      toast.error(`${uploaded.length} görsel eklendi, ${failed} görsel yüklenemedi.`, { id: toastId });
    } else if (failed) {
      toast.error('Görseller yüklenemedi.', { id: toastId });
    } else {
      toast.success(`${uploaded.length} görsel eklendi.`, { id: toastId });
    }
  }

  function moveImage(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    onChange(current => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeImage(index) {
    onChange(current => current.filter((_, itemIndex) => itemIndex !== index));
  }

  return (
    <div>
      <div className="mb-3 ml-3 flex items-center justify-between">
        <label className="block text-[9px] font-black uppercase tracking-widest text-white/40">
          Görseller (sırayla gösterilir)
        </label>
        <span className="mr-3 text-[9px] font-black uppercase tracking-widest text-white/30">
          {images.length}/{PICTURE_BOOK_MAX_IMAGES}
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFilesSelected}
        className="hidden"
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((image, index) => (
          <div
            key={image.key}
            className="group relative overflow-hidden rounded-2xl border border-white/10 bg-black"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.url}
              alt={`Görsel ${index + 1}`}
              className="aspect-[3/4] w-full object-cover"
              loading="lazy"
            />
            <span className="absolute left-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-red-600 px-2 text-[11px] font-black text-white shadow-lg">
              {index + 1}
            </span>
            <button
              type="button"
              onClick={() => removeImage(index)}
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-xs font-black text-white hover:bg-red-600"
              aria-label={`${index + 1}. görseli kaldır`}
            >
              ✕
            </button>
            <div className="absolute inset-x-2 bottom-2 flex justify-between gap-2">
              <button
                type="button"
                onClick={() => moveImage(index, -1)}
                disabled={index === 0}
                className="h-8 flex-1 rounded-full bg-black/70 text-xs font-black text-white hover:bg-blue-600 disabled:opacity-30 disabled:hover:bg-black/70"
                aria-label="Öne al"
              >
                ←
              </button>
              <button
                type="button"
                onClick={() => moveImage(index, 1)}
                disabled={index === images.length - 1}
                className="h-8 flex-1 rounded-full bg-black/70 text-xs font-black text-white hover:bg-blue-600 disabled:opacity-30 disabled:hover:bg-black/70"
                aria-label="Arkaya al"
              >
                →
              </button>
            </div>
          </div>
        ))}

        {Array.from({ length: uploadingCount }).map((_, index) => (
          <div
            key={`uploading-${index}`}
            className="flex aspect-[3/4] items-center justify-center rounded-2xl border border-white/10 bg-white/5"
          >
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/10 border-t-red-500" />
          </div>
        ))}

        {remaining > 0 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploadingCount > 0}
            className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.03] text-white/40 transition-colors hover:border-red-500 hover:text-red-500 disabled:opacity-50"
          >
            <span className="text-5xl font-light leading-none">+</span>
            <span className="text-[9px] font-black uppercase tracking-widest">Görsel Ekle</span>
          </button>
        )}
      </div>

      <p className="mt-3 ml-3 text-[10px] font-bold text-white/30">
        Birden fazla görsel seçebilirsin. Okurlar her görsele ayrı yorum yapabilir.
      </p>
    </div>
  );
}
