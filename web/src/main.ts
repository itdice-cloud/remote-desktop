/*
 * File        : web/src/main.ts
 * Description : 앱 시작
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
import { createApp } from "vue";
import App from "./App.vue";
import { router } from "./router";
import "./style.css";

createApp(App).use(router).mount("#app");
