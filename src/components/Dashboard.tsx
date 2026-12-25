"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Mailbox = { id: string; email: string; connected_at: string; last_sync: string | null };
type Application = { id: string; company: string; role: string; status: string; applied_at: string | null; platform?: string; job_url?: string; mailbox_email: string | null; email_id?: string; thread_id?: string; email_subject: string | null; email_date: string | null; };
const statuses = ["All applications", "Applied", "Interview", "Offer", "Rejected", "Review"];
const colors: Record<string, string> = { Applied: "blue", Interview: "violet", Offer: "green", Rejected: "red", Review: "amber" };
const initials = (mail: string) => mail.split("@")[0].split(/[._-]/).slice(0,2).map((v) => v[0]?.toUpperCase()).join("") || "G";

export default function Dashboard() {
  const [apps, setApps] = useState<Application[]>([]);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [filter, setFilter] = useState("All applications");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ company: "", role: "", platform: "LinkedIn", applied_at: new Date().toISOString().slice(0, 10), job_url: "", status: "Applied", notes: "" });

  const refresh = useCallback(async () => {
    const [a, m] = await Promise.all([fetch("/api/applications"), fetch("/api/mailboxes")]);
    if (a.status === 401 || m.status === 401) { setAuthenticated(false); setLoading(false); return; }
    setAuthenticated(true);
    setApps(await a.json()); setMailboxes(await m.json()); setLoading(false);
  }, []);
  const autoSync = useCallback(async () => {
    if (!mailboxes.length) return;
    const key = "applied-last-auto-sync";
    const last = Number(localStorage.getItem(key) || 0);
    if (Date.now() - last < 15 * 60 * 1000) return;
    localStorage.setItem(key, String(Date.now()));
    try {
      const response = await fetch("/api/sync", { method: "POST" });
      if (!response.ok) throw new Error("Could not sync Gmail inboxes.");
      const result = await response.json();
      if (result.imported) setMessage(`Auto-sync added ${result.imported} application email${result.imported === 1 ? "" : "s"}.`);
      await refresh();
    } catch (error) {
      localStorage.setItem(key, "0");
      setMessage(error instanceof Error ? error.message : "Could not sync Gmail inboxes.");
    }
  }, [mailboxes.length, refresh]);
  useEffect(() => {
    void fetch("/api/auth/session").then((response) => response.json()).then((result) => { setAuthenticated(Boolean(result.authenticated)); if (result.authenticated) void refresh(); else setLoading(false); });
    const params = new URLSearchParams(location.search);
    if (params.has("setup")) setMessage(params.get("setup") || "Gmail setup needs attention.");
    else if (params.has("connected")) setMessage("Gmail account connected. Use Sync inboxes to find application emails.");
  }, [refresh]);
  async function login(event: React.FormEvent) { event.preventDefault(); setLoginError(""); const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) }); if (!response.ok) { setLoginError("Incorrect password."); return; } setPassword(""); setAuthenticated(true); await refresh(); }
  useEffect(() => {
    if (!mailboxes.length) return;
    void autoSync();
    const timer = window.setInterval(() => void autoSync(), 60_000);
    return () => window.clearInterval(timer);
  }, [mailboxes.length, autoSync]);

  async function sync() {
    if (!mailboxes.length) { setMessage("Connect a Gmail account first."); return; }
    setSyncing(true); setMessage("Checking connected inboxes for job updates…");
    try {
      const response = await fetch("/api/sync", { method: "POST" });
      const result = await response.json();
      localStorage.setItem("applied-last-auto-sync", String(Date.now()));
      if (!response.ok) throw new Error(result.error || "Inbox sync failed.");
      setMessage(`Sync complete. Added ${result.imported} application email${result.imported === 1 ? "" : "s"}.`);
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Inbox sync failed."); }
    finally { setSyncing(false); }
  }
  async function addApplication(event: React.FormEvent) {
    event.preventDefault(); setSaving(true);
    try {
      const response = await fetch("/api/applications", { method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(editingId ? { id: editingId, ...form } : form) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (editingId ? "Could not update application." : "Could not add application."));
      setShowAdd(false); setEditingId(null); setForm({ company: "", role: "", platform: "LinkedIn", applied_at: new Date().toISOString().slice(0, 10), job_url: "", status: "Applied", notes: "" }); setMessage(editingId ? "Application updated." : "Application added."); await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not add application."); }
    finally { setSaving(false); }
  }
  function editApplication(app: Application) {
    setEditingId(app.id); setForm({ company: app.company, role: app.role, platform: app.platform || "Other", applied_at: app.applied_at || new Date().toISOString().slice(0, 10), job_url: app.job_url || "", status: app.status, notes: "" }); setShowAdd(true);
  }
  async function removeMailbox(mailbox: Mailbox) {
    if (!confirm(`Disconnect ${mailbox.email}? Applications imported from this mailbox will also be removed.`)) return;
    await fetch(`/api/mailboxes/${mailbox.id}`, { method: "DELETE" }); await refresh();
  }

  const filtered = useMemo(() => apps.filter((app) =>
    (filter === "All applications" || app.status === filter) &&
    `${app.company} ${app.role} ${app.mailbox_email || ""}`.toLowerCase().includes(search.toLowerCase())
  ), [apps, filter, search]);
  const active = apps.filter((a) => ["Applied", "Interview", "Review"].includes(a.status)).length;
  const interviews = apps.filter((a) => a.status === "Interview").length;
  const offers = apps.filter((a) => a.status === "Offer").length;
  const connected = mailboxes.length;

  if (authenticated === false) return <main className="login-shell"><form className="login-card" onSubmit={(event) => void login(event)}><div className="brand"><span className="brand-icon">a.</span><span>applied<span className="brand-dot">.</span></span></div><h1>Welcome back</h1><p>Enter your dashboard password to continue.</p><input type="password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Dashboard password" /><button className="primary-button" type="submit">Sign in</button>{loginError && <span className="login-error">{loginError}</span>}</form></main>;
  return <main className="shell">
    <aside className="sidebar">
      <a className="brand" href="#"><span className="brand-icon">a.</span><span>applied<span className="brand-dot">.</span></span></a>
      <div className="side-label">WORKSPACE</div>
      <button className="nav-item selected"><span className="nav-glyph">▦</span> Overview</button>
      <div className="side-label nav-label">APPLICATIONS</div>
      <nav className="status-nav">{statuses.map((status) => <button key={status} className={`nav-item ${filter === status && status !== "All applications" ? "selected-sub" : ""}`} onClick={() => setFilter(status)}><span className="nav-glyph">{status === "All applications" ? "◫" : "·"}</span>{status}<span className="nav-count">{status === "All applications" ? apps.length : apps.filter((a) => a.status === status).length}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="side-label">YOUR MAILBOXES <span>{connected}</span></div>
        {mailboxes.length ? mailboxes.map((mail) => <div className="mailbox-row" key={mail.id}><span className="avatar">{initials(mail.email)}</span><span className="mailbox-email" title={mail.email}>{mail.email}</span><button title="Disconnect mailbox" className="remove-mail" onClick={() => void removeMailbox(mail)}>×</button></div>) : <div className="empty-mail">No inboxes connected yet</div>}
        <a className="add-mail" href="/api/gmail/connect"><span>＋</span> Add Gmail account</a>
      </div>
      <div className="sidebar-footer"><span className="local-dot"/> Stored on this device</div>
    </aside>

    <section className="main-area">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> Overview</div><div className="top-actions"><button className="icon-button" title="Notifications">♧</button><div className="user-avatar">S</div></div></header>
      <div className="content">
        <div className="welcome-row"><div><div className="eyebrow">YOUR JOB SEARCH, IN ONE PLACE</div><h1>Good to see you<span className="period">.</span></h1><p className="subhead">Here’s what’s happening with your applications.</p></div><div className="welcome-actions"><button onClick={() => setShowAdd(true)} className="secondary-button">＋ Add application</button><button onClick={() => void sync()} className="primary-button" disabled={syncing || !connected}><span className={syncing ? "spin" : "sync-icon"}>{syncing ? "◌" : "↻"}</span>{syncing ? "Syncing inboxes" : "Sync inboxes"}</button></div></div>
        {message && <div className={`notice ${message.toLowerCase().includes("needs") || message.toLowerCase().includes("failed") ? "notice-error" : ""}`}><span>{message}</span><button onClick={() => setMessage("")}>×</button></div>}
        {!connected && <div className="connect-banner"><div className="connect-icon">✉</div><div><strong>Connect your Gmail to get started</strong><p>Applications and interview updates from all your inboxes come together here.</p></div><a href="/api/gmail/connect" className="banner-button">Connect Gmail <span>→</span></a></div>}
        {showAdd && <div className="add-panel"><div className="add-panel-head"><div><h2>{editingId ? "Edit application" : "Add an application"}</h2><p>{editingId ? "Update the details or status for this application." : "Use this for LinkedIn, Internshala, Unstop, or applications without email."}</p></div><button onClick={() => { setShowAdd(false); setEditingId(null); }} className="close-add">×</button></div><form onSubmit={(event) => void addApplication(event)} className="add-form"><label>Company<input required value={form.company} onChange={(e) => setForm({...form, company:e.target.value})} placeholder="e.g. Acme" /></label><label>Role<input required value={form.role} onChange={(e) => setForm({...form, role:e.target.value})} placeholder="e.g. Security Analyst Intern" /></label><label>Platform<select value={form.platform} onChange={(e) => setForm({...form, platform:e.target.value})}><option>LinkedIn</option><option>Indeed</option><option>Internshala</option><option>Unstop</option><option>Company website</option><option>Direct email</option><option>Other</option></select></label><label>Status<select value={form.status} onChange={(e) => setForm({...form, status:e.target.value})}><option>Applied</option><option>Interview</option><option>Offer</option><option>Rejected</option><option>Review</option></select></label><label>Applied date<input type="date" required value={form.applied_at} onChange={(e) => setForm({...form, applied_at:e.target.value})} /></label><label className="wide-field">Job link<input type="url" value={form.job_url} onChange={(e) => setForm({...form, job_url:e.target.value})} placeholder="https://..." /></label><label className="wide-field">Notes<textarea value={form.notes} onChange={(e) => setForm({...form, notes:e.target.value})} placeholder="Optional notes" /></label><div className="add-form-actions"><button type="button" className="cancel-add" onClick={() => { setShowAdd(false); setEditingId(null); }}>Cancel</button><button disabled={saving} type="submit" className="primary-button">{saving ? "Saving..." : editingId ? "Save changes" : "Save application"}</button></div></form></div>}
        <div className="section-heading"><div><h2>Overview</h2><span className="muted">Your search at a glance</span></div><span className="updated">Updated just now <span>↻</span></span></div>
        <div className="stats-grid">
          <div className="stat-card"><div className="stat-top"><span>Total applications</span><span className="stat-icon ink">▤</span></div><div className="stat-value">{loading ? "—" : apps.length}</div><div className="stat-bottom"><span className="stat-note">Across all connected inboxes</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>In progress</span><span className="stat-icon blue-bg">◷</span></div><div className="stat-value">{loading ? "—" : active}</div><div className="stat-bottom"><span className="mini-dot blue-dot"/> Active applications</div></div>
          <div className="stat-card"><div className="stat-top"><span>Interviews</span><span className="stat-icon violet-bg">↗</span></div><div className="stat-value">{loading ? "—" : interviews}</div><div className="stat-bottom"><span className="mini-dot violet-dot"/> Keep the momentum</div></div>
          <div className="stat-card"><div className="stat-top"><span>Offers</span><span className="stat-icon green-bg">✦</span></div><div className="stat-value">{loading ? "—" : offers}</div><div className="stat-bottom"><span className="mini-dot green-dot"/> Good things ahead</div></div>
        </div>
        <section className="applications-panel"><div className="panel-head"><div><h2>Applications <span className="total-pill">{filtered.length}</span></h2><p>Every opportunity, all in one place.</p></div><label className="search"><span>⌕</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search applications..."/><kbd>⌘ K</kbd></label></div>
          <div className="filter-row">{statuses.map((status) => <button key={status} className={`filter-chip ${filter === status ? "active-chip" : ""}`} onClick={() => setFilter(status)}>{status}</button>)}</div>
          <div className="table-wrap"><table><thead><tr><th>COMPANY & ROLE</th><th>STATUS</th><th>APPLIED</th><th>MAILBOX</th><th>EMAIL</th><th></th></tr></thead><tbody>
            {filtered.map((app) => { const messageId = app.thread_id || app.email_id; const mailUrl = app.job_url || (app.mailbox_email && messageId ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(app.mailbox_email)}#all/${encodeURIComponent(messageId)}` : "#"); return <tr key={app.id}><td><a className="application-link" href={mailUrl} target={mailUrl === "#" ? undefined : "_blank"} rel="noreferrer" title={mailUrl === "#" ? "Manually added application" : "Open this application email or job link"}><div className="company-cell"><div className="company-mark">{app.company.slice(0,1).toUpperCase()}</div><div><strong>{app.company}</strong><span>{app.role}</span></div></div><span className="open-mail-icon" aria-hidden="true">↗</span></a></td><td><span className={`status-pill ${colors[app.status] || "amber"}`}><span/> {app.status}</span></td><td className="date-cell">{app.applied_at ? new Date(`${app.applied_at}T12:00:00`).toLocaleDateString("en-US", { month:"short", day:"numeric", year:"numeric" }) : "—"}</td><td><span className="source-mail"><span className="small-avatar">{app.mailbox_email ? initials(app.mailbox_email) : "G"}</span>{app.mailbox_email || app.platform || "Manual"}</span></td><td>{app.email_subject ? <span className="subject-text" title={app.email_subject}>{app.email_subject}</span> : "—"}</td><td><button className="row-menu edit-row" onClick={() => editApplication(app)} title="Edit application">✎</button></td></tr>;})}
            {!loading && !filtered.length && <tr><td colSpan={6}><div className="empty-state"><div className="empty-illustration">▧</div><strong>{apps.length ? "No applications match this view" : "Your next opportunity starts here"}</strong><p>{apps.length ? "Try another status or search term." : connected ? "Sync your inboxes to find application confirmations and interview updates." : "Connect a Gmail account, then sync to bring your applications together."}</p>{connected && !apps.length && <button className="empty-sync" onClick={() => void sync()}>Sync inboxes <span>→</span></button>}</div></td></tr>}
          </tbody></table></div>
          <div className="panel-foot"><span>Showing <strong>{filtered.length ? 1 : 0}–{filtered.length}</strong> of <strong>{filtered.length}</strong> applications</span><div><button disabled>←</button><button disabled>→</button></div></div>
        </section>
        <footer className="page-footer"><span>Made for the next chapter.</span><span>Application details stay on this device.</span></footer>
      </div>
    </section>
  </main>;
}
