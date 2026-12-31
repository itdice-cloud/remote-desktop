<!--
File        : web/src/views/MeView.vue
Description : 마이페이지. 로그인할 때 가져온 내 이름, 이메일, 사번, 권한을 보여준다 (수정은 하지 않는다)
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
import { computed } from "vue";
import { session } from "../session";

const user = computed(() => session.user);
const empty = "등록되지 않았어요";
</script>

<template>
  <nav class="ids-crumb" aria-label="현재 위치">
    <router-link to="/machines">Remote</router-link><router-link to="/me" aria-current="page">마이페이지</router-link>
  </nav>
  <div class="ids-pagehead">
    <div>
      <h1>마이페이지</h1>
      <p>내 계정 정보예요</p>
    </div>
  </div>

  <section v-if="user" class="ids-card">
    <header class="ids-card__head"><h2>계정</h2></header>
    <div class="ids-scroll">
      <table class="ids-table rd-profile">
        <tbody>
          <tr><th scope="row">이름</th><td>{{ user.display_name || user.username }}</td></tr>
          <tr><th scope="row">아이디</th><td class="ids-mono">{{ user.username }}</td></tr>
          <tr><th scope="row">이메일</th><td>{{ user.email || empty }}</td></tr>
          <tr><th scope="row">사번</th><td class="ids-mono">{{ user.employee_number || empty }}</td></tr>
          <tr>
            <th scope="row">권한</th>
            <td>
              <span class="ids-badge ids-badge--info">접속</span>
              <span v-if="user.is_admin" class="ids-badge ids-badge--ok rd-badge-gap">관리자</span>
            </td>
          </tr>
          <tr>
            <th scope="row">그룹</th>
            <td>
              <template v-if="user.groups.length">
                <span v-for="group in user.groups" :key="group" class="ids-badge ids-badge--off rd-badge-gap">{{ group }}</span>
              </template>
              <template v-else>{{ empty }}</template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="ids-muted rd-note">이 정보는 로그인할 때 계정 서버에서 가져와요. 바꾸려면 관리자에게 요청해 주세요.</p>
  </section>
</template>
