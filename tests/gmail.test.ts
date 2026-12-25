import test from "node:test";
import assert from "node:assert/strict";
import { extractCompany, extractMimeText, extractRole, detectApplicationEvent, planReconciliation } from "../src/lib/gmail";
const enc = (s:string) => Buffer.from(s).toString("base64url");

test("Indeed CloudSEK confirmation", () => {
  const body = "Application submitted\nSecurity Researcher - Intern\nCloudSEK - Bangalore, KA";
  assert.equal(extractCompany("Indeed Apply <indeedapply@indeed.com>","Indeed Application: Security Researcher - Intern",body),"CloudSEK");
  assert.equal(extractRole("Indeed Application: Security Researcher - Intern",body),"Security Researcher - Intern");
});
test("LinkedIn company and role", () => { const b="Harsha, your application was sent to ProArch\nTrainee Security Analyst"; assert.equal(extractCompany("LinkedIn <jobs@linkedin.com>","Application update",b),"ProArch"); assert.equal(extractRole("Application update",b),"Trainee Security Analyst"); });
test("Workable confirmation content", () => { assert.equal(extractCompany("Workable <noreply@workable.com>","Thanks for applying to ProArch","Position: Trainee Security Analyst"),"ProArch"); });
test("Internshala recruiter updates are replies", () => assert.equal(detectApplicationEvent("Interview invitation","We invite you to interview for your application","Internshala",false),"reply"));
test("direct employer email does not use sender identity", () => assert.equal(extractCompany("Cloud Team <jobs@cloudsek.com>","Application received","We received your application for Security Analyst"),"Unknown company"));
test("HTML-only MIME content", () => { const text=extractMimeText({mimeType:"text/html",body:{data:enc("<h2>Application submitted</h2><a href='https://www.indeed.com/cmp/Cloudsek'>CloudSEK</a>")}}); assert.match(text,/Application submitted/); assert.match(text,/CloudSEK/); });
test("nested MIME multipart finds HTML", () => { const payload={mimeType:"multipart/mixed",parts:[{mimeType:"multipart/alternative",parts:[{mimeType:"text/html",body:{data:enc("<p>Application submitted</p>")}}]}]}; assert.match(extractMimeText(payload),/Application submitted/); });
test("incoming confirmation cannot create application in preview", () => { const report=planReconciliation([], [{id:"m1",from:"Indeed",subject:"Indeed Application: Analyst",body:"Application submitted\nAnalyst\nCloudSEK - Bangalore, KA",date:"2026-01-01",sentByUser:false}]); assert.equal(report.additions.length,0); assert.equal(report.skipped.length,1); });
test("duplicate message IDs are skipped", () => { const m={id:"m1",from:"",subject:"Follow up",body:"",date:"2026-01-01",sentByUser:false}; const r=planReconciliation([], [m,m]); assert.equal(r.skipped.length,2); assert.match(r.skipped[1].reason,/duplicate/); });
test("job alerts and recruiter followups are not submissions", () => { for (const subject of ["Daily job alert: Security roles","Similar jobs you may like","Following up on my application"]) assert.notEqual(detectApplicationEvent(subject,"Application for analyst role",subject,true),"submission"); });
test("application follow-up is not a new submission", () => assert.equal(detectApplicationEvent("Checking in","Checking on my application for Analyst", "", true),null));
