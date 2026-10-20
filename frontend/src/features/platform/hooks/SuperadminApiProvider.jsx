import { createContext, useCallback, useEffect, useRef } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { apiFetch } from "../../../api/client";
import { isSuperadmin } from "../session";

export const SuperadminApiContext = createContext(null);
export const cancelledRequest = () => Object.assign(new Error("Solicitud administrativa descartada"), { name: "AbortError" });

// E1-01/E1-02: comprobar la sesión ante un 403 sin confundirlo con permisos o CSRF.
export default function SuperadminApiProvider({ children }) {
  const { setSession } = useOutletContext();
  const navigate = useNavigate();
  const mounted = useRef(false);
  const invalidated = useRef(false);
  const checking = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const isActive = useCallback(() => mounted.current && !invalidated.current, []);

  const request = useCallback(async (path, options, { notifyExpiry = true } = {}) => {
    try {
      const data = await apiFetch(path, options);
      if (!isActive()) throw cancelledRequest();
      return data;
    } catch (error) {
      if (!isActive()) throw cancelledRequest();
      if (error.status === 403) {
        // Una sola comprobación compartida cuando varias solicitudes fallan a la vez.
        checking.current ??= apiFetch("/api/accounts/session/");
        const check = checking.current;
        let verified, verificationError;
        try { verified = await check; }
        catch (checkError) { verificationError = checkError; }
        finally { if (checking.current === check) checking.current = null; }
        if (!isActive()) throw cancelledRequest();
        // Conservar la sesión cuando la conexión impide comprobarla.
        if (verificationError && !verificationError.status) {
          throw Object.assign(new Error("No se pudo comprobar la sesión"), { code: "SESSION_CHECK_NETWORK_ERROR" });
        }
        if (verified && !isSuperadmin(verified)) {
          invalidated.current = true;
          setSession(verified, { expired: notifyExpiry });
          navigate("/superadmin/login", { replace: true });
          throw cancelledRequest();
        }
      }
      throw error;
    }
  }, [isActive, navigate, setSession]);

  return <SuperadminApiContext.Provider value={{ request, isActive }}>{children}</SuperadminApiContext.Provider>;
}
