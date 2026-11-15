import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";

const UNIVERSITIES_URL = "/api/reports/universities/";
const PERIODS_URL = "/api/reports/periods/";

// Universidades y período de los reportes del Directorio (E10-02, E10-03): lo comparten todas
// las pantallas de reports/ (el resumen y el de desempeño docente), para no repetir ni la carga
// de los filtros ni su estado. `attempt` también dispara el fetch propio de cada pantalla, así
// que un solo reintento (retry()) recarga filtros y datos juntos.
export function useReportFilters() {
  const [universities, setUniversities] = useState(null);
  const [periods, setPeriods] = useState(null);
  const [university, setUniversityState] = useState("");
  const [period, setPeriod] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch(UNIVERSITIES_URL)
      .then(setUniversities)
      .catch(() => setLoadError(true));
  }, [attempt]);

  useEffect(() => {
    const query = university ? `?university=${university}` : "";
    apiFetch(`${PERIODS_URL}${query}`)
      .then(setPeriods)
      .catch(() => setLoadError(true));
  }, [university, attempt]);

  // Un período de otra universidad deja de ser válido: se limpia para no filtrar por él.
  function setUniversity(value) {
    setUniversityState(value);
    setPeriod("");
  }

  function reportError() {
    setLoadError(true);
  }

  function retry() {
    setLoadError(false);
    setAttempt((n) => n + 1);
  }

  return { universities, periods, university, setUniversity, period, setPeriod, loadError, reportError, retry, attempt };
}
