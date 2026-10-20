import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";

const STAFF_URL = "/api/academics/my-program/staff/";

// Planta docente de la carrera del Admin de Carrera (E2-09), cargada una sola vez para
// ofrecer a esos profesores en cada sección de la lista (E2-15). `enabled` en falso no pide
// nada: el SuperAdmin no tiene carrera propia y la API de la planta es solo del Admin de Carrera.
// `staff` es null mientras carga; cada elemento es { id, professor: { id, email, full_name } }.
export default function useTeachingStaff(enabled = true) {
  const [staff, setStaff] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    apiFetch(STAFF_URL)
      .then(setStaff)
      .catch(() => setError("No se pudo cargar la planta docente."));
  }, [enabled]);

  return { staff, error };
}
