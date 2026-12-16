/**
 * Shared image-upload helpers.
 *
 * Development.tsx, Health.tsx and Caregivers.tsx each had their own copy of this
 * exact resize-and-compress logic (three near-identical implementations). This
 * consolidates them into one tested path so every photo/avatar upload in the app
 * validates size and compresses the same way.
 */

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(file);
  });

/** Downscales an image (by longest side) and re-encodes it as a JPEG data URL. */
const compressImage = (dataUrl: string, maxDimension = 800, quality = 0.6): Promise<string> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      if (width > height) {
        if (width > maxDimension) {
          height *= maxDimension / width;
          width = maxDimension;
        }
      } else if (height > maxDimension) {
        width *= maxDimension / height;
        height = maxDimension;
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas is not supported in this browser'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = dataUrl;
  });

/**
 * Validates a picked file's size, reads it, and returns a compressed JPEG data URL
 * ready to store. Throws (with a user-friendly message) if the file is too large.
 */
export const processImageUpload = async (file: File, opts: { maxDimension?: number; quality?: number } = {}): Promise<string> => {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('File size too large. Please select an image under 10MB.');
  }
  const rawDataUrl = await readFileAsDataUrl(file);
  return compressImage(rawDataUrl, opts.maxDimension ?? 800, opts.quality ?? 0.6);
};
