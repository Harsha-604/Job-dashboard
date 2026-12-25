import "server-only";
import fs from "node:fs/promises";
import path from "node:path";

export type MailboxRecord = { id: string; email: string; refresh_token: string; connected_at: string; last_sync: string | null; sync_page_token?: string };
export type ApplicationRecord = { id: string; company: string; role: string; status: string; applied_at: string | null; platform?: string; job_url?: string; mailbox_id: string; email_id: string; email_ids?: string[]; thread_id?: string; thread_ids?: string[]; email_subject: string; email_from: string; email_date: string; notes: string; created_at: string };
export type Store = { mailboxes: MailboxRecord[]; applications: ApplicationRecord[] };
const file = path.join(process.cwd(), "data", "jobs.json");

async function ensure() {
  await fs.mkdir(path.dirname(file), { recursive: true });
  try { await fs.access(file); }
  catch { await fs.writeFile(file, JSON.stringify({ mailboxes: [], applications: [] }, null, 2), "utf8"); }
}
export async function readStore(): Promise<Store> {
  await ensure();
  return JSON.parse(await fs.readFile(file, "utf8")) as Store;
}
export async function writeStore(store: Store) {
  await ensure();
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(temp, file);
}
