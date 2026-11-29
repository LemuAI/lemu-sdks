// The API serves both files from api/services/pixel/sdk/. Inside the Lemu app
// repository (sdks/js/packages/push) the build copies them there; on its own
// (the lemu-sdks repository) there is no API folder and the copy is skipped.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const HEADER = (what) => `/*
 * Lemu ${what}. Built from sdks/js/packages/push with \`npm run build\` in
 * sdks/js; do not edit here (plans/push-notifications.md).
 */
`;
const target = new URL("../../../../../api/services/pixel/sdk/", import.meta.url);
if (!existsSync(target)) {
  console.log("no api/services/pixel/sdk folder here; push.js and lemu-sw.js not copied");
} else {
  for (const [name, what] of [
    ["push", "web push page helper (push.js)"],
    ["lemu-sw", "push service worker (lemu-sw.js)"],
  ]) {
    const source = readFileSync(new URL(`../dist/${name}.js`, import.meta.url), "utf8");
    writeFileSync(new URL(`${name}.js`, target), HEADER(what) + source);
    console.log(`copied dist/${name}.js to api/services/pixel/sdk/${name}.js`);
  }
}
