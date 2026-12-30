<!--
File        : web/src/views/NotFoundView.vue
Description : 없는 주소 안내
Created     : 2026-12-30
Last Updated: 2026-12-30
-->
<template>
  <div class="ids-empty">
    <span class="ids-logo ids-logo--mark" aria-hidden="true"></span>
    <b>찾을 수 없는 화면이에요</b>
    <span>주소를 확인하거나 목록으로 돌아가 주세요.</span>
    <router-link class="ids-btn ids-btn--secondary ids-btn--sm" to="/machines">목록으로</router-link>
  </div>
</template>
