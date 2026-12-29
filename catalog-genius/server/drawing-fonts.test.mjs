import assert from 'node:assert/strict';
import { it } from 'node:test';
import sharp from 'sharp';
import { toStoreFile } from './services/productImages.mjs';

const draw = async (text, font = 'sans-serif', weight = 400) => {
  const buffer = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><text x="10" y="40" font-family="${font}" font-weight="${weight}" font-size="30">${text}</text></svg>`);
  const { buffer: png } = await toStoreFile({ buffer, mimeType: 'image/svg+xml', bytes: buffer.length, width: 120, height: 60 });
  return (await sharp(png).raw().toBuffer()).toString('base64');
};

it('draws real letters in converted drawings, using the fonts that ship with the app', async () => {
  assert.match(process.env.FONTCONFIG_FILE, /catalog-genius-fonts/);
  // Without a font every letter is the same empty box, so different letters would look alike.
  const pictures = await Promise.all(['E', 'F', '₹', '8'].map((c) => draw(c)));
  assert.equal(new Set(pictures).size, 4);
  assert.notEqual(await draw('E', 'sans-serif', 700), pictures[0], 'bold text uses the bold font');
  assert.equal(await draw('E', 'A font nobody has'), pictures[0], 'an unknown font falls back');
});
