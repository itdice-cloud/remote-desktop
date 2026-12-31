<!--
File        : web/src/views/ViewerView.vue
Description : 접속 화면. 꺼진 PC는 깨우고 기다렸다가 접속하고, 도구줄(클립보드, 창 가득, 전체 화면)을 제공한다
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api";
import { connectQuery, type FitMode, RemoteScreen, startProbe, STATE, type TokenInfo } from "../remote";
import type { MachineStatus, MachineSummary, Protocol } from "../types";

const DEFAULT_WAKE_SECONDS = 120; // PC 설정에서 바꿀 수 있다 (machines의 wol_wait)
const POLL_MS = 3000;
const SETTLE_MS = 3000; // 포트가 열린 직후에는 서비스가 덜 올라왔을 수 있다
const RESIZE_DEBOUNCE_MS = 250;
const STEPS = ["깨우는 중", "부팅 대기", "연결 중", "접속됨"];

type Phase = "checking" | "waking" | "connecting" | "connected" | "failed";

const route = useRoute();
const router = useRouter();
const machineId = Number(route.params.id);
const protocol = route.params.protocol as Protocol;
const protocolLabel = protocol.toUpperCase();

const phase = ref<Phase>("checking");
const step = ref(0);
const woke = ref(false);
const waitSeconds = ref(0);
const failure = ref<{ title: string; text: string; code?: string } | null>(null);
const machine = ref<MachineSummary | null>(null);
const canCtrlAltDel = ref(false); // Windows RDP에서만 Ctrl+Alt+Del 버튼을 보인다
const actualSize = ref(false); // 고정 해상도를 원래 크기로 보여준다 (넘치면 스크롤)
const remoteClip = ref("");
const clipDraft = ref("");

const viewerEl = ref<HTMLElement | null>(null);
const mountEl = ref<HTMLElement | null>(null);

let remote: RemoteScreen | null = null;
let stopProbe: (() => void) | null = null;
let run = 0;
let disposed = false;
let fixedSize = false; // 고정 해상도면 창 크기가 바뀌어도 원격 크기를 다시 보내지 않는다
let fitMode: FitMode = "shrink";
let wakeTimeoutMs = DEFAULT_WAKE_SECONDS * 1000;
let lastSynced = "";
let clipboardWarned = false;
let observer: ResizeObserver | undefined;
let resizeTimer: ReturnType<typeof setTimeout> | undefined;

