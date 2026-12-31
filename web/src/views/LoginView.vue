<!--
File        : web/src/views/LoginView.vue
Description : 로그인. 실패 이유는 아이디 존재 여부를 드러내지 않게 같은 문구로 보여준다
Created     : 2026-12-30
Last Updated: 2026-12-30
-->
<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ApiError } from "../api";
import { login } from "../session";

const route = useRoute();
const router = useRouter();

const username = ref("");
const password = ref("");
const busy = ref(false);
const failure = ref<{ title: string; text: string } | null>(null);
const plexus = ref<HTMLCanvasElement | null>(null);
const reveal = ref(false);

// TODO(SSO): Authentik을 구축하면 이 버튼을 OIDC 로그인으로 연결하고 이 안내는 지운다
function ssoNotReady() {
  window.IDS?.toast("SSO 로그인은 아직 준비 중이에요", { tone: "info" });
}

onMounted(() => {
  if (plexus.value) window.IDS?.plexus(plexus.value);
});

function explain(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return { title: "로그인할 수 없어요", text: "아이디 또는 비밀번호를 확인해 주세요." };
    if (error.status === 429) return { title: "시도가 너무 많아요", text: "잠시 후 다시 시도해 주세요." };
    if (error.status === 503) return { title: "로그인 서버에 연결할 수 없어요", text: "잠시 후 다시 시도해 주세요." };
  }
  return { title: "서버에 연결할 수 없어요", text: "네트워크를 확인하고 다시 시도해 주세요." };
}

async function submit() {
  if (busy.value) return;
  busy.value = true;
  failure.value = null;
  try {
    await login(username.value.trim(), password.value);
    const next = typeof route.query.next === "string" && route.query.next.startsWith("/") ? route.query.next : "/machines";
    await router.replace(next);
  } catch (error) {
    failure.value = explain(error);
    password.value = "";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="ids-frame ids-login">
    <div class="ids-login__aside">
      <canvas ref="plexus" class="ids-plexus" aria-hidden="true"></canvas>
      <span class="ids-logo ids-logo--mark" style="height: 56px; align-self: flex-start" aria-hidden="true"></span>
      <p><b>IT DICE Remote</b>어디서든 내 컴퓨터에 접속해요.</p>
    </div>
    <form class="ids-login__form" @submit.prevent="submit">
      <span class="ids-logo ids-logo--full" style="align-self: flex-start" role="img" aria-label="IT DICE"></span>
      <h1>로그인</h1>
      <label class="ids-field ids-field--required">
        <span>아이디</span>
        <input v-model="username" class="ids-input" name="username" autocomplete="username" required autofocus />
      </label>
      <div class="ids-field ids-field--required">
        <label class="ids-field__label" for="password">비밀번호</label>
        <div class="ids-input-group">
          <input
            id="password"
            v-model="password"
            class="ids-input"
            name="password"
            :type="reveal ? 'text' : 'password'"
            autocomplete="current-password"
            required
          />
          <button
            class="ids-input-group__btn"
            type="button"
            :aria-label="reveal ? '비밀번호 숨기기' : '비밀번호 보기'"
            :aria-pressed="reveal"
            @click="reveal = !reveal"
          >
            <i class="ids-icon" :class="reveal ? 'ids-icon--eye-off' : 'ids-icon--eye'" aria-hidden="true"></i>
          </button>
        </div>
      </div>
      <div v-if="failure" class="ids-alert ids-alert--err" role="alert">
        <b>{{ failure.title }}</b><span>{{ failure.text }}</span>
      </div>
      <button class="ids-btn ids-btn--primary ids-btn--lg ids-btn--block" :aria-busy="busy">
        <span v-if="busy" class="ids-spinner" aria-hidden="true"><i></i><i></i><i></i><i></i></span>로그인
      </button>
      <div class="ids-divider">또는</div>
      <button class="ids-btn ids-btn--secondary ids-btn--lg ids-btn--block" type="button" @click="ssoNotReady">
        <i class="ids-icon ids-icon--key" aria-hidden="true"></i>IT DICE SSO로 계속
      </button>
      <p class="ids-muted">접속 권한이 필요하면 관리자에게 요청해 주세요.</p>
    </form>
  </main>
</template>
