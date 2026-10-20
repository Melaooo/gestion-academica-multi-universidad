import { useEffect, useState } from "react";
import useSuperadminApi from "./useSuperadminApi";

// Descarta respuestas antiguas al cambiar de ruta o reintentar una consulta.
export default function useUniversityResource(path) {
  const { request } = useSuperadminApi();
  const [result, setResult] = useState({ path, data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResult({ path, data: null, error: null });
    request(path)
      .then((data) => { if (active) setResult({ path, data, error: null }); })
      .catch((error) => { if (active && error.name !== "AbortError") setResult({ path, data: null, error }); });
    return () => { active = false; };
  }, [path, attempt, request]);

  const current = result.path === path ? result : { data: null, error: null };
  return {
    ...current,
    retry: () => setAttempt((value) => value + 1),
    setData: (update) => setResult((previous) => ({
      ...previous,
      data: typeof update === "function" ? update(previous.data) : update,
    })),
  };
}
