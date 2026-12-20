import type { MultipartFile } from '@fastify/multipart';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { copyFile, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../config.js';
import { AppError, validation } from './errors.js';

/** Определяем формат по сигнатуре файла, а не по присланному mimetype. */
export async function sniffImage(path: string): Promise<'jpg' | 'png' | 'webp' | null> {
  const fh = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(12), 0, 12, 0);
    if (bytesRead < 12) return null;
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    return null;
  } finally {
    await fh.close();
  }
}

/** Сохраняет загруженный файл в UPLOADS_DIR под случайным именем. Возвращает имя файла. */
export async function saveImage(part: MultipartFile): Promise<string> {
  const id = randomUUID();
  const tmp = join(config.uploadsDir, `${id}.upload`);
  try {
    await pipeline(part.file, createWriteStream(tmp));
    if (part.file.truncated) throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Photo must be under ${config.MAX_UPLOAD_MB} MB`);
    const ext = await sniffImage(tmp);
    if (!ext) throw validation('Photo must be a JPEG, PNG or WebP image');
    const name = `${id}.${ext}`;
    await rename(tmp, join(config.uploadsDir, name));
    return name;
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

export const removeUpload = (name: string) => unlink(join(config.uploadsDir, name)).catch(() => undefined);

/** Копия загруженного файла под новым именем (дублирование мероприятия с обложкой). null — исходника нет. */
export async function copyUpload(name: string): Promise<string | null> {
  const ext = name.split('.').pop();
  if (!ext || !/^(jpg|png|webp)$/.test(ext) || name.includes('/') || name.includes('\\')) return null;
  const copy = `${randomUUID()}.${ext}`;
  try {
    await copyFile(join(config.uploadsDir, name), join(config.uploadsDir, copy));
    return copy;
  } catch {
    return null;
  }
}
