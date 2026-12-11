<script setup lang="ts">
/**
 * 会话包：导出 / 导入一个加密文件。
 *
 * 加密在前端做（WebCrypto），读写文件走 Rust 的 `local_read_text` / `local_write_text`，
 * 路径由系统对话框给。导入按 `user@host:port` 去重：已存在的一律跳过，
 * 不覆盖本机会话 —— 外来的默认值盖掉已经用熟的记录是纯损失。
 */

import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, Check, Download, FileKey2, Upload, X } from "lucide-vue-next";
import { localReadText, localWriteText } from "../api/local";
import { sessionUpsert } from "../api/session";
import { loadCredential, saveCredential, store } from "../store";
import type { SessionMeta } from "../types";
import {
  buildPayload,
  decryptBundle,
  encryptBundle,
  mergeSessions,
  type BundleCredential,
} from "../utils/bundle";
import { errText } from "../utils/error";

/** 导出时连密码一起带走的会话上限：口令太大用户也记不住，这里只是提示 */
const MIN_PASS = 8;

const mode = computed(() => store.ui.bundleOpen);
const pass = ref("");
const pass2 = ref("");
const withCreds = ref(false);
const busy = ref(false);
const err = ref("");
/** 导出成功的文件路径 / 导入结果摘要 */
const done = ref("");
const pickedFile = ref("");
const imported = ref("");

const isExport = computed(() => mode.value === "export");
const savedCount = computed(() => store.sessions.filter((s) => s.savePassword).length);
const canSubmit = computed(() => {
  if (busy.value) return false;
  if (pass.value.length < MIN_PASS) return false;
  if (isExport.value) return pass.value === pass2.value;
  return !!pickedFile.value;
});

function reset() {
  pass.value = "";
  pass2.value = "";
  withCreds.value = false;
  err.value = "";
  done.value = "";
  imported.value = "";
  pickedFile.value = "";
  busy.value = false;
}

watch(mode, (m) => {
  if (m) reset();
});

function close() {
  store.ui.bundleOpen = null;
}

/** 导出：先问口令，再选落盘位置，最后加密写入 */
async function doExport() {
  if (!canSubmit.value) return;
  busy.value = true;
  err.value = "";
  try {
    const path = await saveDialog({
      title: "导出会话包",
      defaultPath: "coreterm-sessions.ctbundle",
      filters: [{ name: "CoreTerm 会话包", extensions: ["ctbundle", "json"] }],
    });
    if (!path) {
      busy.value = false;
      return;
    }
    const creds: BundleCredential[] = [];
    if (withCreds.value) {
      // 密码在系统凭据库里，只能逐个取；取不到的跳过，不让整次导出失败
      for (const s of store.sessions) {
        if (!s.savePassword) continue;
        const password = await loadCredential(s);
        if (password) creds.push({ host: s.host, port: s.port, user: s.user, password });
      }
    }
    const text = await encryptBundle(buildPayload(store.sessions, creds), pass.value);
    await localWriteText(path, text);
    done.value = path;
    pass.value = "";
    pass2.value = "";
  } catch (e) {
    err.value = errText(e, "导出失败");
  } finally {
    busy.value = false;
  }
}

async function pickFile() {
  err.value = "";
  try {
    const path = await openDialog({
      title: "选择会话包",
      multiple: false,
      directory: false,
      filters: [{ name: "CoreTerm 会话包", extensions: ["ctbundle", "json"] }],
    });
    if (typeof path === "string") {
      pickedFile.value = path;
      imported.value = "";
    }
  } catch (e) {
    err.value = errText(e, "选择文件失败");
  }
}

/** 导入：解密 → 去重 → 逐条写入 → 还原密码 → 汇总 */
async function doImport() {
  if (!canSubmit.value) return;
  busy.value = true;
  err.value = "";
  try {
    const text = await localReadText(pickedFile.value);
    const payload = await decryptBundle(text, pass.value);
    const { fresh, skipped } = mergeSessions(store.sessions, payload.sessions, () =>
      crypto.randomUUID()
    );

    let failed = 0;
    const written: SessionMeta[] = [];
    for (const meta of fresh) {
      try {
        store.sessions = await sessionUpsert(meta);
        written.push(meta);
      } catch {
        failed += 1;
      }
    }

    // 只给"这次新建的"还原密码，不碰本机已有会话的凭据
    let restored = 0;
    if (payload.credentials?.length) {
      const byKey = new Map(payload.credentials.map((c) => [`${c.user}@${c.host}:${c.port}`, c]));
      for (const s of written) {
        if (!s.savePassword) continue;
        const hit = byKey.get(`${s.user}@${s.host}:${s.port}`);
        if (!hit || !hit.password) continue;
        try {
          await saveCredential(s, hit.password);
          restored += 1;
        } catch {
          // 凭据库写不进去不影响会话本身
        }
      }
    }

    const parts = [`新增 ${written.length} 台`];
    if (skipped) parts.push(`跳过已存在 ${skipped} 台`);
    if (failed) parts.push(`写入失败 ${failed} 台`);
    if (restored) parts.push(`恢复密码 ${restored} 个`);
    imported.value = parts.join(" · ");
    pass.value = "";
    pickedFile.value = "";
  } catch (e) {
    err.value = errText(e, "导入失败");
  } finally {
    busy.value = false;
  }
}

function submit() {
  if (isExport.value) void doExport();
  else void doImport();
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && store.ui.bundleOpen) {
    e.stopPropagation();
    close();
  }
}

