import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));

export default {
  resolve: {
    alias: { "@": path.resolve(root, "src") },
  },
  test: {
    env: { DATABASE_URL: "file:./test.db" },
    fileParallelism: false,
    // SQLite on Windows serialises concurrent transactions and fsyncs on every
    // write, so the invariant tests need a generous budget on slow disks.
    testTimeout: 60000,
    hookTimeout: 120000,
  },
};
