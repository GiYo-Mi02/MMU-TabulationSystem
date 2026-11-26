/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        org: {
          red: "#b83232", // Soft Crimson Red (eye-friendly)
          "red-dark": "#4a1010", // Deep Crimson
          "red-header": "#6b1818", // Soft Red Header
          "red-light": "#d64545", // Light Red Accent
          silver: "#c0c0c0", // Main Silver
          "silver-light": "#f0f0f0",
          "silver-dark": "#71717a",
          teal: "#12BFBF", // Hint of Teal
          "teal-deep": "#007f7f", // Muted Teal Accent
          dark: "#12161a", // Neutral Dark Background
          card: "#1a1f26", // Dark Slate Card
          border: "#2d3540", // Slate Border
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
      },
      fontFamily: {
        serif: ["Cabinet Grotesk", "Outfit", "sans-serif"],
        heading: ["Cabinet Grotesk", "Outfit", "sans-serif"],
        sans: ["Outfit", "system-ui", "sans-serif"],
        body: ["Outfit", "system-ui", "sans-serif"],
      },
      borderRadius: {
        lg: "8px",
        md: "4px",
        sm: "2px",
      },
    },
  },
  plugins: [],
};
