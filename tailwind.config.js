/** @type {import('tailwindcss').Config} */

// KitapLab tasarım sistemi — koyu, uygulama tarzı
// - "gray": soğuk, hafif mor tonlu nötr skala (koyu arayüzde derinlik verir)
// - "red": canlı marka kırmızısı
// - "black": saf siyah yerine gece siyahı

const ink = {
  50: '#f7f7f9',
  100: '#eeeef2',
  200: '#dedee5',
  300: '#c4c4cf',
  400: '#9393a3',
  500: '#6c6c7d',
  600: '#52525f',
  700: '#3c3c47',
  800: '#26262f',
  900: '#17171d',
  950: '#0e0e13',
};

const brand = {
  50: '#fff1f2',
  100: '#ffe1e3',
  200: '#ffc8cc',
  300: '#ffa1a8',
  400: '#ff6b76',
  500: '#fb3f4d',
  600: '#e8202f',
  700: '#c31524',
  800: '#a11522',
  900: '#861823',
  950: '#49070d',
};

module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        trabzon: '#39A2DB',
        primary: brand[600],
        gray: ink,
        red: brand,
        black: '#09090c',
        paper: '#f5f5f7',
        night: '#09090c',
        surface: {
          DEFAULT: '#ffffff',
          dark: '#131318',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['var(--font-serif)', 'ui-serif', 'Georgia', 'serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      fontWeight: {
        // Inter 900 çok ağır duruyordu; tüm "font-black" başlıklar biraz yumuşar.
        black: '800',
      },
      boxShadow: {
        sm: '0 1px 2px rgba(0, 0, 0, 0.05)',
        DEFAULT: '0 1px 3px rgba(0, 0, 0, 0.07), 0 1px 2px rgba(0, 0, 0, 0.04)',
        md: '0 4px 12px -2px rgba(0, 0, 0, 0.08), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        lg: '0 10px 24px -6px rgba(0, 0, 0, 0.10), 0 4px 8px -4px rgba(0, 0, 0, 0.05)',
        xl: '0 18px 40px -12px rgba(0, 0, 0, 0.14), 0 6px 12px -6px rgba(0, 0, 0, 0.06)',
        '2xl': '0 28px 60px -18px rgba(0, 0, 0, 0.22)',
        cover: '0 1px 2px rgba(0,0,0,.10), 0 8px 18px -6px rgba(0,0,0,.28)',
        glow: '0 10px 40px -10px rgba(232, 32, 47, 0.55)',
        'cover-lg': '0 2px 4px rgba(0,0,0,.10), 0 22px 40px -14px rgba(0,0,0,.45)',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
        spring: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
      },
      keyframes: {
        'page-in': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'sheet-up': {
          from: { opacity: '0', transform: 'translateY(16px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(-6px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        shimmer: {
          from: { backgroundPosition: '200% 0' },
          to: { backgroundPosition: '-200% 0' },
        },
      },
      animation: {
        'page-in': 'page-in 360ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'sheet-up': 'sheet-up 280ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'pop-in': 'pop-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'fade-in': 'fade-in 200ms ease-out both',
        shimmer: 'shimmer 1.6s linear infinite',
      },
    },
  },
  plugins: [],
};