onMounted(() => window.addEventListener("keydown", onKey, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
</script>

<template>
  <div v-if="store.ui.bundleOpen" class="bd-mask" @click.self="close">
    <div class="bd" role="dialog" aria-modal="true">
      <header class="bd-head">
        <FileKey2 :size="15" :stroke-width="1.5" class="bd-ico" />
        <span class="bd-title">{{ isExport ? "导出会话包" : "导入会话包" }}</span>
        <span class="bd-sub">
          {{ isExport ? `${store.sessions.length} 个会话` : "AES-256-GCM · PBKDF2" }}
        </span>
        <button class="close" title="关闭（Esc）" @click="close">
          <X :size="15" :stroke-width="1.5" />
        </button>
      </header>

      <div class="bd-body">
        <p class="bd-lead">
          {{
            isExport
              ? "把主机、分组和连接方式装进一个加密文件，换机器或交给同事都能直接用。"
              : "选择一个会话包，输入导出时设的口令。已存在的主机会跳过，不会覆盖本机记录。"
          }}
        </p>

        <label v-if="!isExport" class="field">
          <span class="label">文件</span>
          <div class="file-row">
            <button class="btn-ghost pick" @click="pickFile">
              <Upload :size="12" :stroke-width="1.5" />
              选择…
            </button>
            <span class="path ellipsis" :title="pickedFile">{{ pickedFile || "尚未选择" }}</span>
          </div>
        </label>

        <label class="field">
          <span class="label">口令</span>
          <input
            v-model="pass"
            class="input"
            type="password"
            autocomplete="new-password"
            spellcheck="false"
            :placeholder="isExport ? `至少 ${MIN_PASS} 位，别忘了它` : '导出时设的口令'"
          />
        </label>

        <label v-if="isExport" class="field">
          <span class="label">确认口令</span>
          <input
            v-model="pass2"
            class="input"
            type="password"
            autocomplete="new-password"
            spellcheck="false"
            placeholder="再输一次"
          />
          <span v-if="pass2 && pass !== pass2" class="hint hint-warn">两次输入不一致</span>
        </label>

        <label v-if="isExport" class="check" :class="{ off: !savedCount }">
          <input v-model="withCreds" type="checkbox" :disabled="!savedCount" />
          <span>
            连密码一起导出
            <em v-if="savedCount">（{{ savedCount }} 个已保存）</em>
            <em v-else>（本机没有保存过密码）</em>
          </span>
        </label>

        <p v-if="isExport && withCreds && savedCount" class="warn">
          <AlertTriangle :size="12" :stroke-width="1.5" />
          包里会带明文可解的密码。只发给你信任的人，别放公开网盘。
        </p>

        <p v-if="err" class="err">{{ err }}</p>

        <p v-if="done" class="ok">
          <Check :size="12" :stroke-width="2" />
          已导出到 <span class="mono">{{ done }}</span>
        </p>

        <p v-if="imported" class="ok">
          <Check :size="12" :stroke-width="2" />
          {{ imported }}
        </p>

        <p class="bd-note">
          文件里是 AES-256-GCM 密文，密钥由口令经 PBKDF2-SHA256（21 万轮）派生；
          口令丢了无法找回，文件里也不含任何可用于爆破的校验字段。
        </p>
      </div>

      <footer class="bd-foot">
        <button class="btn-ghost" @click="close">{{ done || imported ? "关闭" : "取消" }}</button>
        <button class="btn-primary" :disabled="!canSubmit" @click="submit">
          <component :is="isExport ? Download : Upload" :size="13" :stroke-width="1.5" />
          {{ busy ? "处理中…" : isExport ? "加密导出" : "解密并导入" }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.bd-mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--c-overlay);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  z-index: 110;
}

.bd {
  width: 480px;
  max-width: calc(100vw - 48px);
  display: flex;
  flex-direction: column;
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: var(--rim-inset), 0 0 0 1px var(--glass-border), var(--shadow-float);
  overflow: hidden;
}

.bd-head {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  height: 46px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
}
.bd-ico {
  color: var(--c-accent);
}
.bd-title {
  font-size: var(--fs-15);
  font-weight: 600;
}
.bd-sub {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.close {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
}
.close:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

.bd-body {
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
  padding: var(--s-3) var(--pad-dialog-x) var(--s-2);
}

.bd-lead {
  margin: 0;
  font-size: var(--fs-12);
  line-height: 1.6;
  color: var(--c-text-secondary);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.label {
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.input {
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--c-field-border);
  border-radius: var(--r-sm);
  background: var(--c-field-bg);
  font-size: var(--fs-12);
  color: var(--c-text-primary);
}
.input:focus {
  outline: none;
  border-color: var(--c-accent);
  box-shadow: 0 0 0 3px var(--c-accent-soft);
}

.file-row {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  min-width: 0;
}
.pick {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
}
.path {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

.check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.check.off {
  color: var(--c-text-disabled);
}
.check em {
  font-style: normal;
  color: var(--c-text-tertiary);
}

.hint {
  font-size: 10px;
  color: var(--c-text-tertiary);
}
.hint-warn {
  color: var(--c-warning);
}

.warn {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 0;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  background: color-mix(in srgb, var(--c-warning) 12%, transparent);
  color: var(--c-warning);
  font-size: var(--fs-11);
  line-height: 1.5;
}

.err {
  margin: 0;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  background: var(--c-danger-soft);
  color: var(--c-danger);
  font-size: var(--fs-11);
  line-height: 1.5;
}

.ok {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0;
  font-size: var(--fs-11);
  color: var(--c-success);
  word-break: break-all;
}
.ok .mono {
  font-family: var(--font-mono);
}

.bd-note {
  margin: 0;
  font-size: 10px;
  line-height: 1.6;
  color: var(--c-text-disabled);
}

.bd-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--s-2);
  padding: var(--s-2) var(--pad-dialog-x) var(--s-3);
}
</style>