const connected = computed(() => phase.value === "connected");
const dot = computed(() => ({ connected: "ids-dot--ok", failed: "ids-dot--err" })[phase.value as string] ?? "ids-dot--busy");
const statusText = computed(
  () => ({ checking: "확인 중", waking: "깨우는 중", connecting: "접속 중", connected: "연결됨", failed: "끊김" })[phase.value],
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const size = () => ({ width: viewerEl.value?.clientWidth ?? 0, height: viewerEl.value?.clientHeight ?? 0 });
const toast = (message: string, options?: ToastOptions) => window.IDS?.toast(message, options);

function toastOnce(message: string) {
  if (clipboardWarned) return;
  clipboardWarned = true;
  toast(message, { tone: "info", timeout: 8000 });
}

function teardown() {
  stopProbe?.();
  stopProbe = null;
  remote?.dispose();
  remote = null;
}

function fail(title: string, text: string, code?: string) {
  teardown();
  failure.value = { title, text, code };
  phase.value = "failed";
}

function explain(code: number): { title: string; text: string } {
  if ([0x0203, 0x0207, 0x0208, 0x0209].includes(code)) {
    return { title: "PC에 연결할 수 없어요", text: "PC가 켜져 있는지, 주소와 계정이 맞는지 확인해 주세요." };
  }
  if ([0x0301, 0x0303].includes(code)) return { title: "접속 권한이 없어요", text: "다시 로그인한 뒤 시도해 주세요." };
  return { title: "연결이 끊겼어요", text: "잠시 후 다시 시도해 주세요." };
}

async function isUp(): Promise<boolean> {
  const list = await api<MachineStatus[]>("GET", "/status");
  return list.find((s) => s.id === machineId)?.protocols[protocol] === true;
}

const issueToken = () => api<TokenInfo>("POST", `/machines/${machineId}/token`, { protocol });

/** 접속을 한 번 시도하면 guacd가 WOL 패킷을 보낸다. 켜질 때까지 상태를 확인하며 기다린다 */
async function wake(mine: number): Promise<boolean> {
  const stale = () => disposed || mine !== run;
  woke.value = true;
  phase.value = "waking";
  step.value = 0;
  const info = await issueToken();
  if (stale()) return false;
  const { width, height } = size();
  stopProbe = startProbe(info, width, height);

  await sleep(2000);
  step.value = 1;
  const started = Date.now();
  while (!stale() && Date.now() - started < wakeTimeoutMs) {
    waitSeconds.value = Math.round((Date.now() - started) / 1000);
    let up = false;
    try {
      up = await isUp();
    } catch {
      /* 일시적인 오류는 다음 확인에서 다시 본다 */
    }
    if (up) {
      step.value = 2;
      await sleep(SETTLE_MS);
      stopProbe?.();
      stopProbe = null;
      return !stale();
    }
    await sleep(POLL_MS);
  }
  if (!stale()) fail("PC가 켜지지 않았어요", "전원과 WOL 설정을 확인한 뒤 다시 시도해 주세요.");
  return false;
}

async function connect(mine: number) {
  phase.value = "connecting";
  step.value = 2;
  const info = await issueToken();
  if (disposed || mine !== run) return;
  fixedSize = info.fixed_size !== null;
  // Ctrl+Alt+Del은 Windows(RDP)에서만 쓴다. Linux에서는 필요 없어서 버튼을 두지 않는다
  canCtrlAltDel.value = protocol === "rdp" && info.os === "windows";
  fitMode = info.fixed_size ? (info.fixed_size.fit ? "fill" : "actual") : "shrink";
  actualSize.value = fitMode === "actual";
  await nextTick();
  const { width, height } = size();
  remote = new RemoteScreen(viewerEl.value!, mountEl.value!, {
    state: onState,
    error: onError,
    clipboard: onRemoteClipboard,
    pasted: (text) => {
      lastSynced = text;
    },
    resize: fitNow,
  });
  remote.hangulAltR = info.hangul_alt_r;
  remote.connect(connectQuery(info, width, height));
}

async function start() {
  const mine = ++run;
  const stale = () => disposed || mine !== run;
  teardown();
  failure.value = null;
  woke.value = false;
  phase.value = "checking";
  step.value = 0;
  try {
    const list = await api<MachineSummary[]>("GET", "/machines");
    if (stale()) return;
    const found = list.find((m) => m.id === machineId);
    if (!found || !found.protocols.includes(protocol)) {
      fail("찾을 수 없는 PC예요", "목록에서 다시 선택해 주세요.");
      return;
    }
    machine.value = found;
    wakeTimeoutMs = (found.wol_wait ?? DEFAULT_WAKE_SECONDS) * 1000;
    document.title = `${found.name} ${protocolLabel} · IT DICE`;

    if (!(await isUp()) && found.wol && !(await wake(mine))) return;
    if (stale()) return;
    await connect(mine);
  } catch {
    if (!stale()) fail("서버에 연결할 수 없어요", "네트워크를 확인하고 다시 시도해 주세요.");
  }
}

function onState(state: number) {
  if (state === STATE.CONNECTED) {
    phase.value = "connected";
    step.value = 3;
    void nextTick(() => {
      fitNow();
      remote?.focus();
      void syncLocalClipboard();
    });
  } else if (state === STATE.DISCONNECTED && phase.value !== "failed") {
    if (connected.value) fail("연결이 끊겼어요", "네트워크나 PC 상태를 확인하고 다시 연결해 주세요.");
    else fail("PC에 연결할 수 없어요", "PC가 켜져 있는지, 주소와 계정이 맞는지 확인해 주세요.");
  }
}

function onError(code: number, message: string) {
  if (phase.value === "failed") return;
  const { title, text } = explain(code);
  fail(title, text, `0x${code.toString(16).padStart(4, "0")}${message ? ` ${message}` : ""}`);
  // 로그인 세션이 끝난 경우라면 로그인 화면으로 보낸다
  if ([0x0301, 0x0303].includes(code)) void api("GET", "/auth/me").catch(() => {});
}

function fitNow() {
  const { width, height } = size();
  remote?.fit(width, height, fitMode);
}

function onResize() {
  if (!connected.value) return;
  fitNow();
  if (fixedSize) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const { width, height } = size();
    remote?.sendSize(width, height);
  }, RESIZE_DEBOUNCE_MS);
}

