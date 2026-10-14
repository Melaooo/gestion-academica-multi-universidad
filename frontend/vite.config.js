import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // En desarrollo, /api se redirige al backend: frontend y API quedan en el
    // mismo origen y la cookie de sesión funciona sin configurar CORS.
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
});
