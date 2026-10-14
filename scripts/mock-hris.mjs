#!/usr/bin/env node
// Mock HRIS for trying the HRIS-sync importer locally — no accounts, no dependencies.
// Serves the same employee list in three real-world shapes:
//   Workday RaaS        GET /workday/report?format=json      Basic  ISU_TNA@mock : mock-pass
//   SAP SuccessFactors  GET /sf/odata/v2/User (paged, 50/pg)  Basic  sfapi@MOCKCO : mock-pass
//   Generic REST/JSON   GET /api/employees?page=1 (paged)     Bearer mock-token
//
// Usage:
//   node scripts/mock-hris.mjs                          # 120 generated employees
//   node scripts/mock-hris.mjs --csv employees.csv      # serve your own employee-master CSV
//   node scripts/mock-hris.mjs --port 4555 --count 300 --levels L1,L2,L3
//
// While it runs, edit the CSV (or restart with a different --count) and click "Sync now" again
// to see new / changed / leaver deltas. Works against `npm run dev` (dev mode allows http + localhost).
import http from "node:http";
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "true"]] : acc), []));
const PORT = Number(args.port || 4555);
const COUNT = Number(args.count || 120);
const LEVELS = (args.levels || "L1,L2,L3").split(",");

// ----------------------------------------------------------------------------- data
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some((x) => x.trim())) rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

function fromCsv(file) {
  const [header, ...rows] = parseCsv(fs.readFileSync(file, "utf8"));
  const h = header.map((x) => x.trim().toLowerCase());
  const col = (...names) => h.findIndex((x) => names.includes(x));
  const ix = {
    code: col("employee id", "emp no", "id"), name: col("full name", "name", "employee name"), email: col("work email", "email"),
    dept: col("department", "dept"), bu: col("business unit", "bu"), role: col("job role", "job title", "role", "designation"),
    level: col("job level", "level", "grade", "band"), mgr: col("reporting manager", "manager", "manager id"), loc: col("location", "site"),
  };
  if (ix.code < 0) throw new Error(`${file}: needs an "Employee ID" column`);
  const seen = new Set();
  return rows.map((r) => Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i >= 0 ? (r[i] || "").trim() : ""])))
    .filter((e) => e.code && !seen.has(e.code) && seen.add(e.code));
}

function generate(n) {
  const first = ["Aarav", "Priya", "Rohan", "Ananya", "Vikram", "Meera", "Arjun", "Kavya", "Sanjay", "Isha", "Daniel", "Sofia", "Liam", "Amara", "Kenji", "Fatima", "Lucas", "Zara", "Omar", "Elena"];
  const last = ["Sharma", "Iyer", "Patel", "Menon", "Rao", "Khan", "Fernandes", "Okafor", "Silva", "Tanaka", "Weber", "Costa", "Nair", "Reddy", "Mehta", "Ali"];
  const depts = [["Manufacturing & Operations", "Process Operator"], ["Quality Assurance", "QA Analyst"], ["Finance & Accounts", "Accountant"], ["Human Resources", "HR Generalist"], ["Information Technology", "Software Engineer"], ["Sales & Commercial", "Sales Executive"]];
  const sites = ["Bengaluru HQ", "Pune Plant", "Chennai Office", "Remote"];
  const out = [{ code: "MK-0001", name: "Ravi Kapoor", email: "ravi.kapoor@mockco.com", dept: "Executive Office", bu: "Corporate", role: "Chief Executive Officer", level: LEVELS.at(-1), mgr: "", loc: sites[0] }];
  const heads = {};
  for (let i = 2; i <= n; i++) {
    const [dept, role] = depts[(i - 2) % depts.length];
    const name = `${first[(i * 7) % first.length]} ${last[(i * 11) % last.length]}`;
    const code = `MK-${String(i).padStart(4, "0")}`;
    const isHead = !heads[dept];
    if (isHead) heads[dept] = code;
    out.push({
      code, name, email: `${name.toLowerCase().replace(/ /g, ".")}.${i}@mockco.com`, dept, bu: i % 3 ? "Operations" : "Corporate",
      role: isHead ? `Head of ${dept.split(" ")[0]}` : role, level: isHead ? LEVELS.at(-1) : LEVELS[i % Math.max(1, LEVELS.length - 1)],
      mgr: isHead ? "MK-0001" : heads[dept], loc: sites[i % sites.length],
    });
  }
  return out;
}

