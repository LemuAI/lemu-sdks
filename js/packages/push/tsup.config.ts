import { defineConfig } from "tsup";

export default defineConfig({
  // push.js: loaded by lemu.js when the site calls lemu("push.*").
  // lemu-sw.js: the service worker, served from the brand's own origin.
  entry: { push: "src/page.ts", "lemu-sw": "src/sw.ts" },
  format: ["iife"],
  platform: "browser",
  target: "es2017",
  minify: true,
  outExtension: () => ({ js: ".js" }),
  dts: false,
  clean: true,
  sourcemap: false,
});
