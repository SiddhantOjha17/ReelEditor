// Look presets shared by the caption builder and the thumbnail builder, so a cover matches the video's captions.
// Keys: font_family, font_weight, uppercase, size, hero_size, min_size, color, stroke_px, stroke_color, shadow,
// emphasis ("block" | "color" | "none"), accent, accent_text, reveal.
export const PRESETS = {
  // neutral default: readable on anything, no decoration beyond an outline
  clean: { font_family: "Poppins", font_weight: 700, uppercase: false, size: 72, hero_size: 92, min_size: 40, color: "#ffffff", stroke_px: 8, stroke_color: "rgba(8,10,14,0.92)", shadow: "0 6px 18px rgba(0,0,0,0.42)", emphasis: "color", accent: "#FFD21F", accent_text: "#0b0d10", reveal: "word" },
  // heavy condensed capitals, key words on a colour block
  "bold-block": { font_family: "Oswald", font_weight: 700, uppercase: true, size: 84, hero_size: 104, min_size: 44, color: "#ffffff", stroke_px: 8, stroke_color: "rgba(8,10,14,0.92)", shadow: "0 6px 18px rgba(0,0,0,0.42)", emphasis: "block", accent: "#FFD21F", accent_text: "#0b0d10", reveal: "word" },
  // calm sentence case, soft shadow, no outline, no emphasis styling
  "minimal-shadow": { font_family: "Lato", font_weight: 500, uppercase: false, size: 60, hero_size: 76, min_size: 36, color: "#ffffff", stroke_px: 0, stroke_color: "transparent", shadow: "0 2px 8px rgba(0,0,0,0.55)", emphasis: "none", accent: "#ffffff", accent_text: "#ffffff", reveal: "group" },
};
