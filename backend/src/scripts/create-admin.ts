import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { openVerifiedPool, runScript } from "./_common";

// Kredensial dibaca dari environment (bukan argumen) agar tidak masuk riwayat shell / daftar proses.
runScript(async () => {
  const username = process.env.ADMIN_USERNAME?.trim().toLowerCase();
  const name = process.env.ADMIN_NAME?.trim();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const role = Number(process.env.ADMIN_ROLE ?? 1);
  if (!username || !name) throw new Error("ADMIN_USERNAME dan ADMIN_NAME wajib");
  if (password.length < 12) throw new Error("ADMIN_PASSWORD minimal 12 karakter");
  if (role !== 1 && role !== 2) throw new Error("ADMIN_ROLE harus 1 (admin) atau 2 (superadmin)");

  const { pool } = await openVerifiedPool();
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  // Bila username sudah ada: ganti password + naikkan credential_version (sesi lama gugur).
  await pool.query(
    `INSERT INTO admin_users (id, username, name, password_hash, role) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (username) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash,
       role = EXCLUDED.role, is_active = TRUE, credential_version = admin_users.credential_version + 1`,
    [randomUUID(), username, name, hash, role],
  );
  console.log(`Admin '${username}' disimpan (role ${role})`);
  await pool.end();
});
