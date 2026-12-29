import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Vercel's servers have no fonts, so text in a drawing came out as empty boxes. This points the
 * image library at the fonts in server/fonts. It must run before the first drawing is converted.
 * The same fonts are used everywhere, so a drawing looks the same locally and on Vercel.
 */
const FONTS = [
  new URL('../fonts/LiberationSans-Regular.ttf', import.meta.url),
  new URL('../fonts/LiberationSans-Bold.ttf', import.meta.url),
];

export function useDrawingFonts() {
  if (process.env.FONTCONFIG_FILE) return;
  try {
    const work = join(tmpdir(), 'catalog-genius-fonts');
    mkdirSync(work, { recursive: true });
    const escape = (path) => path.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
    const file = join(work, 'fonts.conf');
    writeFileSync(file, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
${FONTS.map((url) => `  <dir>${escape(fileURLToPath(new URL('.', url)))}</dir>`)[0]}
  <cachedir>${escape(join(work, 'cache'))}</cachedir>
</fontconfig>
`);
    process.env.FONTCONFIG_FILE = file;
  } catch (err) {
    console.error('drawing.fonts', err);
  }
}
