import { Link, useOutletContext } from "react-router-dom";

// Barra superior de la feature: breadcrumb navegable + título a la izquierda, usuario
// a la derecha, igual que el mockup de Figma (J1 · Directorio de profesores).
// `breadcrumb` es una lista de { label, to? }; el segmento actual no lleva `to`.
export default function OrgTopbar({ breadcrumb, title }) {
  const { session } = useOutletContext();
  const { email } = session.user;
  const initials = email.slice(0, 2).toUpperCase();

  return (
    <div className="org-topbar">
      <div>
        <p className="org-breadcrumb">
          {breadcrumb.map((item, index) => (
            <span key={index}>
              {index > 0 && " / "}
              {item.to ? (
                <Link className="org-breadcrumb-link" to={item.to}>
                  {item.label}
                </Link>
              ) : (
                item.label
              )}
            </span>
          ))}
        </p>
        <h2 className="org-title">{title}</h2>
      </div>
      <div className="org-user">
        <span className="org-avatar">{initials}</span>
        <span className="org-user-name">{email}</span>
      </div>
    </div>
  );
}
