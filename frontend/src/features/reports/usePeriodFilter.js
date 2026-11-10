import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { apiFetch } from "../../api/client";

const PERIODS_URL = "/api/reports/university/periods/";
// Valor de `?period=` para «todos los períodos»: sin `?period=` se usa el período por defecto.
const ALL_PERIODS = "all";

// El período que muestra el reporte: el de la URL si existe entre los de la universidad, «todos» si la
// URL dice `all`, y si no, el que la API marca por defecto (el activo más cercano a hoy, punto 17).
// Devuelve el id como texto, o "" para «todos los períodos».
function resolvePeriod(periods, requested) {
  if (requested === ALL_PERIODS) return "";
  if (periods.some((period) => String(period.id) === requested)) return requested;
  const fallback = periods.find((period) => period.is_default);
  return fallback ? String(fallback.id) : "";
}

// Los períodos de la universidad y el que está elegido en los reportes del Admin de Universidad
// (E10-05). El período vive en la URL (`?period=12` o `?period=all`), no en el estado de la pantalla,
// para que al pasar de las facultades a los cursos de una facultad se mantenga, y para poder recargar
// o compartir el reporte sin perderlo. `period` es null mientras no se sabe cuál es (los períodos aún
// no llegan): la pantalla no debe pedir datos hasta entonces. `attempt` también dispara el fetch
// propio de cada pantalla, así que un solo `retry()` recarga los períodos y los datos juntos.
export function usePeriodFilter() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [periods, setPeriods] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch(PERIODS_URL)
      .then((loaded) => {
        setPeriods(loaded);
        setLoadError(null);
      })
      .catch(setLoadError);
  }, [attempt]);

  const period = periods === null ? null : resolvePeriod(periods, searchParams.get("period"));

  // Elegir un período reemplaza la entrada del historial: cambiar un filtro no es una página nueva.
  function setPeriod(value) {
    setSearchParams({ period: value === "" ? ALL_PERIODS : value }, { replace: true });
  }

  function retry() {
    setLoadError(null);
    setAttempt((current) => current + 1);
  }

  return {
    periods,
    period,
    setPeriod,
    // Para pedir datos a la API: `?period=12`, o nada si son todos los períodos.
    apiQuery: period ? `?period=${period}` : "",
    // Para los enlaces a otra pantalla del reporte, que deben conservar el período elegido.
    linkQuery: period === null ? "" : `?period=${period === "" ? ALL_PERIODS : period}`,
    loadError,
    retry,
    attempt,
  };
}
