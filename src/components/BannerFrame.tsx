"use client";

import { buildBannerDocument } from "@/lib/cardDocument";

/* The same move CardIframe makes for the model's card: the banner SVG is
   untrusted model output, so it renders inside a fully sandboxed iframe —
   sandbox="" means no scripts and no same-origin rights at all, so any CSS
   or animation the model wrote stays inside the frame and can never restyle
   the app's own UI. SMIL and CSS animation are not script, so they still run.

   The viewBox contract is 420x180, so the host pins the aspect ratio instead
   of measuring height from inside the frame. */
export function BannerFrame({ svg }: { svg: string }) {
  return (
    <iframe
      title="Pathway illustration"
      srcDoc={buildBannerDocument(svg)}
      sandbox=""
      className="block w-full border-0 bg-transparent"
      style={{ aspectRatio: "420 / 180" }}
    />
  );
}
