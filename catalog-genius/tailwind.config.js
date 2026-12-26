/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '"Space Grotesk"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Bebas Neue"', '"Oswald"', 'Impact', 'sans-serif'],
        serif: ['"Bebas Neue"', '"Oswald"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        noire: {
          black: '#0A0A0A',
          surface: '#121212',
          elevated: '#1A1A1A',
          studio: '#2A2A2A',
          footer: '#0E0E0E',
          border: '#262626',
          borderStrong: '#333333',
          divider: '#1F1F1F',
          muted: '#8E8E93',
          mutedLight: '#A1A1AA',
        },
      },
      boxShadow: {
        card: '0 0 0 1px rgba(255, 255, 255, 0.04)',
        elevated: '0 24px 48px -12px rgba(0, 0, 0, 0.85)',
      },
    },
  },
  plugins: [],
};
