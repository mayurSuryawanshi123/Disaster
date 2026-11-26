import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  safelist: [
    "bg-green-50",
    "bg-green-600",
    "text-green-700",
    "border-green-200",
    "bg-amber-50",
    "bg-amber-500",
    "text-amber-800",
    "border-amber-200",
    "bg-orange-50",
    "bg-orange-500",
    "text-orange-700",
    "border-orange-200",
    "bg-red-50",
    "bg-red-600",
    "text-red-700",
    "border-red-200",
    "bg-blue-50",
    "bg-blue-600",
    "text-blue-700",
    "border-blue-200",
    "bg-zinc-50",
    "bg-zinc-400",
    "text-zinc-700",
    "border-zinc-200",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "-apple-system", "sans-serif"],
      },
      colors: {
        background: "rgb(var(--background))",
        surface: "rgb(var(--surface))",
        card: "rgb(var(--surface))",
        border: "rgb(var(--border))",
        primary: {
          DEFAULT: "rgb(var(--primary))",
          foreground: "rgb(var(--primary-foreground))",
        },
      },
      borderRadius: {
        card: "8px",
        input: "8px",
        control: "6px",
      },
    },
  },
  plugins: [],
};
export default config;
