/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0b0b0f',
        panel: '#08080c',
        cyan: '#22d3ee',
        lime: '#86c74a',
        // Body copy and quiet labels. Both pass WCAG AA on the ink background.
        soft: '#c6cbd4',
        mute: '#9ca4b1',
        warn: '#fbbf24',
        danger: '#fca5a5',
      },
      fontFamily: {
        display: ['var(--font-orbitron)', 'sans-serif'],
        sans: ['var(--font-space-grotesk)', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
