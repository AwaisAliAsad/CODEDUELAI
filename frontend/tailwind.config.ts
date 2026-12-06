import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#000000",
        surface: { 1: "#181818", 2: "#1F1F1F", 3: "#272727" },
        line: "#313131",
        muted: "#A1A1A1",
        faint: "#6E6E6E",
        accent: { DEFAULT: "#B8F36B", ink: "#0B1400" },
        warn: "#F5C451",
        danger: "#F27272",
      },
      fontFamily: {
        sans: ["var(--font-manrope)", "system-ui", "sans-serif"],
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      maxWidth: {
        hero: "680px",
      },
    },
  },
  plugins: [],
};
export default config;
