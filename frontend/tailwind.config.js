/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        navy: {
          950: '#0B1220',
          900: '#111C30',
          800: '#17243A',
          750: '#1D2D48',
          border: '#29384F',
        },
        accent: {
          blue: '#3978F6',
          cyan: '#22D3EE',
          purple: '#8B5CF6',
        },
        status: {
          green: '#16A36A',
          amber: '#F5A623',
          red: '#EF4444',
        },
      },
    },
  },
  plugins: [],
};
