import type { Config } from "tailwindcss";

// Every colour comes from the CSS variables in app/globals.css, so each class works in light and dark.
// The palette names are kept so existing classes keep working; their meaning is fixed by the design system
// (Midnight Emerald): slate = neutrals with a pine tint, emerald = Deep Pine to Emerald Mint (brand, links,
// money in, success), blue = Elegant Gold (highlights, selection, info, money out in charts),
// amber = warning orange, rose = negative and danger.
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const scale = (name: string) => Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--${name}-${s}) / <alpha-value>)`]));
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}", "./lib/**/*.{js,ts,jsx,tsx}"],
  theme: {
    colors: {
      transparent: "transparent", current: "currentColor", inherit: "inherit",
      // "white" is the surface colour (white in light, dark grey in dark); text on coloured fills uses on-brand / on-danger.
      white: v("surface"), black: "rgb(0 0 0 / <alpha-value>)",
      slate: scale("slate"), emerald: scale("emerald"), rose: scale("rose"), amber: scale("amber"), blue: scale("blue"),
      page: v("page"), surface: v("surface"), ink: v("ink"),
      brand: v("brand"), "brand-edge": v("brand-edge"), "on-brand": v("on-brand"),
      danger: v("danger"), "on-danger": v("on-danger"),
      mint: v("mint"), pine: v("pine"), gold: v("gold"), focus: v("focus"), toast: v("toast"), "on-toast": v("on-toast"),
    },
    fontSize: {
      // Nothing smaller than 13px. Large sizes are tracked tighter, small sizes slightly wider.
      xs: ["13px", { lineHeight: "18px", letterSpacing: "0.1px" }],
      sm: ["15px", { lineHeight: "21px" }],
      base: ["17px", { lineHeight: "24px" }],
      lg: ["20px", { lineHeight: "26px", letterSpacing: "-0.2px" }],
      xl: ["24px", { lineHeight: "30px", letterSpacing: "-0.3px" }],
      "2xl": ["28px", { lineHeight: "34px", letterSpacing: "-0.5px" }],
      "3xl": ["32px", { lineHeight: "38px", letterSpacing: "-0.6px" }],
      "4xl": ["44px", { lineHeight: "48px", letterSpacing: "-1px" }],
    },
    extend: {
      fontWeight: { extrabold: "700", black: "700" },
      borderRadius: { DEFAULT: "6px", md: "8px", lg: "10px", xl: "14px", "2xl": "20px" },
      // No shadows: layers are separated by hairline outlines.
      boxShadow: { sm: "none", DEFAULT: "none", md: "none", lg: "none", xl: "none", "2xl": "none" },
      transitionTimingFunction: { out: "cubic-bezier(0.23, 1, 0.32, 1)" },
    },
  },
  plugins: [],
};
export default config;
