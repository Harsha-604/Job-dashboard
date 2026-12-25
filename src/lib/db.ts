import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type MailboxRecord = { id: string; email: string; refresh_token: string; connected_at: string; last_sync: string | null; sync_page_token?: string };
export type ApplicationRecord = { id: string; company: string; role: string; status: string; applied_at: string | null; platform?: string; job_url?: string; mailbox_id: string; email_id: string; email_ids?: string[]; thread_id?: string; thread_ids?: string[]; email_subject: string; email_from: string; email_date: string; notes: string; created_at: string };
export type Store = { mailboxes: MailboxRecord[]; applications: ApplicationRecord[] };

const dataDir = path.join(process.cwd(), "data");
const file = path.join(dataDir, "jobs.json");
const format = "JDB1";
function dataKey() { const raw = process.env.DATA_ENCRYPTION_KEY; if (!raw) throw new Error("DATA_ENCRYPTION_KEY is not configured."); const key = Buffer.from(raw, "base64"); if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be base64 for exactly 32 random bytes."); return key; }
function encryptStore(store: Store) { const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", dataKey(), iv); const ciphertext = Buffer.concat([cipher.update(JSON.stringify(store), "utf8"), cipher.final()]); return `${format}:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${ciphertext.toString("base64url")}`; }
function decryptStore(serialized: string): Store { const [version, iv, tag, ciphertext] = serialized.trim().split(":"); if (version !== format || !iv || !tag || !ciphertext) throw new Error("Encrypted dashboard data is malformed."); try { const decipher = createDecipheriv("aes-256-gcm", dataKey(), Buffer.from(iv, "base64url")); decipher.setAuthTag(Buffer.from(tag, "base64url")); const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8"); const parsed = JSON.parse(plaintext) as Store; if (!parsed || !Array.isArray(parsed.mailboxes) || !Array.isArray(parsed.applications)) throw new Error(); return parsed; } catch { throw new Error("Dashboard data could not be authenticated or decrypted. The encrypted file was left untouched."); } }
async function securePermissions(target: string, directory = false) { try { await fs.chmod(target, directory ? 0o700 : 0o600); } catch { /* Windows may not support POSIX modes. */ } }
async function ensureDirectory() { await fs.mkdir(dataDir, { recursive: true }); await securePermissions(dataDir, true); }
async function exists(target: string) { try { await fs.access(target); return true; } catch { return false; } }

export async function readStore(): Promise<Store> {
  await ensureDirectory();
  if (!(await exists(file))) { const empty = { mailboxes: [], applications: [] } satisfies Store; await writeStore(empty); return empty; }
  const serialized = await fs.readFile(file, "utf8");
  if (serialized.trim().startsWith("{")) {
    let legacy: Store;
    try { legacy = JSON.parse(serialized) as Store; if (!legacy || !Array.isArray(legacy.mailboxes) || !Array.isArray(legacy.applications)) throw new Error(); } catch { throw new Error("Legacy dashboard data is malformed and was left untouched."); }
    await writeStore(legacy);
    return legacy;
  }
  return decryptStore(serialized);
}

export async function writeStore(store: Store) {
  await ensureDirectory();
  const encrypted = encryptStore(store);
  const temp = `${file}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  await fs.writeFile(temp, encrypted, { encoding: "utf8", mode: 0o600 });
  await securePermissions(temp);
  decryptStore(await fs.readFile(temp, "utf8"));
  const legacyBackup = `${file}.legacy.tmp`;
  try { if (await exists(file)) await fs.rename(file, legacyBackup); await fs.rename(temp, file); await securePermissions(file); if (await exists(legacyBackup)) await fs.unlink(legacyBackup); } catch (error) { if (!(await exists(file)) && await exists(legacyBackup)) await fs.rename(legacyBackup, file); if (await exists(temp)) await fs.unlink(temp); throw error; }
}
