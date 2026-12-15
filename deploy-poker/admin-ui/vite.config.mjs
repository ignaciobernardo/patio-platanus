// The admin of the sign-ups (poker.platan.us/admin): a React app on Beautiful UI, built into ../api/admin-app, which the sign-up
// service serves (it is not a separate server). `npm run build` after any change here; the built files are committed.
//   npm run dev   → http://localhost:5174/admin/  (proxies /admin/api to a local service on :8145)
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/admin/app/",
  build: { outDir: "../api/admin-app", emptyOutDir: true, manifest: true, assetsDir: "assets", rollupOptions: { input: { app: "index.html", entrada: "src/entrada.css" } } },
  server: { port: 5174, proxy: { "/admin/api": "http://localhost:8145", "/admin/login": "http://localhost:8145", "/admin/logout": "http://localhost:8145" } },
});
