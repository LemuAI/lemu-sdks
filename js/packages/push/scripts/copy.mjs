// The API serves both files from api/services/pixel/sdk/.
import { readFileSync, writeFileSync } from "node:fs";

const HEADER = (what) => `/*
 * Lemu ${what}. Built from sdks/js/packages/push with \`npm run build\` in
 * sdks/js; do not edit here (plans/push-notifications.md).
 */
`;
for (const [name, what] of [
  ["push", "web push page helper (push.js)"],
  ["lemu-sw", "push service worker (lemu-sw.js)"],
]) {
  const source = readFileSync(new URL(`../dist/${name}.js`, import.meta.url), "utf8");
  writeFileSync(new URL(`../../../../../api/services/pixel/sdk/${name}.js`, import.meta.url), HEADER(what) + source);
  console.log(`copied dist/${name}.js to api/services/pixel/sdk/${name}.js`);
}
