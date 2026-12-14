// Postgres asli (embedded) untuk test integrasi: trigger, FK komposit, dan FOR UPDATE perlu engine sungguhan.
import EmbeddedPostgres from "embedded-postgres";
import { rmSync } from "node:fs";
import path from "node:path";

export default async function globalSetup() {
  const dir = path.resolve(process.cwd(), ".test-pg");
  rmSync(dir, { recursive: true, force: true });
  const port = 54329;
  const pg = new EmbeddedPostgres({
    databaseDir: dir, user: "postgres", password: "test-only", port, persistent: false,
    onLog: () => {}, onError: () => {},
  });
  await pg.initialise();
  await pg.start();
  globalThis.__EMBEDDED_PG__ = pg;
  process.env.TEST_PG_ADMIN_URL = `postgres://postgres:test-only@127.0.0.1:${port}/postgres`;
}
