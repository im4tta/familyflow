import colors from 'tailwindcss/colors';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  // Hover styles only on devices that really hover: a tap on a phone no longer leaves a button looking hovered.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      // Native type scale. Line heights scale with --lh, which is larger for Khmer (its vowels and subscripts
      // stack above and below the line). Defaults are redefined the same way so existing text-xs/sm/... follow.
      fontSize: {
        xs: ['0.75rem', { lineHeight: 'calc(1rem * var(--lh, 1))' }],
        sm: ['0.875rem', { lineHeight: 'calc(1.25rem * var(--lh, 1))' }],
        base: ['1rem', { lineHeight: 'calc(1.5rem * var(--lh, 1))' }],
        lg: ['1.125rem', { lineHeight: 'calc(1.75rem * var(--lh, 1))' }],
        xl: ['1.25rem', { lineHeight: 'calc(1.75rem * var(--lh, 1))' }],
        '2xl': ['1.5rem', { lineHeight: 'calc(2rem * var(--lh, 1))' }],
        '3xl': ['1.875rem', { lineHeight: 'calc(2.25rem * var(--lh, 1))' }],
        'large-title': ['1.875rem', { lineHeight: 'calc(2.25rem * var(--lh, 1))', letterSpacing: '-0.022em', fontWeight: '700' }],
        title: ['1.375rem', { lineHeight: 'calc(1.75rem * var(--lh, 1))', letterSpacing: '-0.017em', fontWeight: '700' }],
        headline: ['1.0625rem', { lineHeight: 'calc(1.375rem * var(--lh, 1))', letterSpacing: '-0.01em', fontWeight: '600' }],
        body: ['0.9375rem', { lineHeight: 'calc(1.3125rem * var(--lh, 1))' }],
        callout: ['0.875rem', { lineHeight: 'calc(1.25rem * var(--lh, 1))' }],
        footnote: ['0.8125rem', { lineHeight: 'calc(1.125rem * var(--lh, 1))' }],
        caption: ['0.75rem', { lineHeight: 'calc(1rem * var(--lh, 1))' }],
      },
      fontFamily: {
        sans: ['var(--font-family)', 'sans-serif'],
        display: ['var(--font-display)', 'Georgia', 'serif'],
        'display-km': ['var(--font-display-km)', 'sans-serif'],
      },
      borderRadius: {
        xl: 'var(--radius-md)',
        '2xl': 'var(--radius-lg)',
        '3xl': 'var(--radius-xl)',
        full: '9999px',
      },
      colors: {
        primary: {
          DEFAULT: 'rgb(var(--color-primary) / <alpha-value>)',
          50: 'rgb(var(--color-primary) / 0.05)',
          100: 'rgb(var(--color-primary) / 0.1)',
          200: 'rgb(var(--color-primary) / 0.2)',
          300: 'rgb(var(--color-primary) / 0.3)',
          400: 'rgb(var(--color-primary) / 0.5)',
          500: 'rgb(var(--color-primary) / 0.7)',
          600: 'rgb(var(--color-primary) / 0.8)',
          700: 'rgb(var(--color-primary) / 0.9)',
          800: 'rgb(var(--color-primary) / 0.95)',
          900: 'rgb(var(--color-primary) / 1)',
          // A light tint of the accent for filled buttons, active pills and hero cards; always paired with ink text.
          soft: 'rgb(var(--color-primary-soft) / <alpha-value>)',
        },
        // Secondary text and icons. Slate 500 darkened to 6.4:1 on white (AA needs 4.5:1); dark mode uses slate 400 instead.
        slate: { ...colors.slate, 500: '#526074' },
        // Outlines of fields and unchecked boxes: at least 3:1 against the page and cards (WCAG 1.4.11), light and dark.
        edge: { DEFAULT: '#7C879B', dark: '#7B8699' },
        // The deep navy of outlines, pop shadows and text on light pastel fills (the reference designs' "ink").
        ink: '#1B1730',
        // Theme tokens (index.css sets them per theme, light and dark): the page background, raised white controls,
        // the filled-control colour and the text on it, and four pastel card tints.
        canvas: { DEFAULT: 'rgb(var(--canvas) / <alpha-value>)', dark: 'rgb(var(--canvas) / <alpha-value>)' },
        raised: 'rgb(var(--raised) / <alpha-value>)',
        fill: 'rgb(var(--fill) / <alpha-value>)',
        'on-fill': 'rgb(var(--on-fill) / <alpha-value>)',
        // Text on a solid accent (bg-primary): white or ink, chosen per accent and theme by App.tsx.
        'on-primary': 'rgb(var(--on-primary, 255 255 255) / <alpha-value>)',
        tint: {
          lavender: 'rgb(var(--tint-1) / <alpha-value>)',
          sky: 'rgb(var(--tint-2) / <alpha-value>)',
          rose: 'rgb(var(--tint-3) / <alpha-value>)',
          mint: 'rgb(var(--tint-4) / <alpha-value>)',
          'lavender-dark': 'rgb(var(--tint-1) / <alpha-value>)',
          'sky-dark': 'rgb(var(--tint-2) / <alpha-value>)',
          'rose-dark': 'rgb(var(--tint-3) / <alpha-value>)',
          'mint-dark': 'rgb(var(--tint-4) / <alpha-value>)',
        },
        dark: {
          bg: '#0F172A',
          card: '#1E293B',
          input: '#334155',
        },
        // New "Kroma" identity accents — a Cambodian family-ledger palette:
        // lacquerware rust (primary default) and gilded gold (celebration/gas), each
        // with a full 50-900 ramp so they drop in for the old orange/amber ramps.
        rust: {
          DEFAULT: '#C1502E',
          50: '#FBF0EA',
          100: '#F5DDD0',
          200: '#EABCA5',
          300: '#DE9877',
          400: '#D2764F',
          500: '#C1502E',
          600: '#A43F22',
          700: '#82301A',
          800: '#602414',
          900: '#401A0E',
        },
        gilt: {
          DEFAULT: '#C99A4A',
          50: '#FBF4E5',
          100: '#F5E7C7',
          200: '#EBD196',
          300: '#DFB868',
          400: '#D4A857',
          500: '#C99A4A',
          600: '#A87D38',
          700: '#83612A',
          800: '#5E451D',
          900: '#3D2C11',
        },
        moss: '#57705A',
        paper: '#F7F2E9',
      },
      boxShadow: {
        pill: '0 4px 20px -2px rgba(0, 0, 0, 0.1), 0 2px 10px -2px rgba(0, 0, 0, 0.05)',
        glow: '0 0 25px rgb(var(--color-primary) / 0.4)',
        glass: 'var(--shadow-glass)',
        neumorph: '20px 20px 60px #d1d5db, -20px -20px 60px #ffffff',
        'neumorph-dark': '10px 10px 20px #0d1321, -10px -10px 20px #111b33',
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        'float-slow': 'float 10s ease-in-out infinite',
        'fade-in': 'fadeIn 0.5s ease-out forwards',
        'slide-up': 'slideUp 0.5s ease-out forwards',
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'check-flourish': 'checkFlourish 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) forwards',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-15px)' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(20px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        checkFlourish: {
          '0%': { transform: 'scale(0.3) rotate(-20deg)', opacity: '0' },
          '60%': { transform: 'scale(1.2) rotate(10deg)', opacity: '1' },
          '100%': { transform: 'scale(1) rotate(0deg)', opacity: '1' },
        },
      },
      padding: {
        safe: 'env(safe-area-inset-bottom)',
        'safe-top': 'env(safe-area-inset-top)',
      },
    },
  },
  plugins: [],
};
