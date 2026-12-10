/**
 * Фото с телефона весят 3–12 МБ. Перед загрузкой уменьшаем до 1600 px по длинной стороне
 * и перекодируем в JPEG — загрузка быстрая даже по мобильному интернету, а Telegram
 * всё равно сжимает фото в посте. Если браузер не смог декодировать файл — отправляем как есть.
 */
const MAX_SIDE = 1600;
const QUALITY = 0.86;

export async function prepareImage(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}
