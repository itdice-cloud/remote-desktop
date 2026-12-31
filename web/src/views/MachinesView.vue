<!--
File        : web/src/views/MachinesView.vue
Description : PC 목록. PC 하나에 RDP, SSH 접속 버튼을 함께 보여주고 켜짐 여부를 주기적으로 갱신한다
Created     : 2026-12-30
Last Updated: 2026-12-30
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { api } from "../api";
import MachineDrawer from "../components/MachineDrawer.vue";
import { session } from "../session";
import { relativeTime } from "../time";
import type { MachineDetail, MachineStatus, MachineSummary, Protocol } from "../types";

const STATUS_INTERVAL_MS = 5000;

const machines = ref<MachineSummary[] | null>(null);
const online = ref<Map<number, boolean> | null>(null);
const failed = ref(false);
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;

const sorted = computed(() => [...(machines.value ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ko")));
const label: Record<Protocol, string> = { rdp: "RDP", ssh: "SSH" };

// 관리자: PC 추가, 수정, 삭제
const isAdmin = computed(() => session.user?.is_admin === true);
const drawer = ref<InstanceType<typeof MachineDrawer> | null>(null);
const menuTarget = ref<MachineSummary | null>(null);

async function openEdit(machine: MachineSummary) {
  try {
    drawer.value?.open(await api<MachineDetail>("GET", `/machines/${machine.id}`));
  } catch {
    window.IDS?.toast("PC 정보를 불러오지 못했어요", { tone: "err" });
  }
}

async function remove(machine: MachineSummary) {
  const ok = await window.IDS?.confirm({
    title: `'${machine.name}'을 삭제할까요?`,
    message: "설정과 저장된 비밀번호가 지워져요. 되돌릴 수 없어요.",
    confirm: "삭제",
    tone: "danger",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/machines/${machine.id}`);
    window.IDS?.toast("삭제했어요", { tone: "info" });
    await load();
  } catch {
    window.IDS?.toast("삭제하지 못했어요", { tone: "err" });
  }
}

async function loadStatus() {
  try {
    const list = await api<MachineStatus[]>("GET", "/status");
    online.value = new Map(list.map((s) => [s.id, s.online]));
  } catch {
    /* 상태만 못 읽은 것이라 목록은 그대로 둔다 */
  }
  now.value = Date.now();
}

async function load() {
  failed.value = false;
  try {
    machines.value = await api<MachineSummary[]>("GET", "/machines");
  } catch {
    failed.value = true;
    return;
  }
  await loadStatus();
}

function stateOf(machine: MachineSummary): "unknown" | "on" | "off" {
  if (!online.value) return "unknown";
  return online.value.get(machine.id) ? "on" : "off";
}

onMounted(() => {
  void load();
  timer = setInterval(() => {
    if (document.visibilityState === "visible" && machines.value) void loadStatus();
  }, STATUS_INTERVAL_MS);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <nav class="ids-crumb" aria-label="현재 위치">
    <router-link to="/machines">Remote</router-link><router-link to="/machines" aria-current="page">원격 데스크톱</router-link>
  </nav>
  <div class="ids-pagehead">
    <div>
      <h1>원격 데스크톱</h1>
      <p v-if="machines">PC {{ machines.length }}대</p>
    </div>
    <div v-if="isAdmin" class="ids-row">
      <button class="ids-btn ids-btn--primary" type="button" @click="drawer?.open(null)">
        <i class="ids-icon ids-icon--plus" aria-hidden="true"></i>PC 추가
      </button>
    </div>
  </div>

  <div v-if="failed" class="ids-alert ids-alert--err" role="alert">
    <b>목록을 불러오지 못했어요</b>
    <span>잠시 후 다시 시도해 주세요.</span>
    <button class="ids-btn ids-btn--secondary ids-btn--sm" type="button" @click="load">다시 시도</button>
  </div>

  <div v-else-if="!machines" class="ids-loading" role="status">
    <span class="ids-spinner" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>불러오는 중</span>
  </div>

  <div v-else-if="machines.length === 0" class="ids-card">
    <div class="ids-empty">
      <span class="ids-logo ids-logo--mark" aria-hidden="true"></span>
      <b>등록된 PC가 없어요</b>
      <span v-if="isAdmin">첫 PC를 추가하면 여기에 표시돼요.</span>
      <span v-else>관리자가 PC를 등록하면 여기에 표시돼요.</span>
      <button v-if="isAdmin" class="ids-btn ids-btn--secondary ids-btn--sm" type="button" @click="drawer?.open(null)">PC 추가</button>
    </div>
  </div>

  <section v-else class="ids-card">
    <div class="ids-scroll">
      <table class="ids-table">
        <thead>
          <tr>
            <th>이름</th>
            <th class="rd-col-state">상태</th>
            <th>주소</th>
            <th>마지막 접속</th>
            <th><span class="ids-sr">접속</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="machine in sorted" :key="machine.id">
            <th scope="row">{{ machine.name }}</th>
            <td class="rd-state">
              <span class="ids-status">
                <i class="ids-dot" :class="stateOf(machine) === 'on' ? 'ids-dot--ok' : 'ids-dot--off'" aria-hidden="true"></i>
                {{ { unknown: "확인 중", on: "켜짐", off: "꺼짐" }[stateOf(machine)] }}
              </span>
              <!-- 같은 줄에 붙이고 줄바꿈하지 않아서, 나타나도 행 높이가 변하지 않는다 -->
              <span v-if="machine.wol && stateOf(machine) === 'off'" class="rd-hint">· 접속하면 깨워요</span>
            </td>
            <td class="ids-mono">{{ machine.hostname }}</td>
            <td>{{ relativeTime(machine.last_connected, now) }}</td>
            <td class="ids-table__actions">
              <div class="rd-actions">
                <router-link
                  v-for="protocol in machine.protocols"
                  :key="protocol"
                  class="ids-btn ids-btn--secondary ids-btn--sm"
                  :to="`/machines/${machine.id}/${protocol}`"
                  :aria-label="`${machine.name} ${label[protocol]} 접속`"
                >{{ label[protocol] }}</router-link>
                <button
                  v-if="isAdmin"
                  class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm"
                  type="button"
                  popovertarget="row-menu"
                  :aria-label="`${machine.name} 더보기`"
                  @click="menuTarget = machine"
                ><i class="ids-icon ids-icon--more" aria-hidden="true"></i></button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <div v-if="isAdmin" id="row-menu" class="ids-menu" popover>
    <button type="button" @click="menuTarget && openEdit(menuTarget)"><i class="ids-icon ids-icon--gear" aria-hidden="true"></i>편집</button>
    <button type="button" @click="menuTarget && remove(menuTarget)"><i class="ids-icon ids-icon--trash" aria-hidden="true"></i>삭제</button>
  </div>
  <MachineDrawer v-if="isAdmin" ref="drawer" @saved="load" />
</template>
