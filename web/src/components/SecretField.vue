<!--
File        : web/src/components/SecretField.vue
Description : 비밀번호 입력칸. 저장된 값은 가려서 "입력돼 있음"으로 보여주고, 누르면 비우고 새로 입력하게 한다
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
import { computed, nextTick, ref } from "vue";

const MASK = "••••••••••";

const props = defineProps<{
  id: string;
  label: string;
  /** 서버에 이미 저장돼 있다 */
  stored: boolean;
  clear: boolean;
  autocomplete?: string;
}>();
const value = defineModel<string>({ required: true });
const emit = defineEmits<{ "update:clear": [value: boolean] }>();

const reveal = ref(false);
const editing = ref(false);
const input = ref<HTMLInputElement | null>(null);

// 저장돼 있고 아직 건드리지 않았으면 가려진 표시를 보여준다
const masked = computed(() => props.stored && !props.clear && !editing.value && value.value === "");

async function startEdit() {
  editing.value = true;
  await nextTick();
  input.value?.focus();
}

// 아무것도 입력하지 않고 나가면 저장된 값을 그대로 둔다
function leave() {
  if (value.value === "") editing.value = false;
}
</script>

<template>
  <div class="ids-field">
    <label class="ids-field__label" :for="props.id">{{ props.label }}</label>
    <div class="ids-input-group">
      <input
        v-if="masked"
        :id="props.id"
        class="ids-input"
        type="text"
        readonly
        :value="MASK"
        :aria-describedby="`${props.id}-hint`"
        @focus="startEdit"
        @click="startEdit"
      />
      <input
        v-else
        :id="props.id"
        ref="input"
        v-model="value"
        class="ids-input"
        :type="reveal ? 'text' : 'password'"
        :placeholder="props.clear ? '저장된 비밀번호를 지워요' : props.stored ? '새 비밀번호' : ''"
        :autocomplete="props.autocomplete ?? 'new-password'"
        :disabled="props.clear"
        @blur="leave"
      />
      <button
        class="ids-input-group__btn"
        type="button"
        :aria-label="reveal ? '비밀번호 숨기기' : '비밀번호 보기'"
        :aria-pressed="reveal"
        :disabled="masked || props.clear"
        @click="reveal = !reveal"
      >
        <i class="ids-icon" :class="reveal ? 'ids-icon--eye-off' : 'ids-icon--eye'" aria-hidden="true"></i>
      </button>
    </div>
    <small v-if="masked" :id="`${props.id}-hint`">저장돼 있어요. 바꾸려면 눌러서 새로 입력해요.</small>
    <label v-if="props.stored" class="ids-check">
      <input type="checkbox" :checked="props.clear" @change="emit('update:clear', ($event.target as HTMLInputElement).checked)" />저장된 비밀번호 지우기
    </label>
  </div>
</template>
