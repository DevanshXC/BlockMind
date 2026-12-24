/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#04060F",
        navy: {
          950: "#060918",
          900: "#0B1126",
          800: "#121A38",
        },
        electric: {
          400: "#38BDF8",
          500: "#2563EB",
        },
        violetglow: {
          400: "#A78BFA",
          500: "#7C3AED",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
    },
  },
  plugins: [],
};
