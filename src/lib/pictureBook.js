// Resimli kitap bölümleri: içerik, sıralı görsellerden oluşan bir HTML'dir.
// Her görsel ayrı bir <p> içinde durur; böylece paragraf yorum sistemi
// her görsel için ayrı yorum alanı sunar.

export const PICTURE_BOOK_MAX_IMAGES = 100;

function escapeAttribute(value) {
  return `${value ?? ''}`
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildPictureBookContent(images = []) {
  return images
    .filter(image => image?.url)
    .map((image, index) => {
      const width = Number(image.width) > 0 ? ` width="${Math.round(image.width)}"` : '';
      const height = Number(image.height) > 0 ? ` height="${Math.round(image.height)}"` : '';
      return `<p><img src="${escapeAttribute(image.url)}" alt="Görsel ${index + 1}"${width}${height}></p>`;
    })
    .join('');
}

export function parsePictureBookContent(content = '') {
  const images = [];
  const pattern = /<img\b[^>]*>/gi;
  let match;

  while ((match = pattern.exec(content || '')) !== null) {
    const tag = match[0];
    const src = tag.match(/\bsrc="([^"]+)"/i)?.[1];
    if (!src) continue;

    const width = Number.parseInt(tag.match(/\bwidth="(\d+)"/i)?.[1] || '', 10);
    const height = Number.parseInt(tag.match(/\bheight="(\d+)"/i)?.[1] || '', 10);

    images.push({
      url: src.replace(/&amp;/g, '&'),
      width: Number.isFinite(width) ? width : 0,
      height: Number.isFinite(height) ? height : 0,
    });
  }

  return images;
}

export function getPictureBookErrorMessage(error, fallback) {
  const message = `${error?.message || ''}`;
  if (message.includes('PICTURE_BOOK_IMAGE_REQUIRED')) {
    return 'En az bir görsel eklemelisin.';
  }
  if (message.includes('PICTURE_BOOK_TOO_MANY_IMAGES')) {
    return 'Bir bölüme en fazla 100 görsel ekleyebilirsin.';
  }
  if (message.includes('row-level security') || message.includes('Unauthorized')) {
    return 'Görsel yükleme izni yok. Veritabanı güncellemesi (SQL) çalıştırılmış olmalı.';
  }
  return `${fallback}: ${message || 'Bilinmeyen hata'}`;
}
