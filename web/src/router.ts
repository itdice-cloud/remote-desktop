/*
 * File        : web/src/router.ts
 * Description : 화면 경로와 로그인 확인. 페이지 제목은 "<화면 이름> · IT DICE"
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
import { createRouter, createWebHistory } from "vue-router";
import { setUnauthorizedHandler } from "./api";
import { loadSession, session } from "./session";
import LoginView from "./views/LoginView.vue";
import MachinesView from "./views/MachinesView.vue";
import MeView from "./views/MeView.vue";
import NotFoundView from "./views/NotFoundView.vue";
import ViewerView from "./views/ViewerView.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: "/machines" },
    { path: "/login", component: LoginView, meta: { title: "로그인", public: true, bare: true } },
    { path: "/machines", component: MachinesView, meta: { title: "원격 데스크톱" } },
    { path: "/me", component: MeView, meta: { title: "마이페이지" } },
    { path: "/machines/:id(\\d+)/:protocol(rdp|ssh)", component: ViewerView, meta: { title: "원격 화면", viewer: true } },
    { path: "/:rest(.*)*", component: NotFoundView, meta: { title: "찾을 수 없어요" } },
  ],
});

router.beforeEach(async (to) => {
  if (!session.checked) await loadSession();
  if (!to.meta.public && !session.user) return { path: "/login", query: to.fullPath === "/machines" ? {} : { next: to.fullPath } };
  if (to.path === "/login" && session.user) return { path: "/machines" };
});

router.afterEach((to) => {
  document.title = `${to.meta.title ?? "원격 데스크톱"} · IT DICE`;
});

// 다른 곳에서 세션이 끝나면 로그인 화면으로 보낸다
setUnauthorizedHandler(() => {
  session.user = null;
  if (router.currentRoute.value.path !== "/login") {
    void router.replace({ path: "/login", query: { next: router.currentRoute.value.fullPath } });
  }
});
