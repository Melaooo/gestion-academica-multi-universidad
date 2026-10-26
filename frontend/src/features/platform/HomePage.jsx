import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, Metric, MetricStrip, Notice, PageActions } from "../../components/ui";
import { ROLE_NAMES } from "./session";
import "./platform.css";

// Métricas del panel por rol: cada una cuenta los registros que devuelve un endpoint existente.
function metricsFor(roles, faculty) {
  const metrics = [];
  if (roles.includes("university_admin")) {
    metrics.push(
      { label: "Facultades", url: "/api/organization/faculties/", caption: "de la universidad" },
      { label: "Usuarios", url: "/api/users/", caption: "de la universidad" },
      { label: "Períodos académicos", url: "/api/academics/periods/", caption: "registrados" },
    );
  }
  if (roles.includes("faculty_admin") && faculty?.id) {
    metrics.push({ label: "Carreras", url: `/api/organization/programs/?faculty=${faculty.id}`, caption: "de tu facultad" });
  }
  if (roles.includes("program_admin")) {
    metrics.push(
      { label: "Cursos", url: "/api/academics/courses/", caption: "de tu carrera" },
      { label: "Secciones", url: "/api/academics/sections/", caption: "de tu carrera" },
    );
  }
  if (roles.includes("professor")) {
    metrics.push({ label: "Mis secciones", url: "/api/academics/my-sections/", caption: "asignadas" });
  }
  if (roles.includes("teaching_assistant") || roles.includes("grader")) {
    metrics.push({ label: "Secciones de apoyo", url: "/api/academics/my-support-sections/", caption: "asignadas" });
  }
  return metrics.slice(0, 4);
}

// Cantidad de registros de una respuesta: una lista, o una página con `count` o `results`.
function countOf(data) {
  if (Array.isArray(data)) return data.length;
  if (typeof data?.count === "number") return data.count;
  if (Array.isArray(data?.results)) return data.results.length;
  return null;
}

// Cuenta los registros de cada endpoint. null mientras carga; si falla, el valor queda sin número.
function useCounts(urls) {
  const key = urls.join("|");
  const [counts, setCounts] = useState({ key, values: {} });

  useEffect(() => {
    let active = true;
    setCounts({ key, values: {} });
    for (const url of key ? key.split("|") : []) {
      apiFetch(url)
        .then((data) => countOf(data))
        .catch(() => null)
        .then((value) => {
          if (active) setCounts((current) => ({ ...current, values: { ...current.values, [url]: { value } } }));
        });
    }
    return () => {
      active = false;
    };
  }, [key]);

  return counts.key === key ? counts.values : {};
}

// Accesos del rol, con los mismos destinos que tenía el inicio.
function linksFor(roles, faculty, program) {
  const links = [];
  if (roles.includes("university_admin")) {
    links.push(
      { to: "/mi-universidad", label: "Mi universidad", description: "Datos y configuración de la universidad." },
      { to: "/facultades", label: "Facultades", description: "Facultades y sus administradores." },
      { to: "/usuarios", label: "Usuarios", description: "Cuentas y roles de la universidad." },
      { to: "/periodos", label: "Períodos académicos", description: "Períodos en los que se dictan los cursos." },
    );
  }
  if (roles.includes("faculty_admin")) {
    links.push({ to: "/mi-facultad", label: `Mi facultad${faculty ? `: ${faculty.name}` : ""}`, description: "Carreras y administradores de la facultad." });
  }
  if (roles.includes("program_admin")) {
    links.push(
      { to: "/mi-carrera", label: `Mi carrera${program ? `: ${program.name}` : ""}`, description: "Datos y equipo de la carrera." },
      { to: "/cursos", label: "Cursos", description: "Cursos de la carrera." },
      { to: "/secciones", label: "Secciones", description: "Secciones de los cursos y sus profesores." },
      { to: "/coordinacion/por-aprobar", label: "Syllabus por aprobar", description: "Propuestas de syllabus pendientes de revisión." },
    );
  }
  if (roles.includes("professor")) {
    links.push(
      { to: "/mis-cursos", label: "Mis cursos", description: "Syllabus y cronograma de tus cursos." },
      { to: "/mis-secciones", label: "Mis secciones", description: "Secciones que dictas y sus estudiantes." },
    );
  }
  if (roles.includes("student") && !roles.includes("professor")) {
    links.push({ to: "/mis-cursos", label: "Mis cursos", description: "Syllabus y cronograma de tus cursos." });
  }
  if (roles.includes("teaching_assistant") || roles.includes("grader")) {
    links.push({ to: "/secciones-de-apoyo", label: "Secciones de apoyo", description: "Secciones en las que apoyas al profesor." });
  }
  return links;
}

// Panel de un usuario institucional (E1-10), con la opción de cerrar sesión (E1-11): métricas
// de su rol y los accesos a sus pantallas. Justo después de iniciar sesión invita a cambiar
// la contraseña (E1-29); el aviso se puede omitir.
export default function HomePage() {
  const { session, logout } = useOutletContext();
  const { email, university, roles, faculty, program } = session.user;
  const [leaving, setLeaving] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  usePageTitle("Panel", [{ label: "Inicio" }]);

  // LoginPage marca la navegación con passwordPrompt. Omitir la borra del historial, para
  // que el aviso no vuelva al recargar ni al regresar a esta pantalla.
  const passwordPrompt = location.state?.passwordPrompt === true;
  const dismissPasswordPrompt = () => navigate(location.pathname, { replace: true, state: null });

  const metrics = metricsFor(roles, faculty);
  const counts = useCounts(metrics.map((metric) => metric.url));
  const links = linksFor(roles, faculty, program);
  const roleNames = roles.map((role) => ROLE_NAMES[role] ?? role).join(", ") || "sin rol asignado";

  async function handleLogout() {
    setLeaving(true);
    try {
      await logout();
    } catch {
      setLeaving(false);
    }
  }

  return (
    <div className="sga-page">
      {passwordPrompt && (
        <Notice
          tone="warning"
          title="Te recomendamos cambiar tu contraseña"
          action={
            <div className="sga-platform-actions">
              <Button variant="secondary" to="/mi-cuenta/contrasena">
                Cambiar contraseña
              </Button>
              <Button variant="ghost" onClick={dismissPasswordPrompt}>
                Omitir
              </Button>
            </div>
          }
        >
          Si todavía usas la contraseña con la que te registraron, cámbiala por una que solo tú conozcas.
        </Notice>
      )}
      <Notice tone="info" title={university.name}>
        Sesión iniciada como {email} · {roleNames}
      </Notice>

      {metrics.length > 0 && (
        <MetricStrip>
          {metrics.map((metric) => {
            const result = counts[metric.url];
            return (
              <Metric
                key={metric.url}
                label={metric.label}
                loading={!result}
                value={result?.value ?? <span className="sga-dash">—</span>}
                caption={metric.caption}
              />
            );
          })}
        </MetricStrip>
      )}

      <Card title="Accesos">
        {links.length > 0 ? (
          <ul className="sga-platform-links">
            {links.map((link) => (
              <li key={link.to}>
                <Link className="sga-link" to={link.to}>
                  {link.label}
                </Link>
                <p className="sga-meta">{link.description}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sga-muted">Tu cuenta todavía no tiene pantallas asignadas.</p>
        )}
      </Card>

      <PageActions>
        <Button variant="secondary" icon="logout" pending={leaving} onClick={handleLogout}>
          Cerrar sesión
        </Button>
      </PageActions>
    </div>
  );
}
