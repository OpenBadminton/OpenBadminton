import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// One frontend: the public site (/、/matches、/model…) plus the workbench (/analysis, /review).
// The backend is a single port (8891 by default); in development /api, /media,
// /photos and /llms.txt all go to it. /photos matters because person.photo_url is
// an absolute /photos/<bwf_id>.jpg path, so Vite would otherwise answer the SPA's
// index.html for every portrait.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  server: {
    // Bind IPv4 loopback explicitly: Vite's default `localhost` resolves to ::1
    // on macOS, so the 127.0.0.1 URLs we print in the docs would refuse to connect.
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8891",
      "/media": "http://127.0.0.1:8891",
      "/photos": "http://127.0.0.1:8891",
      "/llms.txt": "http://127.0.0.1:8891",
    },
  },
})
