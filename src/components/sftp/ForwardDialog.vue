<script setup lang="ts">
/**
 * 端口转发面板：本地转发（`-L`）与动态转发（`-D`，SOCKS5）。
 *
 * 规则真正跑在 Rust 侧（监听端口也在那边），这里只收集参数和展示结果；
 * 任何操作之后都整体重拉一次列表，不自己猜列表该怎么变。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  ArrowRightLeft,
  LoaderCircle,
  Plus,
  Trash2,
  X,
} from "lucide-vue-next";
import {
  forwardLabel,
  refreshForwards,
  startForward,
  stopForward,
  store,
} from "../../store";
import { errText } from "../../utils/error";

const kind = ref<"local" | "dynamic">("local");
const bindHost = ref("127.0.0.1");
const bindPort = ref<number | null>(8080);
const destHost = ref("127.0.0.1");
const destPort = ref<number | null>(3306);
const busy = ref(false);
const stopping = ref("");
const err = ref("");

const connected = computed(() => !!store.conn.sessionId);

function close() {
  store.forwardOpen = false;
}

async function submit() {
  if (busy.value || !connected.value) return;
  err.value = "";
  if (!bindPort.value) {
    err.value = "本地端口不能为空";
    return;
  }
  if (kind.value === "local" && (!destHost.value.trim() || !destPort.value)) {
    err.value = "目标主机与目标端口都要填";
    return;
  }

  busy.value = true;
  try {
    await startForward({
      kind: kind.value,
      bindHost: bindHost.value.trim() || "127.0.0.1",
      bindPort: Number(bindPort.value),
      destHost: kind.value === "local" ? destHost.value.trim() : "",
      destPort: kind.value === "local" ? Number(destPort.value) : 0,
    });
  } catch (e) {
    err.value = errText(e, "开启转发失败");
  } finally {
    busy.value = false;
  }
}

async function stop(id: string) {
  stopping.value = id;
  err.value = "";
  try {
    await stopForward(id);
  } catch (e) {
    err.value = errText(e, "停止转发失败");
  } finally {
    stopping.value = "";
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  close();
}

// 切标签等于换了另一条连接，列表要跟着换
watch(
  () => store.conn.sessionId,
  () => {
    err.value = "";
    void refreshForwards();
  }
);

onMounted(() => {
  window.addEventListener("keydown", onKey, true);
  void refreshForwards();
});
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
</script>

<template>
  <Teleport to="body">
    <div class="fw-mask" @click.self="close" @contextmenu.prevent>
      <div class="fw" role="dialog" aria-modal="true">
        <header class="fw-head">
          <ArrowRightLeft :size="14" :stroke-width="1.5" />
          <span class="fw-title">端口转发</span>
          <span class="fw-sub mono ellipsis">{{ store.conn.banner || "未连接" }}</span>
          <span class="grow"></span>
          <button class="fw-x" title="关闭（Esc）" @click="close">
            <X :size="14" :stroke-width="1.5" />
          </button>
        </header>

        <div class="fw-body">
          <p v-if="!connected" class="fw-hint">
            转发要跑在已有连接上，先连一台主机。
          </p>

          <ul v-if="store.forwards.length" class="fw-list">
            <li v-for="f in store.forwards" :key="f.id">
              <span class="fw-kind" :class="f.kind">{{
                f.kind === "local" ? "本地" : "动态"
              }}</span>
              <span class="fw-rule mono ellipsis">{{ forwardLabel(f) }}</span>
              <button
                class="fw-stop"
                title="停止这条转发"
                :disabled="stopping === f.id"
                @click="stop(f.id)"
              >
                <LoaderCircle
                  v-if="stopping === f.id"
                  :size="12"
                  :stroke-width="1.5"
                  class="fw-spin"
                />
                <Trash2 v-else :size="12" :stroke-width="1.5" />
              </button>
            </li>
          </ul>
          <p v-else class="fw-empty">还没有转发规则。</p>

          <div class="fw-form">
            <div class="fw-seg">
              <button :class="{ on: kind === 'local' }" @click="kind = 'local'">
                本地转发 -L
              </button>
              <button :class="{ on: kind === 'dynamic' }" @click="kind = 'dynamic'">
                动态转发 -D
              </button>
            </div>

            <div class="fw-row">
              <label class="fw-field grow">
                <span class="fw-label">本地地址</span>
                <input v-model="bindHost" class="fw-input mono" spellcheck="false" />
              </label>
              <label class="fw-field port">
                <span class="fw-label">本地端口</span>
                <input
                  v-model.number="bindPort"
                  class="fw-input mono tabular"
                  placeholder="8080"
                  spellcheck="false"
                />
              </label>
            </div>

            <div v-if="kind === 'local'" class="fw-row">
              <label class="fw-field grow">
                <span class="fw-label">目标主机</span>
                <input
                  v-model="destHost"
                  class="fw-input mono"
                  placeholder="127.0.0.1"
                  spellcheck="false"
                />
              </label>
              <label class="fw-field port">
                <span class="fw-label">目标端口</span>
                <input
                  v-model.number="destPort"
                  class="fw-input mono tabular"
                  placeholder="3306"
                  spellcheck="false"
                />
              </label>
            </div>
            <p v-else class="fw-tip">
              开好后把应用代理指向
              <code class="mono">socks5://127.0.0.1:{{ bindPort || 1080 }}</code>
            </p>

            <p v-if="err" class="fw-err">{{ err }}</p>

            <div class="fw-actions">
              <button
                class="fw-btn primary"
                :disabled="!connected || busy"
                @click="submit"
              >
                <LoaderCircle
                  v-if="busy"
                  :size="12"
                  :stroke-width="1.5"
                  class="fw-spin"
                />
                <Plus v-else :size="12" :stroke-width="1.5" />
                <span>{{ busy ? "开启中…" : "开始转发" }}</span>
              </button>
              <span class="grow"></span>
              <span class="fw-note">默认只监听本机，绑 0.0.0.0 会暴露到局域网</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.fw-mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(28, 36, 48, 0.18);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  z-index: 120;
}

.fw {
  width: 520px;
  max-width: calc(100vw - 48px);
  display: flex;
  flex-direction: column;
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 32px rgba(28, 42, 66, 0.16);
  overflow: hidden;
}

.fw-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
  color: var(--c-text-secondary);
}
.fw-title {
  font-size: var(--fs-14);
  font-weight: 600;
  color: var(--c-text-primary);
}
.fw-sub {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  max-width: 240px;
}
.fw-x {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
}
.fw-x:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

.fw-body {
  padding: var(--pad-dialog-y) var(--pad-dialog-x);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.fw-hint,
.fw-empty {
  margin: 0;
  font-size: var(--fs-12);
  color: var(--c-text-tertiary);
}

.fw-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 168px;
  overflow-y: auto;
}
.fw-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
}
.fw-kind {
  flex: 0 0 auto;
  font-size: var(--fs-11);
  padding: 1px 6px;
  border-radius: var(--r-xs);
  color: var(--c-text-secondary);
  background: var(--c-bg-surface);
  border: 1px solid var(--c-border-subtle);
}
.fw-kind.local {
  color: var(--c-accent);
  border-color: var(--c-accent-soft);
  background: var(--c-accent-soft);
}
.fw-rule {
  flex: 1 1 auto;
  font-size: var(--fs-12);
  color: var(--c-text-primary);
}
.fw-stop {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.fw-stop:hover:not(:disabled) {
  color: var(--c-danger);
  background: var(--c-bg-hover);
}

.fw-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--c-border-subtle);
}

.fw-seg {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  border: 1px solid var(--c-border-subtle);
}
.fw-seg button {
  flex: 1 1 0;
  height: 24px;
  border-radius: var(--r-xs);
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.fw-seg button.on {
  background: var(--c-bg-surface);
  color: var(--c-accent);
  box-shadow: 0 1px 2px rgba(28, 42, 66, 0.08);
}

.fw-row {
  display: flex;
  gap: var(--s-2);
}
.fw-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.fw-field.grow {
  flex: 1 1 auto;
}
.fw-field.port {
  flex: 0 0 96px;
}
.fw-label {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.fw-input {
  height: 30px;
  width: 100%;
  padding: 0 var(--s-2);
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  font-size: var(--fs-13);
  outline: none;
  transition: border-color var(--dur-fast), background var(--dur-fast);
}
.fw-input:focus {
  border-color: var(--c-accent);
  background: var(--c-bg-surface);
}

.fw-tip,
.fw-note {
  margin: 0;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  line-height: 1.6;
}
.fw-tip code {
  padding: 1px 4px;
  border-radius: var(--r-xs);
  background: var(--c-bg-subtle);
  border: 1px solid var(--c-border-subtle);
  font-size: var(--fs-11);
}
.fw-err {
  margin: 0;
  font-size: var(--fs-12);
  color: var(--c-danger);
}

.fw-actions {
  display: flex;
  align-items: center;
  gap: var(--s-2);
}
.fw-btn {
  height: 28px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 4px;
  border-radius: var(--r-sm);
  font-size: var(--fs-12);
  border: 1px solid var(--c-border-strong);
  color: var(--c-text-secondary);
  background: transparent;
}
.fw-btn.primary {
  background: var(--c-accent);
  border-color: var(--c-accent);
  color: #fff;
}
.fw-btn.primary:hover:not(:disabled) {
  background: var(--c-accent-hover);
}
.fw-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.fw-spin {
  animation: fw-spin 0.9s linear infinite;
}
@keyframes fw-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
