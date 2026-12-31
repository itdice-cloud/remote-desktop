<!--
File        : web/src/components/MachineDrawer.vue
Description : PC 추가·수정 Drawer (관리자). 공통 정보는 한 번 입력하고 RDP, SSH는 켠 것만 추가 정보를 받는다
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import { api, ApiError } from "../api";
import { cleanName, emptyForm, explainCode, NAME_RULE, HANGUL_KEY_LABEL, OS_LABEL, OS_PROTOCOLS, toBody, toForm, validate, type FormErrors, type MachineForm } from "../machineForm";
import type { HangulKey, MachineDetail, Os } from "../types";
import Disclosure from "./Disclosure.vue";
import SecretField from "./SecretField.vue";

const emit = defineEmits<{ saved: [] }>();

const KEY_MAX_BYTES = 64 * 1024;

const dialog = ref<HTMLDialogElement | null>(null);
const form = reactive<MachineForm>(emptyForm());
const base = ref<MachineDetail | null>(null);
const errors = ref<FormErrors>({});
const failure = ref<string | null>(null);
const keyNote = ref("");
const busy = ref(false);

// 이름은 쓸 수 없는 글자를 입력하는 순간 지운다(대문자 등). 한글 입력기로 조합하는 중에는 끝난 뒤에 지운다
function filterName(event: Event) {
  const input = event.target as HTMLInputElement;
  if ((event as InputEvent).isComposing) return;
  const caret = input.selectionStart ?? input.value.length;
  const cleaned = cleanName(input.value);
  if (cleaned !== input.value) {
    const next = cleanName(input.value.slice(0, caret)).length;
    input.value = cleaned;
    input.setSelectionRange(next, next);
    errors.value = { ...errors.value, name: NAME_RULE };
  } else if (errors.value.name === NAME_RULE) {
    const { name: _cleared, ...rest } = errors.value;
    errors.value = rest;
  }
  form.name = cleaned;
}

// 운영체제를 바꾸면 그 운영체제가 받는 접속 방식만 남긴다 (Windows: RDP만)
function setOs(os: Os) {
  form.os = os;
  const allowed = OS_PROTOCOLS[os];
  if (!allowed.includes("ssh")) form.ssh.enabled = false;
  if (!allowed.includes("rdp")) form.rdp.enabled = false;
  else if (!allowed.includes("ssh")) form.rdp.enabled = true; // RDP만 받는 운영체제는 RDP를 항상 켠다
  if (allowed.length === 0) errors.value = {};
}
const allowsSsh = computed(() => OS_PROTOCOLS[form.os].includes("ssh"));
const unsupported = computed(() => OS_PROTOCOLS[form.os].length === 0); // macOS: 접속 방식이 아직 없다

const editing = computed(() => base.value !== null);
const stored = (key: string) => base.value?.secrets_set.includes(key) ?? false;

function open(detail: MachineDetail | null) {
  base.value = detail;
  Object.assign(form, detail ? toForm(detail) : emptyForm());
  errors.value = {};
  failure.value = null;
  keyNote.value = "";
  dialog.value?.showModal();
}
defineExpose({ open });

async function readKey(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > KEY_MAX_BYTES) {
    keyNote.value = "파일이 너무 커요. 개인 키 파일이 맞는지 확인해 주세요.";
    form.ssh.privateKey = "";
    return;
  }
  form.ssh.privateKey = await file.text();
  form.ssh.clearKey = false;
  keyNote.value = `${file.name}을 읽었어요. 고급 설정의 "개인 키 직접 입력"에서 내용을 볼 수 있어요.`;
}

function explain(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 409) {
      errors.value = { name: "이미 있는 이름이에요" };
      return null;
    }
    if (error.status === 422) return [...new Set(error.codes.map(explainCode))].join(" ") || "입력값을 확인해 주세요";
    if (error.status === 401) return "관리자만 할 수 있어요. 다시 로그인해 주세요.";
  }
  return "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
}

