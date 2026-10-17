import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { ROLE_NAMES } from "../platform/session";

const FILTER_ROLES = ["professor", "student", "teaching_assistant", "grader"];

// Usuarios registrados en la universidad, con sus roles y su estado (E1-26), y el enlace
// para editarlos (E1-27) y los botones para desactivarlos y reactivarlos (E1-28).
export default function UsersPage() {
  const { session } = useOutletContext();
  const location = useLocation();
  const { university, roles } = session.user;
  const isAdmin = roles.includes("university_admin");
  // Los ayudantes y correctores solo se ofrecen como filtro si la universidad los usa (E1-09).
  const filterRoles = university.uses_support_roles ? FILTER_ROLES : FILTER_ROLES.slice(0, 2);
  const [role, setRole] = useState("");
  const [active, setActive] = useState("");
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isAdmin) {
      return;
    }
    const params = new URLSearchParams();
    if (role) {
      params.set("role", role);
    }
    if (active) {
      params.set("active", active);
    }
    const query = params.toString();
    setError(null);
    apiFetch(`/api/users/${query && `?${query}`}`)
      .then(setUsers)
      .catch(() => setError("No se pudieron cargar los usuarios."));
  }, [isAdmin, role, active]);

  if (!isAdmin) {
    return <Navigate to="/inicio" replace />;
  }

  async function handleToggleActive(user) {
    const action = user.is_active ? "deactivate" : "activate";
    if (user.is_active && !window.confirm(`¿Desactivar a ${user.full_name}? No podrá iniciar sesión.`)) {
      return;
    }
    setError(null);
    try {
      const updated = await apiFetch(`/api/users/${user.id}/${action}/`, { method: "POST" });
      // Con un filtro de estado puesto, el usuario que ya no coincide sale de la tabla.
      setUsers((current) =>
        current
          .map((item) => (item.id === updated.id ? updated : item))
          .filter((item) => !active || item.is_active === (active === "true")),
      );
    } catch {
      setError("No se pudo cambiar el estado del usuario.");
    }
  }

  return (
    <section>
      <p>
        <Link to="/inicio">Volver al inicio</Link>
      </p>
      <h2>Usuarios de {university.name}</h2>
      <p>
        <Link to="/usuarios/nuevo">Registrar usuario</Link>
      </p>
      <p>
        <label>
          Rol{" "}
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">Todos</option>
            {filterRoles.map((value) => (
              <option key={value} value={value}>
                {ROLE_NAMES[value]}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Estado{" "}
          <select value={active} onChange={(event) => setActive(event.target.value)}>
            <option value="">Todos</option>
            <option value="true">Activos</option>
            <option value="false">Desactivados</option>
          </select>
        </label>
      </p>
      {location.state?.message && <p role="status">{location.state.message}</p>}
      {error && <p role="alert">{error}</p>}
      {users === null && !error && <p>Cargando…</p>}
      {users && users.length === 0 && <p>No hay usuarios que mostrar.</p>}
      {users && users.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>RUT</th>
              <th>Roles</th>
              <th>Estado</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>{user.full_name}</td>
                <td>{user.email}</td>
                <td>{user.rut}</td>
                <td>{user.roles.map((value) => ROLE_NAMES[value] ?? value).join(", ")}</td>
                <td>{user.is_active ? "Activo" : "Desactivado"}</td>
                <td>
                  <Link to={`/usuarios/${user.id}/editar`}>Editar</Link>{" "}
                  <button type="button" onClick={() => handleToggleActive(user)}>
                    {user.is_active ? "Desactivar" : "Reactivar"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
