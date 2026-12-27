/**
 * Pick or take a photo and shrink it to something worth keeping.
 *
 * Photos are stored as JPEG data URLs beside the training data, and travel
 * inside the backup JSON, so size matters: a 12 MP original is ~4 MB, this is
 * ~100 KB and still legible full-screen on a phone.
 */

import { el } from './dom.js';

const MAX_SIDE = 900;
const QUALITY = 0.72;

function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', QUALITY));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file is not a photo this phone can read.'));
    };
    img.src = url;
  });
}

/**
 * A hidden file input plus the function that opens it. iOS only opens the
 * picker from inside a tap, and offers both the camera and the library when
 * `capture` is not set, so the caller keeps this in the page and calls `open`
 * directly from its tap handler.
 */
export function photoPicker({ onPhoto, onError }) {
  const input = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, dataset: { photoInput: '' } });
  // Shrinking takes a moment on a phone. `ready` lets Save wait for it.
  let working = Promise.resolve();
  const take = async (f) => {
    try {
      onPhoto(await shrink(f));
    } catch (e) {
      onError?.(e);
    }
  };
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) working = take(f);
  });
  return { input, open: () => input.click(), ready: () => working };
}
