<!--
File        : web/src/components/SecretField.vue
Description : 비밀번호 입력칸. 저장된 값은 보여주지 않고, 바꿀 때만 입력하거나 지우기를 고른다
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
<script setup lang="ts">
import { ref } from "vue";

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
</script>

<template>
  <div class="ids-field">
    <label class="ids-field__label" :for="props.id">{{ props.label }}</label>
    <div class="ids-input-group">
      <input
        :id="props.id"
        v-model="value"
        class="ids-input"
        :type="reveal ? 'text' : 'password'"
        :placeholder="props.stored && !props.clear ? '바꿀 때만 입력해요' : ''"
        :autocomplete="props.autocomplete ?? 'new-password'"
        :disabled="props.clear"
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
    <label v-if="props.stored" class="ids-check">
      <input type="checkbox" :checked="props.clear" @change="emit('update:clear', ($event.target as HTMLInputElement).checked)" />저장된 비밀번호 지우기
    </label>
  </div>
</template>
