// Avatar de iniciales. El tono sale de un hash del nombre, así una misma persona
// siempre lleva el mismo color. `name` puede ser un nombre o un correo.
export function initialsOf(name = "") {
  const clean = name.includes("@") ? name.split("@")[0].replace(/[._-]+/g, " ") : name;
  const parts = clean.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function toneOf(name = "") {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return (hash % 5) + 1;
}

export default function Avatar({ name = "", size = "md", className = "", ...props }) {
  return (
    <span
      className={`sga-avatar sga-avatar--${size} sga-avatar--tone-${toneOf(name)} ${className}`.trim()}
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      {initialsOf(name)}
    </span>
  );
}
