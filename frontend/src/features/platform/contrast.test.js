import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const css = readFileSync(resolve(process.cwd(), "src/styles/berline-ocean-tokens.css"), "utf8");
import { describe, expect, it } from "vitest";

const token = name => css.match(new RegExp(`--bo-${name}:\\s*([^;]+)`))[1];
const rgb = hex => hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255);
const mix = (front, back, alpha) => back.map((value, i) => value * (1 - alpha) + front[i] * alpha);
const white = rgb("#FFFFFF");
const luminance = color => color.reduce((sum, value, i) => sum + [0.2126, 0.7152, 0.0722][i] * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4), 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const samples = name => {
  const colors = token(name).match(/#[\da-f]{6}/gi).map(rgb);
  return colors.slice(1).flatMap((color, i) => Array.from({ length: 101 }, (_, step) => mix(color, colors[i], step / 100)));
};
const overlays = name => [...token(name).matchAll(/rgba\(([^)]+)\)/g)].map(match => {
  const [r, g, b, alpha] = match[1].split(",").map(Number);
  return { color: [r / 255, g / 255, b / 255], alpha };
});

describe("Contraste de tokens Ocean (texto normal, no certificación WCAG completa)", () => {
  it.each(["primary-gradient", "primary-hover", "primary-active", "danger-gradient", "danger-gradient-hover", "danger-gradient-active", "avatar-gradient", "success-icon-gradient", "mobilebar-gradient"])("%s conserva al menos 4,5:1 con blanco", name => {
    expect(Math.min(...samples(name).map(background => contrast(white, background)))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["nav-gradient", "hero-gradient"])("%s conserva texto y etiquetas incluso bajo la superposición máxima", name => {
    const backgrounds = samples(name).map(base => overlays(name).reverse().reduce((bg, overlay) => mix(overlay.color, bg, overlay.alpha), base));
    for (const background of backgrounds) {
      expect(contrast(rgb(token("text-on-dark-2").trim()), background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(token("text-on-dark-3").trim()), background)).toBeGreaterThanOrEqual(4.5);
      for (const state of name === "nav-gradient" ? ["nav-item-hover", "nav-item-active", "tint-on-dark-hover"] : ["tint-on-dark"]) {
        const overlay = overlays(state)[0];
        expect(contrast(white, mix(overlay.color, background, overlay.alpha))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
