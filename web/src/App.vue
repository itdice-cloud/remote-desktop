<!--
File        : web/src/App.vue
Description : 공통 틀. 로그인 화면은 상단바와 하단 없이 보여준다
Created     : 2026-12-30
Last Updated: 2026-12-30
-->
<script setup lang="ts">
import { watchEffect } from "vue";
import { useRoute } from "vue-router";
import AppSide from "./components/AppSide.vue";
import AppTopbar from "./components/AppTopbar.vue";

const route = useRoute();
const year = new Date().getFullYear();
const version = __APP_VERSION__;

// 로그인 화면은 앱 루트에 ids-page를 붙여 화면 가운데에 놓는다 (.ids-page > .ids-frame)
watchEffect(() => document.getElementById("app")?.classList.toggle("ids-page", route.meta.bare === true));
</script>

<template>
  <router-view v-if="route.meta.bare" />
  <!-- IDS 앱 셸: 상단바 + 왼쪽 사이드바 + 본문 + 하단. 창 가득이면 IDS가 상단바, 사이드바, 하단을 숨긴다 -->
  <div v-else class="ids-shell">
    <a class="ids-skip" href="#main">본문 바로가기</a>
    <AppTopbar />
    <AppSide />
    <!-- 원격 화면은 본문 폭 제한 없이 창을 가득 쓴다 -->
    <main id="main" class="ids-main" :class="{ 'rd-main-wide': route.meta.viewer }"><router-view /></main>
    <!-- 접속 화면에는 하단을 넣지 않는다 -->
    <footer v-if="!route.meta.viewer" class="ids-footer">
      <div class="ids-footer__brand">
        <span class="ids-logo ids-logo--full" role="img" aria-label="IT DICE"></span>
        <span>© {{ year }} IT DICE. All rights reserved.</span>
      </div>
      <span class="ids-footer__version">Remote Desktop v{{ version }}</span>
    </footer>
  </div>
</template>
