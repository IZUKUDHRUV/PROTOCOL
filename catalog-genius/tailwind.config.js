/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        pine: {
          50: '#EFF6F2',
          100: '#D8E8DF',
          600: '#21523D',
          700: '#1B4332',
          800: '#143628',
        },
        stonebg: '#F7F6F2',
        hairline: '#E5E2DC',
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(28, 25, 23, 0.05)',
        elevated: '0 12px 28px -6px rgba(28, 25, 23, 0.12)',
      },
    },
  },
  plugins: [],
};