async function submit() {
  if (busy.value) return;
  failure.value = null;
  errors.value = validate(form);
  if (Object.keys(errors.value).length > 0) {
    await nextTick();
    dialog.value?.querySelector(".ids-field--invalid, .ids-alert--err")?.scrollIntoView({ block: "center" });
    return;
  }
  busy.value = true;
  const wasEditing = editing.value;
  try {
    const body = toBody(form, base.value);
    if (base.value) await api("PUT", `/machines/${base.value.id}`, body);
    else await api("POST", "/machines", body);
    dialog.value?.close();
    window.IDS?.toast(wasEditing ? "저장했어요" : "PC를 추가했어요");
    emit("saved");
  } catch (error) {
    failure.value = explain(error);
    await nextTick();
    dialog.value?.querySelector(".ids-field--invalid, .ids-alert--err")?.scrollIntoView({ block: "center" });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <dialog id="machine-drawer" ref="dialog" class="ids-drawer" aria-labelledby="machine-title">
    <div class="ids-drawer__head">
      <h3 id="machine-title">{{ editing ? "PC 수정" : "PC 추가" }}</h3>
      <button class="ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm" type="button" data-ids-close aria-label="닫기">
        <i class="ids-icon ids-icon--close" aria-hidden="true"></i>
      </button>
    </div>

    <form id="machine-form" class="ids-drawer__body" novalidate @submit.prevent="submit">
      <div v-if="failure" class="ids-alert ids-alert--err" role="alert"><b>저장하지 못했어요</b><span>{{ failure }}</span></div>

      <fieldset class="ids-fieldset">
        <legend>기본 정보</legend>
        <div class="ids-field">
          <span class="ids-field__label" id="m-os-label">운영체제</span>
          <div class="ids-segmented" role="group" aria-labelledby="m-os-label">
            <button v-for="(label, os) in OS_LABEL" :key="os" type="button" :aria-pressed="form.os === os" @click="setOs(os as Os)">{{ label }}</button>
          </div>
          <small>{{ unsupported ? "접속 방식(VNC)을 아직 지원하지 않아요" : allowsSsh ? "RDP(원격 데스크톱)와 SSH(터미널)로 접속해요" : "RDP(원격 데스크톱)로 접속해요" }}</small>
        </div>
        <div v-if="unsupported" class="ids-alert ids-alert--warn" role="status">
          <b>macOS는 아직 지원하지 않아요</b><span>화면 공유(VNC)로 접속하는 기능을 준비하고 있어요. 지원하면 이 PC를 등록할 수 있어요.</span>
        </div>
        <template v-if="!unsupported">
        <div class="ids-field ids-field--required" :class="{ 'ids-field--invalid': errors.name }">
          <label class="ids-field__label" for="m-name">이름</label>
          <input
            id="m-name" :value="form.name" class="ids-input" autocomplete="off" maxlength="63" placeholder="main-desktop"
            :aria-invalid="errors.name ? true : undefined" aria-describedby="m-name-help"
            @input="filterName" @compositionend="filterName"
          />
          <small id="m-name-help">{{ errors.name ?? "영문 소문자, 숫자, 하이픈" }}</small>
        </div>
        <div class="ids-field ids-field--required" :class="{ 'ids-field--invalid': errors.hostname }">
          <label class="ids-field__label" for="m-host">주소</label>
          <input
            id="m-host" v-model="form.hostname" class="ids-input ids-input--mono" autocomplete="off" placeholder="192.168.0.10"
            :aria-invalid="errors.hostname ? true : undefined" aria-describedby="m-host-help"
          />
          <small id="m-host-help">{{ errors.hostname ?? "IP 주소나 호스트 이름" }}</small>
        </div>
        <div class="ids-field">
          <label class="ids-field__label" for="m-user">사용자 이름</label>
          <input id="m-user" v-model="form.username" class="ids-input" autocomplete="off" />
          <small>{{ allowsSsh ? "RDP와 SSH가 같이 쓰는 계정이에요" : "RDP에서 쓰는 계정이에요" }}</small>
        </div>
        <SecretField id="m-pw" v-model="form.password" v-model:clear="form.clearPassword" label="비밀번호" :stored="stored('password')" />
        </template>
      </fieldset>

      <fieldset v-if="!unsupported" class="ids-fieldset">
        <legend>깨우기 (WOL)</legend>
        <label class="ids-switch"><input v-model="form.wolEnabled" type="checkbox" role="switch" /><i></i>꺼진 PC를 접속할 때 깨워요</label>
        <template v-if="form.wolEnabled">
          <div class="ids-field ids-field--required" :class="{ 'ids-field--invalid': errors.wolMac }">
            <label class="ids-field__label" for="m-mac">MAC 주소</label>
            <input
              id="m-mac" v-model="form.wolMac" class="ids-input ids-input--mono" autocomplete="off" placeholder="AA:BB:CC:DD:EE:FF"
              :aria-invalid="errors.wolMac ? true : undefined" aria-describedby="m-mac-help"
            />
            <small id="m-mac-help">{{ errors.wolMac ?? "PC의 랜카드 주소예요" }}</small>
          </div>
          <Disclosure id="m-wol-advanced" v-model="form.wolAdvanced">
            <div class="ids-field" :class="{ 'ids-field--invalid': errors.wolWait }">
              <label class="ids-field__label" for="m-wol-wait">켜질 때까지 기다리는 시간 (초)</label>
              <input id="m-wol-wait" v-model.number="form.wolWait" class="ids-input ids-input--mono" type="number" min="10" max="600" inputmode="numeric" :aria-invalid="errors.wolWait ? true : undefined" aria-describedby="m-wol-wait-help" />
              <small id="m-wol-wait-help">{{ errors.wolWait ?? "접속할 때 PC를 깨우고 이 시간까지 켜지길 기다려요. 넘기면 접속에 실패해요." }}</small>
            </div>
            <div class="ids-fieldrow">
              <div class="ids-field">
                <label class="ids-field__label" for="m-wol-broadcast">브로드캐스트 주소</label>
                <input id="m-wol-broadcast" v-model="form.wolBroadcast" class="ids-input ids-input--mono" autocomplete="off" />
              </div>
              <div class="ids-field" :class="{ 'ids-field--invalid': errors.wolPort }">
                <label class="ids-field__label" for="m-wol-port">UDP 포트</label>
                <input id="m-wol-port" v-model.number="form.wolPort" class="ids-input ids-input--mono" type="number" min="1" max="65535" inputmode="numeric" />
                <small v-if="errors.wolPort">{{ errors.wolPort }}</small>
              </div>
            </div>
          </Disclosure>
        </template>
      </fieldset>

      <div v-if="errors.protocol && !unsupported" class="ids-alert ids-alert--err" role="alert"><span>{{ errors.protocol }}</span></div>

      <fieldset v-if="!unsupported" class="ids-fieldset">
        <legend>RDP (원격 데스크톱)</legend>
        <label v-if="allowsSsh" class="ids-switch"><input v-model="form.rdp.enabled" type="checkbox" role="switch" /><i></i>RDP 사용</label>
        <template v-if="form.rdp.enabled">
          <div class="ids-field" :class="{ 'ids-field--invalid': errors.rdpPort }">
            <label class="ids-field__label" for="m-rdp-port">포트</label>
            <input id="m-rdp-port" v-model.number="form.rdp.port" class="ids-input ids-input--mono" type="number" min="1" max="65535" inputmode="numeric" />
            <small v-if="errors.rdpPort">{{ errors.rdpPort }}</small>
          </div>
          <label class="ids-check"><input v-model="form.rdp.separate" type="checkbox" />공통 계정과 다른 계정을 써요</label>
          <template v-if="form.rdp.separate">
            <div class="ids-field">
              <label class="ids-field__label" for="m-rdp-user">RDP 사용자 이름</label>
              <input id="m-rdp-user" v-model="form.rdp.username" class="ids-input" autocomplete="off" />
            </div>
            <SecretField id="m-rdp-pw" v-model="form.rdp.password" v-model:clear="form.rdp.clearPassword" label="RDP 비밀번호" :stored="stored('rdp.password')" />
          </template>

          <div class="ids-field" :class="{ 'ids-field--invalid': errors.resolution }">
            <span class="ids-field__label" id="m-res-label">해상도</span>
            <div class="ids-segmented" role="group" aria-labelledby="m-res-label">
              <button type="button" :aria-pressed="form.rdp.resolution === 'auto'" @click="form.rdp.resolution = 'auto'">브라우저 크기에 맞춤</button>
              <button type="button" :aria-pressed="form.rdp.resolution === 'fixed'" @click="form.rdp.resolution = 'fixed'">고정</button>
            </div>
            <small v-if="errors.resolution">{{ errors.resolution }}</small>
            <small v-else-if="form.rdp.resolution === 'auto'">창 크기가 바뀌면 따라가요. PC가 지원하지 않으면 화면을 줄여서 보여줘요.</small>
            <small v-else>고정하면 화면을 창에 맞게 줄여서 보여줘요.</small>
          </div>
          <template v-if="form.rdp.resolution === 'fixed'">
            <div class="ids-fieldrow">
              <div class="ids-field">
                <label class="ids-field__label" for="m-res-w">가로</label>
                <input id="m-res-w" v-model.number="form.rdp.width" class="ids-input ids-input--mono" type="number" min="320" max="7680" inputmode="numeric" />
              </div>
              <div class="ids-field">
                <label class="ids-field__label" for="m-res-h">세로</label>
                <input id="m-res-h" v-model.number="form.rdp.height" class="ids-input ids-input--mono" type="number" min="240" max="4320" inputmode="numeric" />
              </div>
            </div>
            <div class="ids-field">
              <span class="ids-field__label" id="m-fit-label">표시 방식</span>
              <div class="ids-segmented" role="group" aria-labelledby="m-fit-label">
                <button type="button" :aria-pressed="form.rdp.fit" @click="form.rdp.fit = true">창에 맞게 채움</button>
                <button type="button" :aria-pressed="!form.rdp.fit" @click="form.rdp.fit = false">원래 크기</button>
              </div>
              <small v-if="form.rdp.fit">비율을 지켜 창에 가득 차게 늘이거나 줄여요.</small>
              <small v-else>크기를 바꾸지 않아요. 창보다 크면 스크롤해서 봐요.</small>
            </div>
          </template>

          <div class="ids-field">
            <label class="ids-field__label" for="m-rdp-hangul">한/영 키</label>
            <select id="m-rdp-hangul" v-model="form.rdp.hangulKey" class="ids-input">
              <option v-for="(label, key) in HANGUL_KEY_LABEL" :key="key" :value="(key as HangulKey)">{{ label }}</option>
            </select>
            <small>한/영 키를 누르면 원격에 이 키로 보내요. 원격 PC의 한/영 전환 키와 같게 맞춰요. Hangul 키는 RDP로 전달되지 않아서 그대로 두면 전환되지 않을 수 있어요.</small>
          </div>

          <Disclosure id="m-rdp-advanced" v-model="form.rdp.advanced">
            <div class="ids-fieldrow">
              <div class="ids-field">
                <label class="ids-field__label" for="m-rdp-security">보안 방식</label>
                <select id="m-rdp-security" v-model="form.rdp.security" class="ids-input">
                  <option value="any">자동</option><option value="nla">NLA</option><option value="tls">TLS</option><option value="rdp">RDP</option>
                </select>
              </div>
              <div class="ids-field">
                <label class="ids-field__label" for="m-rdp-depth">색 깊이</label>
                <select id="m-rdp-depth" v-model="form.rdp.colorDepth" class="ids-input">
                  <option value="">자동</option><option value="16">16비트</option><option value="24">24비트</option><option value="32">32비트</option>
                </select>
              </div>
            </div>
            <div class="ids-field">
              <label class="ids-field__label" for="m-rdp-dpi">DPI</label>
              <input id="m-rdp-dpi" v-model="form.rdp.dpi" class="ids-input ids-input--mono" inputmode="numeric" placeholder="자동 (96)" />
            </div>
            <label class="ids-switch"><input v-model="form.rdp.ignoreCert" type="checkbox" role="switch" /><i></i>인증서 오류를 무시해요</label>
            <label class="ids-switch"><input v-model="form.rdp.disableGfx" type="checkbox" role="switch" /><i></i>그래픽 파이프라인을 꺼요 (xrdp 권장)</label>
          </Disclosure>
        </template>
      </fieldset>

      <fieldset v-if="allowsSsh" class="ids-fieldset">
        <legend>SSH (터미널)</legend>
        <label class="ids-switch"><input v-model="form.ssh.enabled" type="checkbox" role="switch" /><i></i>SSH 사용</label>
        <template v-if="form.ssh.enabled">
          <div class="ids-field" :class="{ 'ids-field--invalid': errors.sshPort }">
            <label class="ids-field__label" for="m-ssh-port">포트</label>
            <input id="m-ssh-port" v-model.number="form.ssh.port" class="ids-input ids-input--mono" type="number" min="1" max="65535" inputmode="numeric" />
            <small v-if="errors.sshPort">{{ errors.sshPort }}</small>
          </div>
          <label class="ids-check"><input v-model="form.ssh.separate" type="checkbox" />공통 계정과 다른 계정을 써요</label>
          <template v-if="form.ssh.separate">
            <div class="ids-field">
              <label class="ids-field__label" for="m-ssh-user">SSH 사용자 이름</label>
              <input id="m-ssh-user" v-model="form.ssh.username" class="ids-input" autocomplete="off" />
            </div>
            <SecretField id="m-ssh-pw" v-model="form.ssh.password" v-model:clear="form.ssh.clearPassword" label="SSH 비밀번호" :stored="stored('ssh.password')" />
          </template>

          <div class="ids-field">
            <span class="ids-field__label" id="m-key-label">개인 키 (선택)</span>
            <label class="ids-file">
              <input type="file" aria-labelledby="m-key-label" @change="readKey" />
              <i class="ids-icon ids-icon--upload" aria-hidden="true"></i>
              <span class="ids-file__text"><b>파일 선택</b><span class="ids-file__name">끌어다 놓거나 눌러서 선택해요</span></span>
            </label>
            <small v-if="keyNote">{{ keyNote }}</small>
            <small v-else-if="stored('ssh.private-key') && !form.ssh.clearKey">저장된 키가 있어요. 바꿀 때만 선택해요.</small>
            <label v-if="stored('ssh.private-key')" class="ids-check">
              <input v-model="form.ssh.clearKey" type="checkbox" />저장된 키 지우기
            </label>
          </div>
          <div v-if="form.ssh.privateKey" class="ids-field">
            <label class="ids-field__label" for="m-ssh-pass">키 암호 (선택)</label>
            <input id="m-ssh-pass" v-model="form.ssh.passphrase" class="ids-input" type="password" autocomplete="new-password" />
          </div>
          <Disclosure id="m-ssh-advanced" v-model="form.ssh.advanced">
            <div class="ids-field">
              <label class="ids-field__label" for="m-ssh-key-text">개인 키 직접 입력</label>
              <textarea
                id="m-ssh-key-text" v-model="form.ssh.privateKey" class="ids-input ids-input--mono" rows="6" spellcheck="false" autocomplete="off"
                :placeholder="stored('ssh.private-key') && !form.ssh.clearKey ? '저장된 키가 있어요. 붙여넣으면 바꿔요.' : '-----BEGIN OPENSSH PRIVATE KEY-----'"
              ></textarea>
              <small>파일 대신 키 내용을 붙여넣어도 돼요. 위의 파일 선택과 같은 값이에요.</small>
            </div>
            <div class="ids-field">
              <label class="ids-field__label" for="m-ssh-font">글자 크기</label>
              <input id="m-ssh-font" v-model.number="form.ssh.fontSize" class="ids-input ids-input--mono" type="number" min="6" max="48" inputmode="numeric" />
            </div>
          </Disclosure>
        </template>
      </fieldset>
    </form>

    <div class="ids-drawer__foot">
      <button class="ids-btn ids-btn--ghost" type="button" data-ids-close>취소</button>
      <button class="ids-btn ids-btn--primary" type="submit" form="machine-form" :aria-busy="busy" :disabled="unsupported">
        <span v-if="busy" class="ids-spinner" aria-hidden="true"><i></i><i></i><i></i><i></i></span>{{ editing ? "저장" : "추가" }}
      </button>
    </div>
  </dialog>
</template>
