import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  ErrorBlock,
  FilterChips,
  Notice,
  SearchBar,
  StatusChip,
} from "../../components/ui";
import { ROLE_NAMES } from "../platform/session";
import "./users.css";

// Roles en el orden en que se ofrecen como filtro. Profesor y alumno siempre; ayudante y
// corrector si la universidad los usa (E1-09); el resto solo si algún usuario los tiene.
const ROLE_ORDER = ["university_admin", "faculty_admin", "program_admin", "professor", "teaching_assistant", "grader", "student"];
const BASE_ROLES = ["professor", "student"];
// La tabla muestra como mucho estas filas; con más, el buscador y los filtros acotan la lista.
const PAGE_LIMIT = 50;
const SUPPORT_ROLES = ["teaching_assistant", "grader"];

const STATUS_OPTIONS = [
  { value: "", label: "Todos" },
  { value: "true", label: "Activos" },
  { value: "false", label: "Desactivados" },
];

// Texto sin mayúsculas ni tildes, para buscar «maria» y encontrar «María».
function normalize(text = "") {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Usuarios registrados en la universidad, con sus roles y su estado (E1-26), el enlace
// para editarlos (E1-27) y los botones para desactivarlos y reactivarlos (E1-28).
// El estado se filtra en la API (?active=); el rol y la búsqueda, sobre la lista cargada.
export default function UsersPage() {
  const { session } = useOutletContext();
  const location = useLocation();
  const { university, roles } = session.user;
  const isAdmin = roles.includes("university_admin");
  const [role, setRole] = useState("");
  const [active, setActive] = useState("");
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [actionError, setActionError] = useState(null);
  // Usuario que se va a desactivar (pendiente de confirmar).
  const [confirming, setConfirming] = useState(null);
  const [pendingId, setPendingId] = useState(null);

  usePageTitle("Usuarios", [{ label: "Inicio", to: "/inicio" }, { label: "Usuarios" }]);

  useEffect(() => {
    if (!isAdmin) {
      return undefined;
    }
    let current = true;
    const params = active ? `?active=${active}` : "";
    setLoadError(null);
    apiFetch(`/api/users/${params}`)
      .then((data) => {
        if (current) setUsers(data);
      })
      .catch(() => {
        if (current) setLoadError("No se pudieron cargar los usuarios.");
      });
    return () => {
      current = false;
    };
  }, [isAdmin, active, attempt]);

  const roleOptions = useMemo(() => {
    const offered = university.uses_support_roles ? [...BASE_ROLES, ...SUPPORT_ROLES] : BASE_ROLES;
    const count = (value) => (users ? users.filter((user) => user.roles.includes(value)).length : undefined);
    const shown = ROLE_ORDER.filter((value) => offered.includes(value) || value === role || count(value) > 0);
    return [
      { value: "", label: "Todos", count: users?.length },
      ...shown.map((value) => ({ value, label: ROLE_NAMES[value] ?? value, count: count(value) })),
    ];
  }, [users, role, university.uses_support_roles]);

  const visibleUsers = useMemo(() => {
    if (!users) return [];
    const search = normalize(query.trim());
    return users.filter(
      (user) =>
        (!role || user.roles.includes(role)) &&
        (!search || normalize(user.full_name).includes(search) || normalize(user.email).includes(search)),
    );
  }, [users, role, query]);

  if (!isAdmin) {
    return <Navigate to="/inicio" replace />;
  }

  async function changeStatus(user) {
    const action = user.is_active ? "deactivate" : "activate";
    setActionError(null);
    setPendingId(user.id);
    try {
      const updated = await apiFetch(`/api/users/${user.id}/${action}/`, { method: "POST" });
      // Con un filtro de estado puesto, el usuario que ya no coincide sale de la tabla.
      setUsers((current) =>
        current
          .map((item) => (item.id === updated.id ? updated : item))
          .filter((item) => !active || item.is_active === (active === "true")),
      );
      setConfirming(null);
    } catch (err) {
      setActionError(err.data?.detail ?? "No se pudo cambiar el estado del usuario.");
    }
    setPendingId(null);
  }

  function clearFilters() {
    setRole("");
    setQuery("");
  }

  const filtered = Boolean(role || query.trim());

  const columns = [
    {
      key: "user",
      label: "Usuario",
      render: (user) => (
        <span className="sga-table__cell-main">
          <Avatar name={user.full_name || user.email} size="sm" />
          <span>
            {user.full_name}
            <span className="sga-table__sub">{user.email}</span>
          </span>
        </span>
      ),
    },
    { key: "rut", label: "RUT", render: (user) => <span className="sga-num">{user.rut}</span> },
    {
      key: "roles",
      label: "Roles",
      render: (user) => user.roles.map((value) => ROLE_NAMES[value] ?? value).join(" · "),
    },
    {
      key: "status",
      label: "Estado",
      render: (user) => (
        <StatusChip tone={user.is_active ? "success" : "neutral"}>{user.is_active ? "Activo" : "Desactivado"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (user) => (
        <div className="sga-table__actions">
          <Button variant="ghost" to={`/usuarios/${user.id}/editar`} aria-label={`Editar a ${user.full_name}`}>
            Editar
          </Button>
          <Button
            variant="ghost"
            pending={pendingId === user.id && !confirming}
            disabled={pendingId !== null}
            aria-label={`${user.is_active ? "Desactivar" : "Reactivar"} a ${user.full_name}`}
            onClick={() => {
              setActionError(null);
              if (user.is_active) {
                setConfirming(user);
              } else {
                changeStatus(user);
              }
            }}
          >
            {user.is_active ? "Desactivar" : "Reactivar"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="sga-page">
      {location.state?.message && <Notice tone="success">{location.state.message}</Notice>}

      <section className="sga-page__section">
        <SearchBar
          label="Buscar usuarios"
          placeholder="Buscar por nombre o correo…"
          value={query}
          onChange={setQuery}
          actions={
            <Button icon="plus" to="/usuarios/nuevo">
              Nuevo usuario
            </Button>
          }
        />
        <div className="sga-users-filters">
          <FilterChips label="Rol" options={roleOptions} value={role} onChange={setRole} />
          <FilterChips label="Estado" options={STATUS_OPTIONS} value={active} onChange={setActive} />
        </div>

        {actionError && !confirming && <Notice tone="danger">{actionError}</Notice>}

        {loadError ? (
          <Card>
            <ErrorBlock message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
          </Card>
        ) : (
          <Card flush>
            <DataTable
              caption={`Usuarios de ${university.name}`}
              columns={columns}
              rows={visibleUsers.slice(0, PAGE_LIMIT)}
              loading={users === null}
              empty={
                users?.length && filtered
                  ? "Ningún usuario coincide con la búsqueda o el filtro."
                  : "No hay usuarios que mostrar."
              }
              emptyAction={users?.length && filtered ? { label: "Limpiar filtros", onClick: clearFilters } : undefined}
            />
          </Card>
        )}

        {users && !loadError && (
          <p className="sga-meta sga-num" role="status" aria-live="polite">
            {visibleUsers.length} de {users.length} {users.length === 1 ? "usuario" : "usuarios"}
            {visibleUsers.length > PAGE_LIMIT && ` · Mostrando ${PAGE_LIMIT} de ${visibleUsers.length}; busca para acotar`}
          </p>
        )}
      </section>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? `¿Desactivar a ${confirming.full_name}?` : ""}
        description="No podrá iniciar sesión ni recibir nuevas asignaciones. Su perfil, sus roles y su historia académica se conservan."
        confirmLabel="Desactivar usuario"
        tone="danger"
        pending={pendingId !== null}
        error={confirming ? actionError : null}
        onConfirm={() => changeStatus(confirming)}
        onCancel={() => {
          setConfirming(null);
          setActionError(null);
        }}
      />
    </div>
  );
}
