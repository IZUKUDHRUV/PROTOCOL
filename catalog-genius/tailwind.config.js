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
        esale: {
          bg: '#0F0F0F',
          card: '#181818',
          elevated: '#202020',
          border: '#262626',
          lime: '#E6FF4F',
          olive: '#D4F03C',
          muted: '#8E8E93',
          text: '#F5F5F5',
        },
        forma: {
          bg: '#05080B',
          surface: '#0B1117',
          elevated: '#101922',
          cyan: '#00D4FF',
          cyanBright: '#00E5FF',
          border: 'rgba(0, 212, 255, 0.25)',
        },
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
        card: '0 0 0 1px rgba(255, 255, 255, 0.05)',
        elevated: '0 24px 48px -12px rgba(0, 0, 0, 0.85)',
        cyanGlow: '0 0 24px rgba(0, 212, 255, 0.22)',
        limeGlow: '0 0 22px rgba(230, 255, 79, 0.18)',
      },
    },
  },
  plugins: [],
};
