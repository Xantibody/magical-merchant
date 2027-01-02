import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";

export default defineConfig({
  plugins: [solid(), tailwindcss()],
  optimizeDeps: {
    // 実行中に発見された依存は再最適化とページリロードを引き起こし、Vitest が
    // 「Vite unexpectedly reloaded a test」と警告する。テストからしか使わない
    // @tauri-apps/api/mocks は取りこぼしやすいので明示しておく。
    include: [
      "markdown-it",
      "shiki",
      "mermaid",
      "@solidjs/testing-library",
      "@xyflow/system",
      "@tauri-apps/api/mocks",
      "@tauri-apps/api/window",
      "@milkdown/kit/prose/history",
      "@milkdown/kit/prose/tables",
    ],
  },
  test: {
    setupFiles: ["./src/test-setup.ts"],
    browser: {
      provider: playwright(),
      enabled: true,
      // 手元でも CI でも Chromium の窓を開かない。並列で回すと窓が前面に出続ける
      headless: true,
      instances: [{ browser: "chromium" }],
    },
  },
});
