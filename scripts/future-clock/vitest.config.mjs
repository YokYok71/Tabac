// Vitest configuration of `npm run test:future`: the project's own test
// configuration plus the clock-shifting setup file. It lives INSIDE the
// repository because both halves need it: from outside, `vite` does not
// resolve, and Vitest refuses a setup file that is not under the root.
import { fileURLToPath, URL } from "node:url";
import { mergeConfig } from "vite";
import base from "../../vite.config.js";

const resolved = typeof base === "function" ? await base({ mode: "test", command: "serve" }) : base;

export default mergeConfig(resolved, {
  test: {
    // mergeConfig CONCATENATES arrays: the project's own setup file stays first.
    setupFiles: [fileURLToPath(new URL("./setup.mjs", import.meta.url))],
  },
});
