<script setup lang="ts">
/**
 * 设置 · 登录：提示符模板与自定义脚本。
 *
 * 模板按钮点下去会立刻把命令送进当前会话 —— 登录脚本本来只在连接时执行一次，
 * 不这么做用户会以为点了没反应。
 */

import { ChevronRight, Eraser, RotateCcw, Wand2 } from "lucide-vue-next";
import {
  BT_PS1_SCRIPT,
  DEFAULT_PS1_SCRIPT,
  oneLineScript,
  pushToActiveSession,
  setLoginClear,
  setLoginScript,
  store,
} from "../../store";

/** 点模板就立刻打到当前会话，否则用户会以为没生效 */
async function useTemplate(script: string) {
  setLoginScript(script);
  await pushToActiveSession(oneLineScript(script));
}

/** 恢复服务器原生提示符：清掉自定义脚本，并把当前会话的 PS1 还原 */
async function resetPs1() {
  setLoginScript("");
  await pushToActiveSession(DEFAULT_PS1_SCRIPT);
}
</script>

<template>
  <div class="sec">提示符</div>
  <div class="card">
    <button class="srow" @click="useTemplate(BT_PS1_SCRIPT)">
      <span class="sico">
        <Wand2 :size="12" :stroke-width="1.5" />
      </span>
      <span class="slabel">宝塔风格</span>
      <span class="sval">橙色主机名 · 方括号</span>
      <ChevronRight class="chev" :size="14" :stroke-width="1.5" />
    </button>

    <button class="srow" :disabled="!store.ui.loginScript" @click="resetPs1">
      <span class="sico">
        <RotateCcw :size="12" :stroke-width="1.5" />
      </span>
      <span class="slabel">恢复默认</span>
      <span class="sval">服务器原生提示符</span>
    </button>

    <div class="srow">
      <span class="sico">
        <Eraser :size="12" :stroke-width="1.5" />
      </span>
      <span class="slabel">执行后清屏</span>
      <span class="sval">擦掉命令回显</span>
      <button
        class="switch"
        :class="{ on: store.ui.loginScriptClear }"
        role="switch"
        :aria-checked="store.ui.loginScriptClear"
        @click="setLoginClear(!store.ui.loginScriptClear)"
      >
        <i></i>
      </button>
    </div>
  </div>

  <div class="sec">自定义脚本</div>
  <div class="card">
    <textarea
      class="area"
      rows="6"
      spellcheck="false"
      placeholder="例如：export PS1=... ; alias ls='ls --color=auto'"
      :value="store.ui.loginScript"
      @input="setLoginScript(($event.target as HTMLTextAreaElement).value)"
    ></textarea>
    <div class="area-foot">连接成功后自动执行一次 · 上方按钮点击即应用到当前会话</div>
  </div>

  <p class="note">
    多行会合并成一条命令执行，<span class="mono">#</span> 注释行会被忽略。只影响当前会话，
    不改服务器文件；想永久生效请写进 <span class="mono">~/.bashrc</span>。
  </p>
</template>
