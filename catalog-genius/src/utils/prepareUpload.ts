const MAX_SIDE = 2048;

/** Shrinks a photo in the browser, because Vercel refuses request bodies above 4.5 MB. */
export async function prepareUpload(file: File, alsoAccept: string[] = []): Promise<{ dataUrl: string; mimeType: string; fileName: string }> {
  if (!['image/jpeg', 'image/png', 'image/webp', ...alsoAccept].includes(file.type)) {
    throw new Error(`${file.name} is not a JPEG, PNG or WebP image.`);
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} could not be read as an image.`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot prepare images for upload.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    mimeType: 'image/jpeg',
    fileName: file.name.replace(/\.\w+$/, '.jpg'),
  };
}
