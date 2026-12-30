/*
 * File        : web/vite.config.ts
 * Description : Vite 설정. 개발 서버는 /api, /tunnel을 로컬 테스트 스택으로 넘긴다
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const backend = process.env.RD_BACKEND ?? "http://127.0.0.1:18080";

export default defineConfig({
  plugins: [vue()],
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? "dev") },
  // guacamole-common.js는 빌드할 때 Guacamole 웹앱에서 꺼내므로 개발 서버에서는 테스트 스택에서 받는다
  server: { proxy: { "/api": backend, "/guacamole-common.js": backend, "/tunnel": { target: backend, ws: true } } },
});
