<!--
File        : web/src/components/AppTopbar.vue
Description : 상단바. 서비스 이름, 테마 전환, 계정 메뉴만 둔다 (다른 서비스 링크 없음)
Created     : 2026-12-30
Last Updated: 2026-12-30
-->
<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { logout, session } from "../session";

const router = useRouter();
const initials = computed(() => (session.user?.username ?? "").slice(0, 2).toUpperCase());
const shownName = computed(() => session.user?.display_name || session.user?.username || "");

async function signOut() {
  try {
    await logout();
  } finally {
    await router.replace("/login");
  }
}
</script>

<template>
  <header class="ids-topbar">
    <router-link class="ids-brand" to="/machines">
      <span class="ids-logo ids-logo--full" role="img" aria-label="IT DICE"></span>
      <span class="ids-brand__svc">Remote</span>
    </router-link>
    <div class="ids-topbar__end">
      <button class="ids-btn ids-btn--ghost ids-btn--icon" type="button" data-ids-theme-toggle aria-label="테마 전환">
        <i class="ids-icon ids-icon--theme" aria-hidden="true"></i>
      </button>
      <button class="ids-avatar" type="button" popovertarget="user-menu" aria-label="계정 메뉴">{{ initials }}</button>
    </div>
    <div id="user-menu" class="ids-menu rd-account-menu" popover>
      <div class="rd-account-head">
        <b>{{ shownName }}</b>
        <span v-if="session.user?.email" class="ids-muted">{{ session.user.email }}</span>
        <span v-else class="ids-muted ids-mono">{{ session.user?.username }}</span>
      </div>
      <hr />
      <router-link to="/me"><i class="ids-icon ids-icon--user" aria-hidden="true"></i>마이페이지</router-link>
      <button type="button" @click="signOut"><i class="ids-icon ids-icon--power" aria-hidden="true"></i>로그아웃</button>
    </div>
  </header>
</template>
