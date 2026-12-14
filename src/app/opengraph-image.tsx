import { ImageResponse } from "next/og";
import { BRAND_COLORS, LOGO_MARK_PATHS, WORDMARK_LAYOUT } from "@/components/brand/logo";

/**
 * Default Open Graph image for every page that does not define its own.
 * Pure brand artwork (no data, no environment), so it is generated once.
 */

export const dynamic = "force-static";
export const alt = "FORGE: Build. Connect. Earn.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK_SIZE = 112;
const WORDMARK_HEIGHT = 64;

export default function OpenGraphImage() {
  const wordmarkWidth = Math.round((WORDMARK_LAYOUT.width / WORDMARK_LAYOUT.height) * WORDMARK_HEIGHT);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "88px 96px",
          backgroundColor: BRAND_COLORS.ink,
          color: BRAND_COLORS.paper,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          <svg width={MARK_SIZE} height={MARK_SIZE} viewBox="0 0 32 32">
            <path fill={BRAND_COLORS.paper} d={LOGO_MARK_PATHS.frame} />
            <path fill={BRAND_COLORS.emberBright} d={LOGO_MARK_PATHS.spark} />
          </svg>
          <svg
            width={wordmarkWidth}
            height={WORDMARK_HEIGHT}
            viewBox={`0 0 ${WORDMARK_LAYOUT.width} ${WORDMARK_LAYOUT.height}`}
          >
            {WORDMARK_LAYOUT.glyphs.map((glyph) => (
              <path key={glyph.x} fill={BRAND_COLORS.paper} transform={`translate(${glyph.x} 0)`} d={glyph.d} />
            ))}
          </svg>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>
            Build. Connect. Earn.
          </div>
          <div style={{ display: "flex", fontSize: 32, color: "#a0a5ac", lineHeight: 1.3 }}>
            The freelance marketplace for clients and independent professionals.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ display: "flex", width: 56, height: 6, backgroundColor: BRAND_COLORS.emberBright }} />
          <div style={{ display: "flex", fontSize: 26, color: "#a0a5ac" }}>
            Post jobs · Send proposals · Manage contracts
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
