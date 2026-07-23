/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ae: {
            bg: '#1e1e1e', panel: '#252526', surface: '#2d2d30',
            border: '#3e3e42', hover: '#3e3e42', active: '#094771',
            accent: '#007acc', text: '#cccccc', muted: '#858585',
            dark: '#0e0e0e', timeline: '#1a1a1a', track: '#2a2d2e',
            trackAlt: '#252829', ruler: '#3c3c3c', keyframe: '#f0a030',
            purple: '#7c4dff', blue: '#4fc3f7', red: '#e74c3c',
            green: '#2ecc71', orange: '#f39c12',
        }
      },
      fontSize: { '2xs': '10px', }
    },
  },
  plugins: [],
}
