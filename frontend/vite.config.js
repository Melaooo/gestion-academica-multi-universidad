import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // En desarrollo, /api se redirige al backend: frontend y API quedan en el
    // mismo origen y la cookie de sesión funciona sin configurar CORS.
    // changeOrigin: false conserva el Host del navegador; si Vite lo cambiara,
    // Django rechazaría el CSRF porque el Origin no coincidiría.
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: false },
    },
  },
  // Pruebas con Vitest (archivos *.test.js o *.test.jsx). jsdom simula el
  // navegador para probar componentes de React.
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.js"],
  },
});
