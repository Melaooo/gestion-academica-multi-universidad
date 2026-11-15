import { useEffect } from "react";

// Paletas de colores que puede elegir una universidad (E1-30), en el orden en que se ofrecen.
// Las claves son las de institutions.Palette; los colores de cada una están en
// src/styles/tokens.css, en los bloques [data-palette="<clave>"].
export const PALETTES = [
  { value: "terracotta", label: "Terracota" },
  { value: "blue", label: "Azul" },
  { value: "teal", label: "Petróleo" },
  { value: "green", label: "Verde" },
  { value: "burgundy", label: "Burdeo" },
  { value: "violet", label: "Violeta" },
];

export const DEFAULT_PALETTE = "terracotta";

// Nombre de una paleta para mostrarlo; una clave desconocida se muestra tal cual.
export function paletteLabel(value) {
  return PALETTES.find((palette) => palette.value === value)?.label ?? value;
}

// Aplica a toda la interfaz la paleta de la universidad de la sesión: pone su clave en
// <html data-palette>, y tokens.css cambia los colores de acento y del rail. Sin sesión, o para
// quien no tiene universidad (SuperAdmin y Directorio), la quita y quedan los colores por
// defecto. Así, al cerrar sesión o al entrar con otra cuenta no quedan los colores de otra
// universidad.
// `session` es la respuesta de /api/accounts/session/, o null mientras se consulta.
export function useUniversityPalette(session) {
  const palette = session?.authenticated ? session.user.university?.palette : undefined;

  useEffect(() => {
    if (!palette) return undefined;
    const root = document.documentElement;
    root.dataset.palette = palette;
    return () => {
      delete root.dataset.palette;
    };
  }, [palette]);
}
