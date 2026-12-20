import type { Config } from "tailwindcss";

const config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "Segoe UI", "system-ui", "sans-serif"],
        // No serif in the product: any leftover font-serif renders in the UI face.
        serif: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SF Mono", "Consolas", "monospace"],
        // Marketing site only: a light text serif for body copy and one italic phrase per headline.
        display: ["var(--font-display)", "Georgia", "serif"],
        headline: ["var(--font-headline)", "var(--font-serif)", "Georgia", "serif"],
      },
      colors: {
        // ---- Room & Record: product tokens (values in globals.css) ----
        // Paper (light, default), Night paper (dark variant) and Studio (the
        // room, always dark) all define these same names, so a component
        // styled once renders correctly on whichever surface it sits in.
        canvas: "rgb(var(--sy-canvas) / <alpha-value>)",
        sheet: "rgb(var(--sy-sheet) / <alpha-value>)",
        sunken: "rgb(var(--sy-sunken) / <alpha-value>)",
        tile: "rgb(var(--sy-tile) / <alpha-value>)",
        raised: "rgb(var(--sy-raised) / <alpha-value>)",
        hairline: {
          DEFAULT: "rgb(var(--sy-hairline) / <alpha-value>)",
          strong: "rgb(var(--sy-hairline-strong) / <alpha-value>)",
        },
        content: {
          DEFAULT: "rgb(var(--sy-content) / <alpha-value>)",
          2: "rgb(var(--sy-content-2) / <alpha-value>)",
          3: "rgb(var(--sy-content-3) / <alpha-value>)",
        },
        brand: { DEFAULT: "rgb(var(--sy-brand) / <alpha-value>)", on: "rgb(var(--sy-on-brand) / <alpha-value>)" },
        signal: {
          DEFAULT: "rgb(var(--sy-signal) / <alpha-value>)",
          soft: "rgb(var(--sy-signal-soft) / <alpha-value>)",
          on: "rgb(var(--sy-on-signal) / <alpha-value>)",
        },
        float: "rgb(var(--sy-float) / <alpha-value>)",
        mint: { DEFAULT: "rgb(var(--sy-mint) / <alpha-value>)", on: "rgb(var(--sy-on-mint) / <alpha-value>)" },
        gold: { DEFAULT: "rgb(var(--sy-gold) / <alpha-value>)", on: "rgb(var(--sy-on-gold) / <alpha-value>)" },
        danger: "rgb(var(--sy-danger) / <alpha-value>)",
        ok: "rgb(var(--sy-ok) / <alpha-value>)",
        warn: "rgb(var(--sy-warn) / <alpha-value>)",
        // Semantic tokens (values live in globals.css)
        ink: "rgb(var(--ink) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        "line-strong": "rgb(var(--line-strong) / <alpha-value>)",
        fg: "rgb(var(--fg) / <alpha-value>)",
        accent: "rgb(var(--violet) / <alpha-value>)",
        live: "rgb(var(--live) / <alpha-value>)",
        // Landing-page violet family, evolved from the Syntra accent #CB3CFF
        plum: {
          950: "#0A0212",
          900: "#14061D",
          800: "#220A2E",
          700: "#33103F",
        },
        wine: "#4B1246",
        ultra: "#7B2FE0",
        mauve: "#A47BB5",
        lav: "#EBDDF5",
        paper: "#F3ECF5",
        // Legacy tokens used by the existing dashboard
        dark: {
          1: "#01000F",
          2: "#CB3CFF",
          3: "#000519",
          4: "#040019",
          5: "#05001E",
        },
        blue: {
          1: "#0E78F9",
        },
        sky: {
          1: "#C9DDFF",
          2: "#ECF0FF",
          3: "#F5FCFF",
        },
        orange: {
          1: "#FF742E",
        },
        purple: {
          1: "#830EF9",
        },
        yellow: {
          1: "#F9A90E",
        },
      },
      keyframes: {
        "pulse-live": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.35" },
        },
        rise: {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "slide-down": {
          from: { opacity: "0", transform: "translateY(-6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "wait-dot": {
          "0%, 100%": { transform: "scale(1)", opacity: "0.5" },
          "50%": { transform: "scale(1.35)", opacity: "1" },
        },
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      borderRadius: {
        panel: "22px",
        card: "16px",
      },
      // No shadows in the product: depth comes from surface tone and borders.
      boxShadow: {
        raised: "none",
        float: "none",
      },
      transitionTimingFunction: {
        enter: "cubic-bezier(.2,.8,.2,1)",
        exit: "cubic-bezier(.4,0,1,1)",
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "pulse-live": "pulse-live 2s ease-in-out infinite",
        rise: "rise 160ms cubic-bezier(.2,.8,.2,1) both",
        "slide-down": "slide-down 200ms cubic-bezier(.2,.8,.2,1) both",
        "wait-dot": "wait-dot 1.6s ease-in-out infinite",
      },
    },
  },
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  plugins: [require("tailwindcss-animate")],
} satisfies Config;

export default config;
