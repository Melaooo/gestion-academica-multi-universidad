import { useCallback, useContext, useEffect, useRef } from "react";
import { cancelledRequest, SuperadminApiContext } from "./SuperadminApiProvider";

// Cada consumidor descarta también sus respuestas después de abandonar la pantalla.
export default function useSuperadminApi() {
  const context = useContext(SuperadminApiContext);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const isActive = useCallback(() => mounted.current && context.isActive(), [context.isActive]);
  const request = useCallback(async (...args) => {
    try {
      const data = await context.request(...args);
      if (!isActive()) throw cancelledRequest();
      return data;
    } catch (error) {
      if (!isActive()) throw cancelledRequest();
      throw error;
    }
  }, [context.request, isActive]);
  return { request, isActive };
}
