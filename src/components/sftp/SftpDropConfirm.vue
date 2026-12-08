<script setup lang="ts">
/**
 * 拖拽落点确认：目标目录在松手时定格，确认后才真正写远端。
 * 文件夹与不存在的项会被跳过，这里如实说明，避免用户以为全都传上去了。
 */

import { computed } from "vue";
import { ArrowDownToLine } from "lucide-vue-next";
import { fmtSize } from "../../store";
import type { PendingDrop } from "./useDragUpload";

const props = defineProps<{
  pending: PendingDrop;
}>();

const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();

const files = computed(() => props.pending.items.filter((i) => !i.dir));
const dirs = computed(() => props.pending.items.filter((i) => i.dir));
const total = computed(() => files.value.reduce((s, i) => s + i.size, 0));
</script>

<template>
  <Teleport to="body">
    <div class="cf-mask" @click.self="emit('cancel')">
      <div class="cf">
        <div class="cf-head">
          <span class="cf-title">确认上传到远端</span>
        </div>
        <div class="cf-body">
          <div class="drop-target">
            <span class="drop-target-k">目标目录</span>
            <span class="drop-target-v mono">{{ props.pending.dir || "/" }}</span>
          </div>

          <ul class="cf-list">
            <li v-for="f in props.pending.items.slice(0, 8)" :key="f.path" class="drop-item">
              <span class="ellipsis drop-nm">{{ f.name }}</span>
              <span class="drop-sz tabular">
                {{ f.dir ? "文件夹" : f.exists ? fmtSize(f.size) : "不存在" }}
              </span>
            </li>
            <li v-if="props.pending.items.length > 8" class="cf-more">
              等 {{ props.pending.items.length }} 项
            </li>
          </ul>

          <p class="cf-note drop-sum">共 {{ files.length }} 个文件 · {{ fmtSize(total) }}</p>
          <p v-if="dirs.length" class="cf-note drop-warn">
            {{ dirs.length }} 个文件夹暂不支持上传，会被跳过（可先压缩成 zip）。
          </p>
          <p v-if="!files.length" class="cf-note drop-warn">没有可上传的文件。</p>
        </div>
        <div class="cf-foot">
          <button class="mini-btn" @click="emit('cancel')">取消</button>
          <button class="mini-btn primary" :disabled="!files.length" @click="emit('confirm')">
            上传 {{ files.length }} 个文件
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
