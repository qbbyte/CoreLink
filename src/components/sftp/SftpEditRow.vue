<script setup lang="ts">
/**
 * 新建文件夹 / 重命名共用的内联输入行。
 *
 * 只在出现时挂载，输入框自己抢焦点，省掉父组件 nextTick 里的 ref 操作。
 */

import { nextTick, onMounted, ref, watch } from "vue";
import type { EditingState } from "./useFileActions";

const props = defineProps<{
  modelValue: EditingState;
  busy: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: EditingState];
  submit: [];
  cancel: [];
}>();

const el = ref<HTMLInputElement>();

function focusInput() {
  nextTick(() => {
    el.value?.focus();
    // 重命名时全选，新建时是空串本来就没得选
    if (props.modelValue.mode === "rename") el.value?.select();
  });
}

onMounted(focusInput);
watch(() => props.modelValue.mode, focusInput);

function onInput(e: Event) {
  const value = (e.target as HTMLInputElement).value;
  emit("update:modelValue", { ...props.modelValue, value });
}
</script>

<template>
  <div class="edit-row">
    <span class="edit-label">{{ modelValue.mode === "mkdir" ? "新文件夹" : "重命名" }}</span>
    <input
      ref="el"
      :value="modelValue.value"
      class="edit-input"
      spellcheck="false"
      @input="onInput"
      @keyup.enter="emit('submit')"
      @keyup.esc="emit('cancel')"
    />
    <button class="mini-btn primary" :disabled="busy || !modelValue.value.trim()" @click="emit('submit')">
      确定
    </button>
    <button class="mini-btn" @click="emit('cancel')">取消</button>
  </div>
</template>
