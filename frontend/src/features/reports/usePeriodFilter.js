import { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { isSuperadmin } from "../platform/session";

// Las universidades entre las que elige el SuperAdmin (solo él puede pedirlas).
const UNIVERSITIES_URL = "/api/institutions/universities/";
// Cada reporte pide los períodos a su propia API: los del Admin de Universidad (E10-05, E10-06) son
// todos los de su universidad, y los del Admin de Facultad (E10-04), solo los que tienen cursos de su
// facultad más el período por defecto.
const PERIODS_URLS = {
  university: "/api/reports/university/periods/",
  faculty: "/api/reports/faculty/periods/",
};
// Valor de `?period=` para «todos los períodos»: sin `?period=` se usa el período por defecto.
const ALL_PERIODS = "all";

// El período que muestra el reporte: el de la URL si existe entre los que ofrece la API, «todos» si la
// URL dice `all` y el reporte lo permite (`allowAll`), y si no, el que la API marca por defecto (el
// activo más cercano a hoy, punto 17). Si ninguno lo es, los reportes con «todos» muestran todos, y
// los que no lo tienen (E10-04), el más reciente. Devuelve el id como texto, o "" para «todos los
// períodos» (o si no hay ningún período que elegir).
function resolvePeriod(periods, requested, allowAll) {
  if (allowAll && requested === ALL_PERIODS) return "";
  if (periods.some((period) => String(period.id) === requested)) return requested;
  const fallback = periods.find((period) => period.is_default) ?? (allowAll ? null : periods[0]);
  return fallback ? String(fallback.id) : "";
}

// Los parámetros de la URL sin los vacíos: un `null` o un "" no debe llegar como `?university=null`.
function cleanParams(values) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value));
}

// `{ university: "3", period: "12" }` -> `?university=3&period=12`, o "" si no queda ninguno.
function toQuery(values) {
  const query = new URLSearchParams(cleanParams(values)).toString();
  return query ? `?${query}` : "";
}

// El período (y, para el SuperAdmin, la universidad) que muestran los reportes. `scope` es
// "university" para los del Admin de Universidad (E10-05, E10-06), que ofrecen «Todos los períodos»,
// y "faculty" para los del Admin de Facultad (E10-04), que no.
//
// Los filtros viven en la URL (`?university=3&period=12` o `?period=all`), no en el estado de la
// pantalla, para que al pasar de una lista a su detalle se mantengan, y para poder recargar o
// compartir el reporte sin perderlos. `period` es null mientras no se sabe cuál es (los períodos aún
// no llegan, o el SuperAdmin aún no elige universidad): la pantalla no debe pedir datos hasta
// entonces, y si `needsUniversity` es true, debe mostrar solo los filtros. `attempt` también
// dispara el fetch propio de cada pantalla, así que un solo `retry()` recarga los filtros y los datos
// juntos.
export function usePeriodFilter(scope = "university") {
  const { session } = useOutletContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const allowAll = scope === "university";
  // Solo el SuperAdmin elige universidad: el Admin de Universidad ve siempre la suya, y la API le
  // ignora `?university=`. Sin ella el reporte no se pide, para no mezclar universidades.
  const chooseUniversity = scope === "university" && isSuperadmin(session);
  const [universities, setUniversities] = useState(null);
  // Los períodos junto con la universidad a la que pertenecen: al cambiar de universidad, los de la
  // anterior no se usan mientras llegan los nuevos.
  const [loaded, setLoaded] = useState({ university: null, periods: null });
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!chooseUniversity) return;
    apiFetch(UNIVERSITIES_URL).then(setUniversities).catch(setLoadError);
  }, [chooseUniversity, attempt]);

  // La universidad elegida, como texto: null si quien consulta no elige universidad, y "" si el
  // SuperAdmin aún no elige una o la de la URL no existe.
  const requestedUniversity = searchParams.get("university") ?? "";
  const university = !chooseUniversity
    ? null
    : universities?.some((item) => String(item.id) === requestedUniversity)
      ? requestedUniversity
      : "";
  const waiting = chooseUniversity && (universities === null || university === "");
  const needsUniversity = chooseUniversity && universities !== null && university === "";

  useEffect(() => {
    if (waiting) return undefined;

    // Si la universidad cambia antes de que lleguen los períodos, la respuesta anterior se descarta.
    let current = true;
    apiFetch(`${PERIODS_URLS[scope]}${toQuery({ university })}`)
      .then((periods) => {
        if (!current) return;
        setLoaded({ university, periods });
        setLoadError(null);
      })
      .catch((failure) => {
        if (current) setLoadError(failure);
      });
    return () => {
      current = false;
    };
  }, [scope, university, waiting, attempt]);

  const periods = !waiting && loaded.university === university ? loaded.periods : null;
  const period = periods === null ? null : resolvePeriod(periods, searchParams.get("period"), allowAll);

  // Elegir un filtro reemplaza la entrada del historial: cambiar un filtro no es una página nueva.
  // Cambiar el período conserva la universidad elegida.
  function setPeriod(value) {
    setSearchParams(cleanParams({ university, period: value === "" ? ALL_PERIODS : value }), { replace: true });
  }

  // Cambiar la universidad borra el período: uno de otra universidad no sirve, y queda el período por
  // defecto de la nueva.
  function setUniversity(value) {
    setSearchParams(cleanParams({ university: value }), { replace: true });
  }

  function retry() {
    setLoadError(null);
    setAttempt((current) => current + 1);
  }

  return {
    universities,
    university,
    setUniversity,
    needsUniversity,
    periods,
    period,
    setPeriod,
    // Para pedir datos a la API: `?university=3&period=12`, sin `period` si son todos los períodos y
    // sin `university` si quien consulta no la elige.
    apiQuery: toQuery({ university, period }),
    // Para los enlaces a otra pantalla del reporte, que deben conservar la universidad y el período.
    linkQuery: toQuery({ university, period: period === "" && allowAll ? ALL_PERIODS : period }),
    loadError,
    retry,
    attempt,
  };
}
