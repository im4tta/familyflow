import { QUIET, qrMatrix } from '@shared/qr';

/** Copies text to the clipboard. False when the browser refuses (an old browser, or no permission). */
export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/** A QR code as a PNG image (for saving, or sending to someone who will print it). */
export const qrPngBlob = (text: string, scale = 10): Promise<Blob | null> => {
  const m = qrMatrix(text);
  const px = (m.length + QUIET * 2) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = '#000';
  for (const [r, row] of m.entries()) for (const [c, dark] of row.entries()) if (dark) ctx.fillRect((c + QUIET) * scale, (r + QUIET) * scale, scale, scale);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
};

/**
 * Hands a link, a text or a picture to the phone's share sheet (Telegram, WhatsApp, Messages...). False when the browser has no share
 * sheet (a desktop), so the caller can fall back to copying.
 */
export const nativeShare = async (data: { title?: string; text?: string; url?: string; files?: File[] }): Promise<boolean> => {
  if (!navigator.share) return false;
  if (data.files?.length && !navigator.canShare?.({ files: data.files })) return false;
  try {
    await navigator.share(data);
    return true;
  } catch (e) {
    // Closing the sheet without choosing anyone is not a failure.
    return (e as Error).name === 'AbortError';
  }
};
