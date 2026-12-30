<!--
File        : web/src/App.vue
Description : 공통 틀. 로그인 화면은 상단바와 하단 없이 보여준다
Created     : 2026-12-30
Last Updated: 2026-12-30
-->
<script setup lang="ts">
import { watchEffect } from "vue";
import { useRoute } from "vue-router";
import AppTopbar from "./components/AppTopbar.vue";

const route = useRoute();
const year = new Date().getFullYear();
const version = __APP_VERSION__;

// 로그인 화면은 앱 루트에 ids-page를 붙여 화면 가운데에 놓는다 (.ids-page > .ids-frame)
watchEffect(() => document.getElementById("app")?.classList.toggle("ids-page", route.meta.bare === true));
</script>

<template>
  <router-view v-if="route.meta.bare" />
  <template v-else-if="route.meta.viewer">
    <a class="ids-skip" href="#main">본문 바로가기</a>
    <AppTopbar />
    <!-- 원격 화면은 상단바 아래를 가득 채우고, 하단은 두지 않는다 -->
    <main id="main" class="ids-main rd-viewer-main"><router-view /></main>
  </template>
  <div v-else class="rd-page">
    <a class="ids-skip" href="#main">본문 바로가기</a>
    <AppTopbar />
    <main id="main" class="ids-container">
      <router-view />
    </main>
    <footer class="ids-footer">
      <div class="ids-footer__brand">
        <span class="ids-logo ids-logo--full" role="img" aria-label="IT DICE"></span>
        <span>© {{ year }} IT DICE. All rights reserved.</span>
      </div>
      <span class="ids-footer__version">Remote Desktop v{{ version }}</span>
    </footer>
  </div>
</template>
