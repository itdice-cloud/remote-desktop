<!--
File        : web/src/components/Disclosure.vue
Description : "고급 설정"처럼 항목 안에서 펼치고 접는 영역. 버튼(aria-expanded)과 내용으로 이루어진다
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
const open = defineModel<boolean>({ default: false });
const props = defineProps<{ id: string; label?: string }>();
</script>

<template>
  <div class="rd-disclosure">
    <button class="ids-btn ids-btn--ghost ids-btn--sm" type="button" :aria-expanded="open" :aria-controls="props.id" @click="open = !open">
      <i class="ids-icon ids-icon--chevron-up rd-chevron" aria-hidden="true"></i>{{ props.label ?? "고급 설정" }}
    </button>
    <div v-if="open" :id="props.id" class="ids-stack rd-disclosure__body"><slot /></div>
  </div>
</template>
