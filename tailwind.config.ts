import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: '#2a5fd0',
        'brand-tint': '#eef2fd',
        'brand-tint2': '#e7ecf9',
        'app-bg': '#f6f7f9',
        surface: '#ffffff',
        'surface2': '#fbfbfc',
        border: '#e6e8ec',
        'border2': '#eef0f3',
        'border3': '#f1f2f5',
        'text-main': '#181b1f',
        'text-muted': '#828993',
        'text-muted2': '#9aa0aa',
        'text-mid': '#3f4651',
        'text-mid2': '#646b75',
        paid: '#2a7a48',
        'paid-bg': '#e9f6ee',
        warning: '#9a6212',
        'warning-bg': '#fdf2e3',
        danger: '#b3322b',
        'danger-bg': '#fcecec',
        partial: '#6b4bc4',
        'partial-bg': '#f1edfb',
      },
      fontFamily: {
        sans: ['Hanken Grotesk', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Courier New', 'monospace'],
      },
      borderRadius: {
        chip: '99px',
        card: '12px',
        'card-lg': '14px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(0,0,0,.08)',
      },
    },
  },
  plugins: [],
}

export default config
