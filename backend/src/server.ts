import { loadEnv } from "./config/env";
import { createPool } from "./config/db";
import { createRedis } from "./config/redis";
import { buildApp } from "./app";

async function start() {
  const env = loadEnv();
  const pool = createPool(env.DATABASE_URL);
  const redis = createRedis(env.REDIS_URL);
  redis.on("error", (err) => console.error("Redis error:", err.message));

  const app = await buildApp({ env, pool, redis });
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info({ app_env: env.APP_ENV }, "Backend Shidokan berjalan");

  const shutdown = async () => {
    await app.close();
    await pool.end();
    redis.disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  console.error("Gagal start:", err.message);
  process.exit(1);
});
