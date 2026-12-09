import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#008060",
          dark: "#006e52",
          light: "#e3f1df",
          mid: "#aee9d1",
        },
        page: "#f1f2f4",
        sidebar: "#ebebeb",
        surface: "#ffffff",
        border: {
          DEFAULT: "#e1e3e5",
          strong: "#c9cccf",
        },
        tx: {
          primary: "#202223",
          secondary: "#4a4a4a",
          muted: "#6d7175",
        },
        background: "var(--bg-page)",
        foreground: "var(--text-primary)",
        muted: {
          DEFAULT: "var(--text-secondary)",
          foreground: "var(--text-muted)",
        },
        primary: "var(--brand)",
        accent: "var(--brand)",
        success: "var(--success)",
        warning: "var(--warning)",
        danger: "var(--danger)",
      },
      borderRadius: {
        DEFAULT: "12px",
        xl: "12px",
        lg: "10px",
        md: "8px",
        sm: "6px",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["ui-monospace", "SF Mono", "Menlo", "Monaco", "Consolas", "monospace"],
      },
      boxShadow: {
        sm: "0 1px 2px 0 rgba(0, 0, 0, 0.04)",
        card: "0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.03)",
        dropdown: "0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -4px rgba(0, 0, 0, 0.05)",
        modal: "0 20px 25px -5px rgba(0, 0, 0, 0.12), 0 8px 10px -6px rgba(0, 0, 0, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
