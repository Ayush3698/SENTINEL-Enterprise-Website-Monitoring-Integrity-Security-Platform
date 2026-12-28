/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        border: 'var(--color-border)',
        input: 'var(--color-input-bg)',
        ring: 'var(--color-accent)',
        background: 'var(--color-canvas)',
        foreground: 'var(--color-text-primary)',

        // Refined Matte Dark (Linear + GitHub Dark) semantic tokens
        canvas: 'var(--color-canvas)',
        chrome: 'var(--color-chrome)',
        surface: 'var(--color-surface)',
        hover: 'var(--color-hover)',
        line: 'var(--color-border)',
        'line-strong': 'var(--color-border-strong)',
        'line-subtle': 'var(--color-border-subtle)',
        ink: 'var(--color-text-primary)',
        'ink-secondary': 'var(--color-text-secondary)',
        'ink-muted': 'var(--color-text-muted)',
        'input-bg': 'var(--color-input-bg)',
        'accent-blue': {
          DEFAULT: 'var(--color-accent)',
          hover: 'var(--color-accent-hover)',
        },
        ok: 'var(--color-ok)',
        warn: 'var(--color-warn)',
        crit: 'var(--color-crit)',
        info: 'var(--color-info)',

        primary: {
          DEFAULT: 'var(--color-accent)',
          foreground: '#FFFFFF',
        },
        secondary: {
          DEFAULT: 'var(--color-hover)',
          foreground: 'var(--color-text-primary)',
        },
        destructive: {
          DEFAULT: 'var(--color-crit)',
          foreground: '#FFFFFF',
        },
        warning: {
          DEFAULT: 'var(--color-warn)',
          foreground: '#0D0F13',
        },
        muted: {
          DEFAULT: 'var(--color-chrome)',
          foreground: 'var(--color-text-muted)',
        },
        accent: {
          DEFAULT: 'var(--color-hover)',
          foreground: 'var(--color-text-primary)',
        },
        popover: {
          DEFAULT: 'var(--color-surface)',
          foreground: 'var(--color-text-primary)',
        },
        card: {
          DEFAULT: 'var(--color-surface)',
          foreground: 'var(--color-text-primary)',
        },

        // Remapped legacy navy scale to matte charcoal tokens for seamless full-app consistency
        navy: {
          950: '#0D0F13',
          900: '#111318',
          850: '#161920',
          800: '#1C2029',
          700: '#262B36',
          600: '#2B313D',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        sm: '4px',
        md: '6px',
        lg: '8px',
        xl: '8px',
      },
    },
  },
  plugins: [],
};
