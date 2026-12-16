/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '"Manrope"', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['"Playfair Display"', '"Cormorant Garamond"', 'Georgia', 'serif'],
        display: ['"Playfair Display"', '"Cormorant Garamond"', 'Georgia', 'serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        ivory: '#F8F7F3',
        sand: '#EEECE5',
        ink: '#191919',
        mutedink: '#77736D',
        copper: {
          DEFAULT: '#A85D35',
          dark: '#8E4D2B',
        },
        borderwarm: '#E4E0D8',
        successgreen: '#38845A',
        sale: '#B83C32',
        pine: {
          50: '#EDF5F0',
          100: '#D4E6DC',
          600: '#38845A',
          700: '#2E6F4B',
          800: '#191919',
        },
        stonebg: '#F8F7F3',
        hairline: '#E4E0D8',
      },
      boxShadow: {
        card: '0 2px 10px -3px rgba(25, 25, 25, 0.05), 0 1px 2px rgba(25, 25, 25, 0.03)',
        elevated: '0 20px 44px -12px rgba(25, 25, 25, 0.14)',
      },
    },
  },
  plugins: [],
};
