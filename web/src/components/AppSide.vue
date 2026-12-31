<!--
File        : web/src/components/AppSide.vue
Description : 왼쪽 사이드바(레일). 이 서비스 안의 주요 화면으로 이동한다. 화면이 늘면 여기에 항목을 추가한다 (7개 이하)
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
  </aside>
</template>
