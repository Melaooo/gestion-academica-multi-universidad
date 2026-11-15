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
    // Cobertura con V8: `npm run test:coverage`. Mide el código de la aplicación (src/), sin los
    // propios archivos de prueba. El resumen sale en la terminal y el detalle por archivo en
    // coverage/index.html (carpeta ignorada por git).
    coverage: {
      provider: "v8",
      include: ["src/**/*.{js,jsx}"],
      // Sin los archivos de prueba ni sus apoyos (testUtils, fixtures y la carpeta test/).
      exclude: [
        "src/**/*.test.{js,jsx}",
        "src/test-setup.js",
        "src/**/testUtils.{js,jsx}",
        "src/**/*Fixtures.{js,jsx}",
        "src/**/test/**",
        "src/main.jsx",
      ],
      reporter: ["text-summary", "text", "html"],
      // Mínimos: si la cobertura baja de estos porcentajes, `npm run test:coverage` falla (y el CI).
      thresholds: { statements: 95, lines: 95, functions: 95, branches: 90 },
    },
  },
});