/**
 * 화면에 포커스가 올 때 이 PC의 클립보드를 원격으로 보내 본다 (마우스 우클릭 붙여넣기 같은 경우를 위해).
 * 브라우저가 사용자 동작 없이는 읽기를 막을 수 있어서, 안 되면 조용히 넘어간다.
 * Ctrl+V 붙여넣기는 이것과 상관없이 동작한다 (remote.ts).
 */
async function syncLocalClipboard() {
  if (!connected.value || !remote || !navigator.clipboard?.readText) return;
  try {
    const text = await navigator.clipboard.readText();
    if (text && text !== lastSynced) {
      lastSynced = text;
      remote.sendClipboard(text);
    }
  } catch {
    /* 권한이 없으면 넘어간다 */
  }
}

/** 원격에서 복사한 글자를 이 PC의 클립보드에 넣는다 */
async function onRemoteClipboard(text: string) {
  remoteClip.value = text;
  lastSynced = text;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    toastOnce("브라우저가 복사를 막았어요. 도구줄의 클립보드 버튼에서 복사해 주세요.");
  }
}

function sendDraft() {
  const text = clipDraft.value;
  if (!text || !remote) return;
  lastSynced = text;
  remote.sendClipboard(text);
  clipDraft.value = "";
  toast("클립보드를 보냈어요");
}

async function copyRemote() {
  try {
    await navigator.clipboard.writeText(remoteClip.value);
    toast("복사했어요");
  } catch {
    toast("복사하지 못했어요", { tone: "err" });
  }
}

async function leave() {
  const wasConnected = connected.value;
  if (wasConnected) {
    const ok = await window.IDS?.confirm({
      title: "연결을 끊을까요?",
      message: "작업 중인 내용은 원격 컴퓨터에 그대로 남아요.",
      confirm: "연결 끊기",
      tone: "danger",
    });
    if (ok === false) return;
  }
  await router.push("/machines");
  if (phase.value !== "failed") toast(wasConnected ? "연결을 끊었어요" : "연결을 취소했어요", { tone: "info" });
}

const onWindowFocus = () => {
  if (document.activeElement === viewerEl.value) void syncLocalClipboard();
};

onMounted(() => {
  observer = new ResizeObserver(onResize);
  if (viewerEl.value) observer.observe(viewerEl.value);
  window.addEventListener("focus", onWindowFocus);
  void start();
});

onBeforeUnmount(() => {
  disposed = true;
  run++;
  clearTimeout(resizeTimer);
  observer?.disconnect();
  window.removeEventListener("focus", onWindowFocus);
  teardown();
  window.IDS?.setImmersive(false);
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
});
</script>

