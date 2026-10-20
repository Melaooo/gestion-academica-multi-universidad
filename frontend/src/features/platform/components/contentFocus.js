// Contenedor de las pantallas SuperAdmin (SuperadminArea). Recibe el foco al cambiar de ruta y
// cuando el control que abrió un diálogo desaparece, para que el foco no se pierda en <body>.
export const CONTENT_ID = "superadmin-content";

export function focusContent() {
  document.getElementById(CONTENT_ID)?.focus();
}
