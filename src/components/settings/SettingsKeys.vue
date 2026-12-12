<script setup lang="ts">
/**
 * 快捷键速查。
 *
 * 快捷键原先只散落在各个按钮的 `title` 里，新用户基本发现不了；README 有一张完整的
 * 表，但没人会为了查一个键去翻文档。这一页就是那张表的应用内版本。
 *
 * 改动快捷键时两边要一起改（README「快捷键」一节），否则一定会漂。
 */

interface KeyRow {
  /** 组合键，逐个渲染成 <kbd>；同一行的备选写法用 "/" 单独一项 */
  keys: string[];
  desc: string;
}

interface KeyGroup {
  title: string;
  rows: KeyRow[];
}

const GROUPS: KeyGroup[] = [
  {
    title: "会话与标签",
    rows: [
      { keys: ["Ctrl", "T"], desc: "新建会话" },
      { keys: ["Ctrl", "W"], desc: "关闭当前标签，连带断开该连接" },
      { keys: ["Ctrl", "Tab"], desc: "切到下一个标签（到头绕回去）" },
      { keys: ["Ctrl", "Shift", "Tab"], desc: "切到上一个标签" },
      { keys: ["Alt", "1…9"], desc: "直达第 N 个标签" },
      { keys: ["Ctrl", "Shift", "F"], desc: "跳到主机库并聚焦搜索框" },
    ],
  },
  {
    title: "终端",
    rows: [
      { keys: ["Ctrl", "F"], desc: "在回滚缓冲里查找" },
      { keys: ["Ctrl", "Shift", "C"], desc: "复制选区" },
      { keys: ["Ctrl", "Shift", "V"], desc: "粘贴" },
      { keys: ["Ctrl", "C"], desc: "有选区时复制；无选区时发送中断" },
    ],
  },
  {
    title: "面板与界面",
    rows: [
      { keys: ["Ctrl", "J"], desc: "收起 / 展开右侧工具面板" },
      { keys: ["Ctrl", "Enter"], desc: "在「批量执行」页执行当前命令" },
      { keys: ["Esc"], desc: "关闭弹窗；收起窄窗的工具浮层；关查找框与右键菜单" },
      { keys: ["Tab", "Enter"], desc: "主机行、目录树、SFTP 文件行可聚焦，Enter 进入" },
      { keys: ["←", "→"], desc: "页签聚焦时切换工具页签，Home / End 到首尾" },
      { keys: ["滚轮"], desc: "在标签栏上横向滚动标签" },
      { keys: ["双击边界"], desc: "面板宽度回到默认值" },
      { keys: ["中键"], desc: "点标签即关闭" },
    ],
  },
];

// 提示语里的平台差异：代码里两者等价处理
const mac = navigator.platform.toLowerCase().includes("mac");
</script>

<template>
  <p class="note keys-note">
    {{ mac ? "macOS 上 Ctrl 一律换成 Cmd。" : "macOS 上把 Ctrl 换成 Cmd 即可。" }}
  </p>

  <template v-for="g in GROUPS" :key="g.title">
    <div class="sec">{{ g.title }}</div>
    <div class="card">
      <div v-for="r in g.rows" :key="r.desc" class="srow">
        <span class="slabel">{{ r.desc }}</span>
        <span class="keys">
          <kbd v-for="k in r.keys" :key="k">{{ k }}</kbd>
        </span>
      </div>
    </div>
  </template>
</template>

<style scoped>
/* 复用 settings.css 的 .sec / .card / .srow / .slabel，只补按键样式 */
.keys-note {
  margin-bottom: 2px;
}
.keys {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 3px;
}
kbd {
  font-family: var(--f-mono);
  font-size: 10px;
  line-height: 1;
  padding: 3px 5px;
  border: 1px solid var(--c-border-strong);
  border-bottom-width: 2px;
  border-radius: var(--r-xs);
  background: var(--c-bg-subtle);
  color: var(--c-text-secondary);
  white-space: nowrap;
}
</style>