const load = () => (args.csv ? fromCsv(args.csv) : generate(COUNT));
const split = (name) => { const [f, ...l] = name.split(" "); return { first: f, last: l.join(" ") }; };

// ----------------------------------------------------------------------------- server
const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;
const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const auth = req.headers.authorization;
  const emps = load(); // re-read each request so CSV edits show up on the next sync
  console.log(`${new Date().toLocaleTimeString()} ${req.method} ${url.pathname}${url.search}`);

  if (url.pathname === "/workday/report") {
    if (auth !== basic("ISU_TNA@mock", "mock-pass")) return send(res, 401, { error: "Invalid username or password" });
    return send(res, 200, { Report_Entry: emps.map((e) => ({ Employee_ID: e.code, Worker: e.name, "Email_-_Work": e.email, Supervisory_Organization: e.dept, Cost_Center: e.bu, Job_Profile: e.role, Management_Level: e.level, Manager_ID: e.mgr, Location: e.loc })) });
  }
  if (url.pathname === "/sf/odata/v2/User") {
    if (auth !== basic("sfapi@MOCKCO", "mock-pass")) return send(res, 401, { error: { message: "Authentication failed" } });
    const skip = Number(url.searchParams.get("$skiptoken") || 0);
    const d = {
      results: emps.slice(skip, skip + 50).map((e) => ({ __metadata: { type: "SFOData.User" }, userId: e.code, ...(({ first, last }) => ({ firstName: first, lastName: last }))(split(e.name)), email: e.email, department: e.dept, division: e.bu, title: e.role, payGrade: e.level, location: e.loc, status: "t", manager: e.mgr ? { __metadata: {}, userId: e.mgr } : null })),
    };
    if (skip + 50 < emps.length) d.__next = `http://${req.headers.host}/sf/odata/v2/User?$skiptoken=${skip + 50}`;
    return send(res, 200, { d });
  }
  if (url.pathname === "/api/employees") {
    if (auth !== "Bearer mock-token") return send(res, 403, { error: "forbidden" });
    const page = Number(url.searchParams.get("page") || 1);
    const next = page * 100 < emps.length ? `/api/employees?page=${page + 1}` : null;
    return send(res, 200, { data: { employees: emps.slice((page - 1) * 100, page * 100).map((e) => ({ id: e.code, name: split(e.name), contact: { email: e.email }, org: { department: e.dept, unit: e.bu }, position: { title: e.role, grade: e.level }, manager: { id: e.mgr }, site: e.loc })) }, links: { next } });
  }
  send(res, 404, { error: "not found", try: ["/workday/report", "/sf/odata/v2/User", "/api/employees"] });
}).listen(PORT, "127.0.0.1", () => {
  const n = load().length;
  console.log(`Mock HRIS on http://127.0.0.1:${PORT} · ${n} employees${args.csv ? ` from ${args.csv}` : " (generated)"}

Connector settings (Data Import → Employee master → HRIS sync):
  Workday             report URL  http://127.0.0.1:${PORT}/workday/report
                      user ISU_TNA@mock   password mock-pass
  SAP SuccessFactors  API server  http://127.0.0.1:${PORT}/sf   company MOCKCO
                      user sfapi       password mock-pass
  Other (REST/JSON)   URL  http://127.0.0.1:${PORT}/api/employees?page=1   auth Bearer   token mock-token
                      records path data.employees   next-page path links.next
`);
});
