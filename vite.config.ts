import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import UnoCSS from "unocss/vite";

export default defineConfig({
  plugins: [vue(), UnoCSS()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "chrome110",
    minify: "esbuild",
    sourcemap: false,
    rollupOptions: {
      output: {
        /**
         * 主包原先 610 KB 单文件，xterm、图标库和 Tauri API 全挤在一起，
         * 每次改一行组件都会让整个包失效。按「体积大且很少改」的维度切开：
         * 这些 vendor 包只在升级依赖时变，业务代码更新不再牵连它们。
         */
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@xterm")) return "vendor-xterm";
          if (id.includes("lucide-vue-next")) return "vendor-icons";
          if (id.includes("@tauri-apps")) return "vendor-tauri";
          if (id.includes("@vue") || /[\\/]vue[\\/]/.test(id)) return "vendor-vue";
          return;
        },
      },
    },
  },
});
