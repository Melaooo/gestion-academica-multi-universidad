// Pie de acciones de una pantalla o formulario: botón primario primero, secundario después,
// 12 px entre ellos y 24 px por encima. `note` es un texto gris a la derecha (por ejemplo,
// «4 de 42 profesores seleccionados»).
export default function PageActions({ children, note, className = "" }) {
  return (
    <div className={`sga-page-actions ${className}`.trim()}>
      <div className="sga-page-actions__buttons">{children}</div>
      {note && <p className="sga-page-actions__note">{note}</p>}
    </div>
  );
}
