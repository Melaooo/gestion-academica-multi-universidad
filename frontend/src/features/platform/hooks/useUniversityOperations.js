import { useEffect, useRef, useState } from "react";
import useSuperadminApi from "./useSuperadminApi";
import { adminError } from "../components/adminErrors";

const URL = "/api/institutions/universities/";
export const ACTIONS = {
  deactivate: { label: "Desactivar universidad", success: "desactivada", danger: true },
  activate: { label: "Reactivar universidad", success: "reactivada" },
  remove: { label: "Eliminar universidad", success: "eliminada", danger: true },
};

// Una sola implementación para el directorio y el detalle. El consumidor actualiza su recurso.
export default function useUniversityOperations(onChanged) {
  const { request, isActive } = useSuperadminApi();
  const [operation, setOperation] = useState(null);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function selectOperation(action, university) {
    if (inFlight.current) return;
    setActionError(null);
    setNotice(null);
    setOperation({ action, university });
  }

  async function confirmOperation() {
    if (inFlight.current || !operation) return;
    inFlight.current = true;
    setPending(true);
    setActionError(null);
    const { action, university } = operation;
    try {
      if (action === "remove") {
        await request(`${URL}${university.id}/`, { method: "DELETE" });
        if (!mounted.current) return;
        onChanged({ action, university });
      } else {
        const updated = await request(`${URL}${university.id}/${action}/`, { method: "POST" });
        if (!mounted.current) return;
        onChanged({ action, university: updated });
      }
      setNotice(`${university.name}: universidad ${ACTIONS[action].success} correctamente.`);
      setOperation(null);
    } catch (err) {
      if (!mounted.current || !isActive()) return;
      setActionError(adminError(err));
    } finally {
      inFlight.current = false;
      if (mounted.current && isActive()) setPending(false);
    }
  }

  return { operation, pending, actionError, notice, setNotice, selectOperation, confirmOperation, cancelOperation: () => { if (!inFlight.current) setOperation(null); } };
}
