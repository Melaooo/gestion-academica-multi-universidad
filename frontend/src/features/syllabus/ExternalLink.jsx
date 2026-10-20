import { Icon } from "../../components/ui";

// Enlace que abre en otra pestaña (el PDF del syllabus): lleva el ícono «external» y lo avisa
// a los lectores de pantalla. `className` cambia el aspecto (por defecto, `sga-link`).
// El espacio va fuera del texto oculto para que el nombre accesible quede «… (abre en otra pestaña)».
export default function ExternalLink({ href, className = "sga-link", children }) {
  return (
    <a className={`${className} sga-syllabus-external`} href={href} target="_blank" rel="noreferrer">
      {children}{" "}
      <Icon name="external" size={14} />
      <span className="sga-sr-only">(abre en otra pestaña)</span>
    </a>
  );
}
