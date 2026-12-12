import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.HUBSTAGE_DB = path.join(mkdtempSync(path.join(tmpdir(), "hubstage-auth-")), "test.db");

const { getDb } = await import("../src/server/db.ts");
const { authenticate, createSession, createUser, deleteSession, hashPassword, userForSession, verifyPassword } = await import("../src/server/auth.ts");

test("parola se salvează doar ca hash și se verifică", async () => {
  const hash = await hashPassword("parola-buna-123");
  assert.ok(!hash.includes("parola-buna-123"));
  assert.equal(await verifyPassword("parola-buna-123", hash), true);
  assert.equal(await verifyPassword("alta-parola", hash), false);
  assert.notEqual(await hashPassword("parola-buna-123"), hash);
});

test("contul se creează o singură dată pe email, indiferent de majuscule", async () => {
  const user = await createUser({ name: "Ana Pop", email: "Ana@Exemplu.ro", password: "parola-buna-123" });
  assert.ok(user);
  assert.equal(user.email, "ana@exemplu.ro");
  assert.equal(await createUser({ name: "Alt", email: "ana@exemplu.RO", password: "altceva-123" }), null);
});

test("autentificarea cere emailul și parola corecte", async () => {
  assert.equal((await authenticate(" ANA@exemplu.ro ", "parola-buna-123"))?.name, "Ana Pop");
  assert.equal(await authenticate("ana@exemplu.ro", "gresita"), null);
  assert.equal(await authenticate("nimeni@exemplu.ro", "parola-buna-123"), null);
});

test("sesiunea ține până la logout sau expirare, iar tokenul nu se salvează în clar", async () => {
  const user = (await authenticate("ana@exemplu.ro", "parola-buna-123"))!;
  const { token } = createSession(user.id);
  assert.equal(userForSession(token)?.id, user.id);
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM sessions WHERE token_hash = ?").get(token)!.n, 0);
  deleteSession(token);
  assert.equal(userForSession(token), null);

  const old = createSession(user.id);
  getDb().prepare("UPDATE sessions SET expires_at = ?").run(new Date(Date.now() - 1000).toISOString());
  assert.equal(userForSession(old.token), null);
  assert.equal(userForSession("token-inventat"), null);
});
