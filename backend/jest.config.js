/** @type {import("jest").Config} **/
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/tests"],
  testMatch: ["**/*.test.ts"],
  // Fastify 5 (light-my-request, @fastify/cookie) memakai paket `cookie` v2 yang hanya ESM, dan
  // @fastify/cookie memuatnya lewat import(). Node 22 di produksi sanggup, Jest (mode CommonJS) tidak:
  // kedua paket itu diubah ke CommonJS khusus saat test.
  transform: {
    "^.+\\.ts$": "ts-jest",
    "[/\\\\]node_modules[/\\\\](@fastify[/\\\\])?cookie[/\\\\].+\\.js$": ["ts-jest", { tsconfig: { allowJs: true } }],
  },
  transformIgnorePatterns: ["[/\\\\]node_modules[/\\\\](?!(@fastify[/\\\\])?cookie[/\\\\])"],
  globalSetup: "<rootDir>/tests/global-setup.mjs",
  globalTeardown: "<rootDir>/tests/global-teardown.mjs",
  // Postgres embedded perlu waktu untuk initdb pada run pertama.
  testTimeout: 120000,
};
