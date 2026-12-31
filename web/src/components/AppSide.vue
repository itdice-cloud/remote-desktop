<!--
File        : web/src/components/AppSide.vue
Description : 왼쪽 사이드바(레일). 위는 서비스 주 메뉴(7개 이하), 아래는 보조 메뉴(마이페이지 등). 화면이 늘면 항목을 추가한다
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";

const route = useRoute();

// 접속 화면(/machines/:id/:protocol)도 원격 데스크톱 항목에 속한다
const items = computed(() => [
  { to: "/machines", label: "원격 데스크톱", icon: "monitor", current: route.path.startsWith("/machines") },
]);

// 보조 메뉴는 아래에 둔다. 마이페이지는 계정 메뉴에도 있고, 여기에 한 번 더 둔다(IDS 규칙상 허용)
const extras = computed(() => [{ to: "/me", label: "마이페이지", icon: "user", current: route.path === "/me" }]);
</script>

<template>
  <aside class="ids-side">
    <nav aria-label="서비스 메뉴">
      <router-link
        v-for="item in items"
        :key="item.to"
        class="ids-side__item"
        :to="item.to"
        :aria-current="item.current ? 'page' : undefined"
      >
        <i class="ids-icon" :class="`ids-icon--${item.icon}`" aria-hidden="true"></i><span>{{ item.label }}</span>
      </router-link>
    </nav>
    <nav aria-label="보조 메뉴">
      <router-link
        v-for="item in extras"
        :key="item.to"
        class="ids-side__item"
        :to="item.to"
        :aria-current="item.current ? 'page' : undefined"
      >
        <i class="ids-icon" :class="`ids-icon--${item.icon}`" aria-hidden="true"></i><span>{{ item.label }}</span>
      </router-link>
    </nav>
  </aside>
</template>
