<script setup lang="ts">
/**
 * 主机密钥的两层阻断界面：
 * - 首次连接（TOFU）：让用户核对指纹后写入 known_hosts
 * - 指纹变化：直接阻断，必须手动移除旧记录才能重连
 *
 * 两者互斥，指纹变化的优先级更高（后端只会返回其中一种）。
 */
import type { MismatchInfo, PendingKey } from "./useConnection";

defineProps<{
  pendingKey: PendingKey | null;
  mismatch: MismatchInfo | null;
}>();

const emit = defineEmits<{
  dismissKey: [];
  trust: [];
  dismissMismatch: [];
  forget: [];
}>();
</script>

<template>
  <!-- 首次连接：TOFU 确认 -->
  <div v-if="pendingKey" class="hk-mask" @click.self="emit('dismissKey')">
    <div class="hk-card">
      <div class="hk-head">
        <span class="hk-dot warn"></span>
        <span class="hk-title">首次连接该主机</span>
      </div>
      <div class="hk-body">
        <div class="hk-row">
          <span class="hk-k">主机</span>
          <span class="hk-v mono">{{ pendingKey.host }}:{{ pendingKey.port }}</span>
        </div>
        <div class="hk-row">
          <span class="hk-k">密钥类型</span>
          <span class="hk-v mono">{{ pendingKey.keyType }}</span>
        </div>
        <div class="hk-row">
          <span class="hk-k">指纹</span>
          <span class="hk-v mono fp">{{ pendingKey.fingerprint }}</span>
        </div>
        <p class="hk-note">
          请与服务器管理员核对指纹。信任后写入 known_hosts，后续指纹变化将被直接阻断。
        </p>
      </div>
      <div class="hk-foot">
        <button class="btn-ghost btn-tiny" @click="emit('dismissKey')">取消</button>
        <button class="btn-primary btn-tiny" @click="emit('trust')">信任并连接</button>
      </div>
    </div>
  </div>

  <!-- 指纹变化：强制阻断 -->
  <div v-else-if="mismatch" class="hk-mask">
    <div class="hk-card">
      <div class="hk-head">
        <span class="hk-dot danger"></span>
        <span class="hk-title danger-text">主机密钥已变化，连接已阻断</span>
      </div>
      <div class="hk-body">
        <div class="hk-row">
          <span class="hk-k">主机</span>
          <span class="hk-v mono">{{ mismatch.host }}:{{ mismatch.port }}</span>
        </div>
        <div class="hk-row">
          <span class="hk-k">已保存</span>
          <span class="hk-v mono fp">{{ mismatch.storedFingerprint }}</span>
        </div>
        <div class="hk-row">
          <span class="hk-k">本次提供</span>
          <span class="hk-v mono fp">{{ mismatch.fingerprint }}</span>
        </div>
        <p class="hk-note">
          可能原因：服务器重装、密钥轮换，或中间人攻击。确认无误后才能移除旧记录重新信任。
        </p>
      </div>
      <div class="hk-foot">
        <button class="btn-ghost btn-tiny" @click="emit('dismissMismatch')">取消</button>
        <button class="btn-danger btn-tiny" @click="emit('forget')">移除旧记录并重连</button>
      </div>
    </div>
  </div>
</template>
