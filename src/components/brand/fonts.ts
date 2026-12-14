import { IBM_Plex_Mono, Instrument_Sans, Schibsted_Grotesk } from "next/font/google";

/**
 * Typefaces (self-hosted by next/font at build time):
 * - Schibsted Grotesk: headings (sturdy, editorial, distinct from UI text)
 * - Instrument Sans: interface and body text (compact, very legible at 13–14 px)
 * - IBM Plex Mono: amounts, invoice numbers and ids (tabular figures)
 * The CSS variables are mapped to font-heading / font-sans / font-mono in globals.css.
 */
const headingFont = Schibsted_Grotesk({
  subsets: ["latin", "latin-ext"],
  variable: "--font-schibsted-grotesk",
  display: "swap",
});

const bodyFont = Instrument_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const monoFont = IBM_Plex_Mono({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

/** Class names that define the font variables; put them on <html>. */
export const fontVariables = `${headingFont.variable} ${bodyFont.variable} ${monoFont.variable}`;