<template>
  <div id="stage" class="ids-stage">
    <div class="ids-toolbar" role="toolbar" aria-label="원격 화면 도구">
      <div class="ids-toolbar__group">
        <span class="ids-status"><i class="ids-dot" :class="dot" aria-hidden="true"></i>{{ statusText }}</span>
        <span v-if="machine" class="ids-muted ids-mono">{{ machine.name }} · {{ protocolLabel }}</span>
      </div>
      <span class="ids-toolbar__spacer"></span>
      <div class="ids-toolbar__group">
        <button
          class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm"
          type="button"
          aria-label="클립보드"
          data-ids-open="#clip-drawer"
          :disabled="!connected"
        ><i class="ids-icon ids-icon--clipboard" aria-hidden="true"></i></button>
        <button
          v-if="canCtrlAltDel"
          class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm"
          type="button"
          aria-label="Ctrl+Alt+Del 보내기"
          :disabled="!connected"
          @click="remote?.sendCtrlAltDelete()"
        ><i class="ids-icon ids-icon--keyboard" aria-hidden="true"></i></button>
        <button
          class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm"
          type="button"
          aria-label="창 가득"
          aria-pressed="false"
          data-ids-immersive-toggle
        ><i class="ids-icon ids-icon--window" aria-hidden="true"></i></button>
        <button
          class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm"
          type="button"
          aria-label="전체 화면"
          aria-pressed="false"
          data-ids-fullscreen="#stage"
        ><i class="ids-icon ids-icon--maximize" aria-hidden="true"></i></button>
        <!-- 창 가득·전체 화면에서만 켜진다. IDS가 비활성화와 상태를 처리하므로 처음에는 disabled로 둔다 -->
        <button
          class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm"
          type="button"
          aria-label="도구줄 자동 숨김"
          aria-pressed="false"
          data-ids-autohide-toggle
          disabled
        ><i class="ids-icon ids-icon--toolbar-hide" aria-hidden="true"></i></button>
      </div>
      <span class="ids-toolbar__sep" aria-hidden="true"></span>
      <button class="ids-btn ids-btn--danger ids-btn--sm" type="button" @click="leave">{{ connected ? "연결 끊기" : phase === "failed" ? "닫기" : "취소" }}</button>
    </div>

    <!-- tabindex가 있으면 IDS가 포커스가 없을 때 안내 칩을 그린다. 연결 전 진행 화면에는 필요 없으므로 연결된 뒤에만 준다 -->
    <div
      id="screen"
      ref="viewerEl"
      class="ids-viewer"
      :class="{ 'rd-actual': actualSize }"
      :tabindex="connected ? 0 : undefined"
      aria-label="원격 화면"
      @focus="syncLocalClipboard"
    >
      <div v-show="connected" ref="mountEl" class="rd-screen"></div>

      <section v-if="!connected" class="ids-card rd-overlay" aria-live="polite">
        <template v-if="phase === 'failed' && failure">
          <div class="ids-alert ids-alert--err" role="alert">
            <b>{{ failure.title }}</b><span>{{ failure.text }}</span>
          </div>
          <p v-if="failure.code" class="ids-muted ids-mono">{{ failure.code }}</p>
          <div class="ids-row ids-row--end">
            <router-link class="ids-btn ids-btn--ghost" to="/machines">목록으로</router-link>
            <button class="ids-btn ids-btn--primary" type="button" @click="start">다시 연결</button>
          </div>
        </template>
        <template v-else-if="woke">
          <header class="ids-card__head">
            <h2><span class="ids-status"><i class="ids-dot ids-dot--busy" aria-hidden="true"></i>PC를 깨우는 중이에요</span></h2>
          </header>
          <ol class="ids-steps" aria-label="연결 단계">
            <li v-for="(label, i) in STEPS" :key="label" :class="{ 'is-done': i < step, 'is-current': i === step }" :aria-current="i === step ? 'step' : undefined">
              <span class="ids-steps__mark">
                <i v-if="i < step" class="ids-icon ids-icon--check" aria-hidden="true"></i>
                <template v-else>{{ i + 1 }}</template>
              </span>
              <span class="ids-steps__label">{{ label }}</span>
            </li>
          </ol>
          <div class="ids-progress ids-progress--indeterminate" role="progressbar" aria-label="연결 진행"><i></i></div>
          <p class="ids-muted">{{ waitSeconds }}초 지났어요</p>
        </template>
        <div v-else class="ids-loading" role="status">
          <span class="ids-spinner" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>연결하는 중이에요</span>
        </div>
      </section>
    </div>
  </div>

  <dialog id="clip-drawer" class="ids-drawer" aria-labelledby="clip-title">
    <div class="ids-drawer__head">
      <h3 id="clip-title">클립보드</h3>
      <button class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm" type="button" data-ids-close aria-label="닫기">
        <i class="ids-icon ids-icon--close" aria-hidden="true"></i>
      </button>
    </div>
    <form id="clip-form" class="ids-drawer__body" method="dialog" @submit="sendDraft">
      <p class="ids-muted">Ctrl+V로 붙여넣고, 원격에서 복사한 글자는 이 PC에 바로 들어가요. 안 될 때만 여기를 써요.</p>
      <div class="ids-field">
        <label class="ids-field__label" for="clip-draft">원격으로 보내기</label>
        <textarea id="clip-draft" v-model="clipDraft" class="ids-input" rows="5" maxlength="20000"></textarea>
      </div>
      <div class="ids-field">
        <label class="ids-field__label" for="clip-remote">원격에서 복사한 글자</label>
        <textarea id="clip-remote" class="ids-input" rows="5" readonly :value="remoteClip"></textarea>
        <button class="ids-btn ids-btn--secondary ids-btn--sm" type="button" :disabled="!remoteClip" @click="copyRemote">복사</button>
      </div>
    </form>
    <div class="ids-drawer__foot">
      <button class="ids-btn ids-btn--ghost" type="button" data-ids-close>닫기</button>
      <button class="ids-btn ids-btn--primary" type="submit" form="clip-form" :disabled="!clipDraft">보내기</button>
    </div>
  </dialog>
</template>
