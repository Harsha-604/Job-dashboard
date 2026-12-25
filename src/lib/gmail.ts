import "server-only";
import { google } from "googleapis";

export function oauthClient() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    throw new Error("Gmail connection needs Google OAuth credentials. Add them to .env.local.");
  }
  return new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
}

export function detectApplicationEvent(subject: string, body: string, from: string, sentByUser = false): "submission" | "reply" | null {
  const subjectText = subject.toLowerCase();
  const text = `${subject} ${body.slice(0, 2400)}`.toLowerCase();
  if (/job alert|job digest|jobs matching|recommended jobs|new jobs|latest jobs|job recommendations|fraudsters|browse jobs|daily vacancies|application is incomplete|application incomplete|request for extension/.test(subjectText)) return null;

  // A user's own sent message counts only when it explicitly says an application was submitted or attached.
  if (sentByUser && /(?:i am writing to apply|i(?:'|’)m applying for|i am applying for|please find my (?:internship )?application details|application confirmation|successfully submitted my (?:internship )?(?:application|enrollment form)|application for .{2,100}(?:position|internship|role))/.test(text)) return "submission";

  // These are direct, high-confidence confirmation formats from common job platforms and employers.
  if (/your application was sent to|indeed application:/.test(subjectText) || /your application has been submitted|your application was submitted|application submitted successfully/.test(text)) return "submission";
  if (/thank you for applying|thanks for applying|application (?:was |has been )?(?:received|submitted)|we (?:have )?received your application|thank you for submitting your application|successfully applied|your application (?:has been )?received|application confirmation/.test(text)) return "submission";

  // A reply can create an application record only when it explicitly refers to the user's earlier application.
  if (/with reference to your application|your recent application|important notification regarding your application|not been selected for|regret to inform you.*application|interview invite from|screening round invitation|next steps for your application|new message from .{2,80}application/.test(text)) return "reply";
  return null;
}

export function applicationConfidence(subject: string, body: string, company: string, role: string, sentByUser: boolean): "high" | "medium" | "low" {
  const text = `${subject} ${body.slice(0, 2400)}`.toLowerCase();
  if (/job alert|job digest|jobs matching|recommended jobs|job recommendations|daily vacancies|fraudsters|browse jobs/.test(text)) return "low";
  const genericCompany = /^(unknown company|linkedin|indeed apply|internshala|workable|employer not shown)/i.test(company.trim());
  const genericRole = /^(role to review|role not stated|application confirmation|thanks for applying|your application|next steps)/i.test(role.trim()) || role.trim().length < 4;
  if (sentByUser && !genericCompany && !genericRole) return "high";
  if (sentByUser && !genericRole) return "medium";
  if (!genericCompany && !genericRole && /application|applied|submitted|received|sent to|thank you for applying|thanks for applying/.test(text)) return "high";
  if ((!genericCompany || !genericRole) && /application|applied|submitted|received|sent to/.test(text)) return "medium";
  return "low";
}

export function classify(subject: string, body: string) {
  const subjectText = subject.toLowerCase();
  const text = `${subject} ${body.slice(0, 1800)}`.toLowerCase();
  if (/offer letter|job offer|offer of employment|pleased to offer you|we would like to offer you/.test(subjectText) || /we are pleased to offer you|we are delighted to offer you|formal offer of employment/.test(text)) return "Offer";
  if (/application rejected|regret to inform you.*application|not moving forward with your application|unsuccessful application|not selected|not been selected/.test(text)) return "Rejected";
  if (/interview|phone screen|assessment invitation|screening round|screening invitation/.test(subjectText) || /invite you to interview|schedule an interview|phone screen invitation|invite you to attend the screening round|invited to attend the screening|invited to an assessment/.test(text)) return "Interview";
  if (/under review|reviewing your application|application is being reviewed|thank you for applying|application received|application has been submitted/.test(text)) return "Applied";
  return "Review";
}

export function extractCompany(from: string, subject: string, body = "", recipients = "") {
  const explicit = [
    /application submitted[\s\S]{0,700}?\b([A-Z][A-Za-z0-9&.'-]{1,50}(?:\s+[A-Z][A-Za-z0-9&.'-]{1,50}){0,3})\s+-\s+[A-Z][A-Za-z .'-]{2,35},\s*[A-Z]{2,}/i,
    /application (?:was )?sent to\s+([^\n|]+)/i,
    /your application (?:was|has been) sent to\s+([^\n|.]+)/i,
    /application submitted to\s+([^\n|.]+)/i,
    /employer\s*:\s*([^\n|.]+)/i,
    /company\s*:\s*([^\n|.]+)/i,
    /\brole at\s+([^\n.]+)/i,
    /\bposition at\s+([^\n.]+)/i,
    /\bposition with\s+([^\n.]+)/i,
    /thanks for applying (?:at|to)\s+([^|\n]+)/i,
    /interview invite from\s+(.+?)\s+for\s+/i,
    /new message from\s+([^\n]+)/i,
    /screening round invitation:\s*([^()\n]+?)(?:\s+internship program)?(?:\s*\(|$)/i,
    /not selected for .+? at\s+([^\n.]+)/i,
    /application for .+? at\s+([^\n.]+)/i,
    /(?:writing to apply|application) .{0,100}? at\s+([^\n.]+)/i,
    /joining\s+([A-Z][A-Za-z0-9&.' -]{1,60}?)\s+as\s+/i,
    /dear\s+([A-Z][A-Z0-9&.-]{1,30})\s+security team/i,
    /application (?:for|with)\s+([^\n|]+)/i,
  ];
  for (const pattern of explicit) {
    const match = `${subject}\n${body.slice(0, 1000)}`.match(pattern);
    if (match?.[1]) return match[1].replace(/\s+/g, " ").trim().replace(/[.!]+$/, "").slice(0, 70);
  }
  const greeting = body.match(/dear\s+([A-Z][A-Z0-9&.-]{1,30})\s+(?:security|hiring) team/i);
  if (greeting && greeting[1].toLowerCase() !== "hiring") return greeting[1];
  const joined = body.match(/joining\s+([A-Z][A-Za-z0-9&.' -]{1,60}?)\s+as\s+/i);
  if (joined?.[1]) return joined[1].trim();
  const recipientDomains = [...recipients.matchAll(/@([A-Za-z0-9.-]+)\b/g)].map((match) => match[1].replace(/\.(?:com|in|org|net|co\.in)$/i, "")).filter(Boolean);
  if (recipientDomains.length) return recipientDomains.map((domain) => domain.replace(/[.-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())).join(" / ");
  const senderName = from.replace(/<[^>]+>/g, "").replaceAll('"', "").trim();
  const clean = senderName && !senderName.includes("@");
  if (clean && senderName.length < 60) return senderName.replace(/\b(Recruiting|Talent|Careers|Hiring)\b/i, "").trim();
  const subjectMatch = subject.match(/(?:at|with)\s+([\w&.' -]{2,50})/i);
  return subjectMatch?.[1]?.trim() || ( /indeedapply@/i.test(from) ? "Employer not shown (Indeed)" : "Unknown company");
}

export function extractRole(subject: string, body = "") {
  const text = `${subject}\n${body.slice(0, 2000)}`;
  const lines = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const linkedinSentIndex = lines.findIndex((line) => /your application was sent to/i.test(line));
  if (linkedinSentIndex >= 0 && lines[linkedinSentIndex + 1]) return lines[linkedinSentIndex + 1].slice(0, 100);
  const patterns = [
    /application for (?:the )?(.+?)\s+(?:job|position|role)(?:\s+at|\s+with|[.\n])/i,
    /your application for (?:the )?(.+?)\s+(?:job|position|role)/i,
    /application for (?:the )?(.+?)\s+(?:job|position|role)\s+(?:at|with)\s+/i,
    /application for (?:the )?(.+?)\s+(?:job|position|role)(?:\.|\n|$)/i,
    /application position:\s*(.+)/i,
    /internship position:\s*(.+)/i,
    /applied position:\s*(.+)/i,
    /recent application for\s+(.+?)(?:\s+at\s+|[.\n])/i,
    /interview invite from .+? for\s+(.+)/i,
    /interview invitation:\s*(.+?)\s+at\s+/i,
    /application (?:for|to)\s+(.+?)\s+at\s+/i,
    /application\s*:\s*(.+)/i,
    /application for (.+?)\s*[|–-]/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const role = match[1].replace(/[\r\n]+/g, " ").trim().replace(/\s+(?:at|with)\s+[^,.;]+$/i, "");
      if (role && !/^\{title\}$/i.test(role)) return role.slice(0, 100);
    }
  }
  if (/screening round invitation/i.test(subject)) return "Internship Program";
  if (/indeed application:/i.test(subject)) return subject.replace(/^.*indeed application:\s*/i, "").slice(0, 100);
  if (/application confirmation/i.test(subject)) return "Role not stated";
  if (/next steps for your application/i.test(subject) && /internship/i.test(body)) return "Internship Program";
  return subject.replace(/^(?:thanks for applying (?:to|at)|application confirmation|new message from)\s*/i, "").slice(0, 100) || "Role to review";
}
