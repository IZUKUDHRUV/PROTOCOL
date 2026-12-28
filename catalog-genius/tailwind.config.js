/** @type {import('tailwindcss').Config} */
// Colours are RGB channels defined in src/index.css, so opacity modifiers (bg-sandstone/60) work.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['var(--font-serif)', '"Playfair Display"', 'Georgia', 'serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: token('canvas'),
        surface: token('surface'),
        sandstone: token('sandstone'),
        paper: token('paper'),
        line: { DEFAULT: token('line'), strong: token('line-strong') },
        espresso: token('espresso'),
        muted: token('muted'),
        terracotta: {
          DEFAULT: token('terracotta'),
          hover: token('terracotta-hover'),
          deep: token('terracotta-deep'),
        },
        gold: { DEFAULT: token('gold'), tint: token('gold-tint'), ink: token('gold-ink') },
        success: { DEFAULT: token('success'), tint: token('success-tint'), line: token('success-line') },
        warning: token('warning'),
        danger: { DEFAULT: token('danger'), tint: token('danger-tint'), line: token('danger-line') },
        overlay: token('overlay'),
      },
      letterSpacing: { tight: '-0.02em' },
      boxShadow: {
        soft: '0 1px 2px rgba(42, 33, 27, 0.04)',
        lift: '0 12px 32px rgba(42, 33, 27, 0.06)',
      },
    },
  },
  plugins: [],
};
