/*
 * File        : web/src/session.ts
 * Description : 로그인한 사용자 상태
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
import { reactive } from "vue";
import { api, ApiError } from "./api";
import type { Me } from "./types";

export const session = reactive<{ user: Me | null; checked: boolean }>({ user: null, checked: false });

export async function loadSession(): Promise<void> {
  try {
    session.user = await api<Me>("GET", "/auth/me");
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    session.user = null;
  }
  session.checked = true;
}

export async function login(username: string, password: string): Promise<void> {
  session.user = await api<Me>("POST", "/auth/login", { username, password });
  session.checked = true;
}

export async function logout(): Promise<void> {
  try {
    await api("POST", "/auth/logout");
  } finally {
    session.user = null;
  }
}
