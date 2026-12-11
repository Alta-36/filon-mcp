import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { createHash } from "node:crypto";

export type SequenceStep = "E1" | "R1" | "R2";
export type OutreachApproach =
  | "dated_signal"
  | "peer_benchmark"
  | "operational_friction"
  | "direct_question";
export type LeadStatus = "imported" | "ready" | "sent" | "replied" | "suppressed";
export type ReplyCategory = "STOP" | "out_of_office" | "bounce" | "interested" | "question";

export interface Lead {
  id: string;
  email: string;
  domain: string;
  first_name?: string;
  last_name?: string;
  company?: string;
  role?: string;
  signal?: string;
  notes?: string;
  status: LeadStatus;
  imported_at: string;
}

export interface PreparedEmail {
  id: string;
  lead_id: string;
  email: string;
  step: SequenceStep;
  approach?: OutreachApproach;
  subject: string;
  body: string;
  score: number;
  status: "ready" | "sent" | "blocked";
  errors: string[];
  warnings: string[];
  prepared_at: string;
  sent_at?: string;
  message_id?: string;
}

export interface CallScript20s {
  opener: string;
  context: string;
  question: string;
  objection_pivot: string;
  estimated_seconds: number;
}

export interface LinkedInDmDraft {
  note: string;
  char_count: number;
}

export interface MultichannelTouch {
  lead_id: string;
  email: string;
  company?: string;
  approach: OutreachApproach;
  call_script_20s: CallScript20s;
  linkedin_dm: LinkedInDmDraft;
  prepared_at: string;
}

export interface RecordedReply {
  id: string;
  email: string;
  lead_id?: string;
  subject: string;
  snippet: string;
  category: ReplyCategory;
  reason: string;
  received_at: string;
  source: "manual" | "imap";
}

export interface SuppressionEntry {
  email?: string;
  domain?: string;
  reason: string;
  added_at: string;
}

export interface FilonState {
  version: 1;
  updated_at: string;
  leads: Lead[];
  emails: PreparedEmail[];
  touches: MultichannelTouch[];
  replies: RecordedReply[];
  suppressions: SuppressionEntry[];
  sends_by_day: Record<string, number>;
}

export interface LeadInput {
  email: string;
  first_name?: string;
  last_name?: string;
  company?: string;
  role?: string;
  domain?: string;
  signal?: string;
  notes?: string;
}

export interface ImportLeadsResult {
  state_path: string;
  added: number;
  skipped_duplicate_email: number;
  skipped_duplicate_domain: number;
  skipped_suppressed: number;
  skipped_invalid: number;
  total_leads: number;
  leads_added: Lead[];
}

export interface PipelineStatus {
  state_path: string;
  updated_at: string;
  leads: {
    total: number;
    imported: number;
    ready: number;
    sent: number;
    replied: number;
    suppressed: number;
  };
  emails: {
    total: number;
    ready: number;
    sent: number;
    blocked: number;
    by_step: Record<SequenceStep, number>;
  };
  multichannel_touches: {
    total: number;
    by_approach: Record<OutreachApproach, number>;
  };
  replies: {
    total: number;
    by_category: Record<ReplyCategory, number>;
  };
  suppressions: {
    total: number;
  };
  daily_quota: {
    date: string;
    sent_today: number;
    cap: number;
    remaining: number;
  };
}

const WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "outlook.fr",
  "hotmail.com",
  "hotmail.fr",
  "live.com",
  "live.fr",
  "yahoo.com",
  "yahoo.fr",
  "orange.fr",
  "wanadoo.fr",
  "free.fr",
  "sfr.fr",
  "laposte.net",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "gmx.fr",
  "gmx.com"
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function resolveStatePath(customPath?: string): string {
  const raw = customPath?.trim() || process.env.FILON_STATE_PATH?.trim() || ".filon/state.json";
  return resolve(raw);
}

export function getTodayIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getDailySendCap(): number {
  const raw = process.env.FILON_MAX_PER_DAY;
  if (!raw) {
    return 30;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0) {
    return 30;
  }
  return value;
}

export function createEmptyState(): FilonState {
  return {
    version: 1,
    updated_at: new Date().toISOString(),
    leads: [],
    emails: [],
    touches: [],
    replies: [],
    suppressions: [],
    sends_by_day: {}
  };
}

export function loadState(customPath?: string): FilonState {
  const target = resolveStatePath(customPath);
  if (!existsSync(target)) {
    return createEmptyState();
  }
  const content = readFileSync(target, "utf8");
  const raw = JSON.parse(content) as Partial<FilonState>;
  return {
    version: 1,
    updated_at: raw.updated_at ?? new Date().toISOString(),
    leads: Array.isArray(raw.leads) ? raw.leads : [],
    emails: Array.isArray(raw.emails) ? raw.emails : [],
    touches: Array.isArray(raw.touches) ? raw.touches : [],
    replies: Array.isArray(raw.replies) ? raw.replies : [],
    suppressions: Array.isArray(raw.suppressions) ? raw.suppressions : [],
    sends_by_day:
      raw.sends_by_day && typeof raw.sends_by_day === "object" ? raw.sends_by_day : {}
  };
}

export function saveState(state: FilonState, customPath?: string): string {
  const target = resolveStatePath(customPath);
  mkdirSync(dirname(target), { recursive: true });
  state.updated_at = new Date().toISOString();
  const tempPath = `${target}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(tempPath, target);
  return target;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function extractDomain(email: string, explicitDomain?: string): string {
  if (explicitDomain && explicitDomain.trim().length > 0) {
    return explicitDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
  }
  const normalized = normalizeEmail(email);
  const parts = normalized.split("@");
  return parts.length === 2 ? parts[1] : "";
}

export function isWebmailDomain(domain: string): boolean {
  return WEBMAIL_DOMAINS.has(domain.trim().toLowerCase());
}

export function generateId(prefix: string, key: string): string {
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 12);
  return `${prefix}_${hash}`;
}

export function isSuppressed(state: FilonState, email: string, domain?: string): boolean {
  const emailNorm = normalizeEmail(email);
  const domainNorm = (domain ?? extractDomain(emailNorm)).trim().toLowerCase();
  return state.suppressions.some((entry) => {
    if (entry.email && normalizeEmail(entry.email) === emailNorm) {
      return true;
    }
    if (
      entry.domain &&
      !isWebmailDomain(domainNorm) &&
      entry.domain.trim().toLowerCase() === domainNorm
    ) {
      return true;
    }
    return false;
  });
}

export function addSuppression(
  state: FilonState,
  email: string,
  reason: string,
  suppressDomain = false
): boolean {
  const emailNorm = normalizeEmail(email);
  const domainNorm = extractDomain(emailNorm);
  const alreadyExists = state.suppressions.some((entry) => {
    if (entry.email && normalizeEmail(entry.email) === emailNorm) {
      return true;
    }
    if (suppressDomain && entry.domain && entry.domain.toLowerCase() === domainNorm) {
      return true;
    }
    return false;
  });

  if (!alreadyExists) {
    state.suppressions.push({
      email: emailNorm,
      domain:
        suppressDomain && domainNorm && !isWebmailDomain(domainNorm) ? domainNorm : undefined,
      reason,
      added_at: new Date().toISOString()
    });
  }

  for (const lead of state.leads) {
    const sameEmail = normalizeEmail(lead.email) === emailNorm;
    const sameDomain =
      suppressDomain &&
      domainNorm.length > 0 &&
      !isWebmailDomain(domainNorm) &&
      lead.domain.toLowerCase() === domainNorm;
    if (sameEmail || sameDomain) {
      lead.status = "suppressed";
    }
  }

  for (const mail of state.emails) {
    if (mail.status === "ready" && isSuppressed(state, mail.email)) {
      mail.status = "blocked";
      if (!mail.errors.includes("Lead moved to local suppression list.")) {
        mail.errors.push("Lead moved to local suppression list.");
      }
    }
  }

  return !alreadyExists;
}

function normalizeColumnKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function detectCsvDelimiter(headerLine: string): string {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (const ch of headerLine) {
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ",") commas += 1;
      if (ch === ";") semicolons += 1;
    }
  }
  return semicolons > commas ? ";" : ",";
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const columns: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      columns.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  columns.push(current.trim());
  return columns;
}

export function parseCsv(content: string): Record<string, string>[] {
  const clean = content.replace(/^\uFEFF/, "");
  const lines = clean
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) {
    return [];
  }
  const delimiter = detectCsvDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeColumnKey);
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const values = splitCsvLine(lines[i], delimiter);
    const row: Record<string, string> = {};
    for (let j = 0; j < headers.length; j += 1) {
      const key = headers[j];
      if (key) {
        row[key] = values[j] ?? "";
      }
    }
    rows.push(row);
  }

  return rows;
}

function normalizeLeadInput(raw: Record<string, unknown>): LeadInput | null {
  const map = new Map<string, string>();
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text.length > 0) {
      map.set(normalizeColumnKey(key), text);
    }
  }

  const email =
    map.get("email") ?? map.get("mail") ?? map.get("e_mail") ?? map.get("email_address") ?? "";
  if (!email) {
    return null;
  }

  return {
    email,
    first_name: map.get("first_name") ?? map.get("firstname") ?? map.get("prenom"),
    last_name: map.get("last_name") ?? map.get("lastname") ?? map.get("nom"),
    company:
      map.get("company") ??
      map.get("organization") ??
      map.get("organisation") ??
      map.get("entreprise") ??
      map.get("societe"),
    role: map.get("role") ?? map.get("title") ?? map.get("job_title") ?? map.get("poste") ?? map.get("fonction"),
    domain: map.get("domain") ?? map.get("website") ?? map.get("domaine") ?? map.get("site"),
    signal: map.get("signal") ?? map.get("trigger") ?? map.get("dated_fact") ?? map.get("context"),
    notes: map.get("notes") ?? map.get("note") ?? map.get("contexte")
  };
}

export function loadLeadsFromFile(filePath: string): LeadInput[] {
  const absolutePath = resolve(filePath);
  if (!existsSync(absolutePath)) {
    throw new Error(`File not found: ${absolutePath}`);
  }
  const content = readFileSync(absolutePath, "utf8");
  const extension = extname(absolutePath).toLowerCase();

  let rawItems: Record<string, unknown>[];
  if (extension === ".json") {
    const parsed = JSON.parse(content) as unknown;
    if (Array.isArray(parsed)) {
      rawItems = parsed as Record<string, unknown>[];
    } else if (parsed && typeof parsed === "object") {
      const container = parsed as { leads?: unknown; prospects?: unknown };
      if (Array.isArray(container.leads)) {
        rawItems = container.leads as Record<string, unknown>[];
      } else if (Array.isArray(container.prospects)) {
        rawItems = container.prospects as Record<string, unknown>[];
      } else {
        throw new Error(
          "JSON file must contain an array of leads or an object with a 'leads' array."
        );
      }
    } else {
      throw new Error(
        "JSON file must contain an array of leads or an object with a 'leads' array."
      );
    }
  } else if (extension === ".csv") {
    rawItems = parseCsv(content);
  } else {
    throw new Error(
      `Unsupported file format (${extension || "no extension"}). Use a .json or .csv file.`
    );
  }

  const results: LeadInput[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const normalized = normalizeLeadInput(item);
    if (normalized) {
      results.push(normalized);
    }
  }
  return results;
}

export function importLeads(options: {
  file_path?: string;
  leads?: Array<Record<string, unknown>>;
  deduplicate_by_domain?: boolean;
  state_path?: string;
}): ImportLeadsResult {
  const deduplicateByDomain = options.deduplicate_by_domain ?? true;
  const state = loadState(options.state_path);

  const entries: LeadInput[] = [];
  if (options.file_path) {
    entries.push(...loadLeadsFromFile(options.file_path));
  }
  if (Array.isArray(options.leads)) {
    for (const raw of options.leads) {
      const normalized = normalizeLeadInput(raw);
      if (normalized) {
        entries.push(normalized);
      }
    }
  }

  if (entries.length === 0) {
    throw new Error("No valid leads found. Provide file_path (.json/.csv) or a leads array.");
  }

  const existingEmails = new Set(state.leads.map((lead) => normalizeEmail(lead.email)));
  const existingDomains = new Set(
    state.leads
      .map((lead) => lead.domain.toLowerCase())
      .filter((domain) => domain.length > 0 && !isWebmailDomain(domain))
  );

  let added = 0;
  let skippedDuplicateEmail = 0;
  let skippedDuplicateDomain = 0;
  let skippedSuppressed = 0;
  let skippedInvalid = 0;
  const leadsAdded: Lead[] = [];

  for (const entry of entries) {
    const emailNorm = normalizeEmail(entry.email);
    if (!EMAIL_REGEX.test(emailNorm)) {
      skippedInvalid += 1;
      continue;
    }

    const domain = extractDomain(emailNorm, entry.domain);
    if (isSuppressed(state, emailNorm, domain)) {
      skippedSuppressed += 1;
      continue;
    }

    if (existingEmails.has(emailNorm)) {
      skippedDuplicateEmail += 1;
      continue;
    }

    if (
      deduplicateByDomain &&
      domain &&
      !isWebmailDomain(domain) &&
      existingDomains.has(domain)
    ) {
      skippedDuplicateDomain += 1;
      continue;
    }

    const newLead: Lead = {
      id: generateId("lead", emailNorm),
      email: emailNorm,
      domain,
      first_name: entry.first_name,
      last_name: entry.last_name,
      company: entry.company,
      role: entry.role,
      signal: entry.signal,
      notes: entry.notes,
      status: "imported",
      imported_at: new Date().toISOString()
    };

    state.leads.push(newLead);
    existingEmails.add(emailNorm);
    if (domain && !isWebmailDomain(domain)) {
      existingDomains.add(domain);
    }
    leadsAdded.push(newLead);
    added += 1;
  }

  const savedPath = saveState(state, options.state_path);

  return {
    state_path: savedPath,
    added,
    skipped_duplicate_email: skippedDuplicateEmail,
    skipped_duplicate_domain: skippedDuplicateDomain,
    skipped_suppressed: skippedSuppressed,
    skipped_invalid: skippedInvalid,
    total_leads: state.leads.length,
    leads_added: leadsAdded
  };
}

export function getPipelineStatus(options?: {
  state_path?: string;
  date?: string;
}): PipelineStatus {
  const statePath = resolveStatePath(options?.state_path);
  const state = loadState(statePath);
  const today = options?.date ?? getTodayIsoDate();
  const cap = getDailySendCap();
  const sentToday = state.sends_by_day[today] ?? 0;

  const leads = {
    total: state.leads.length,
    imported: 0,
    ready: 0,
    sent: 0,
    replied: 0,
    suppressed: 0
  };
  for (const lead of state.leads) {
    if (lead.status === "imported") leads.imported += 1;
    else if (lead.status === "ready") leads.ready += 1;
    else if (lead.status === "sent") leads.sent += 1;
    else if (lead.status === "replied") leads.replied += 1;
    else if (lead.status === "suppressed") leads.suppressed += 1;
  }

  const emails = {
    total: state.emails.length,
    ready: 0,
    sent: 0,
    blocked: 0,
    by_step: { E1: 0, R1: 0, R2: 0 } as Record<SequenceStep, number>
  };
  for (const mail of state.emails) {
    if (mail.status === "ready") emails.ready += 1;
    else if (mail.status === "sent") emails.sent += 1;
    else if (mail.status === "blocked") emails.blocked += 1;
    emails.by_step[mail.step] += 1;
  }

  const multichannelTouches = {
    total: state.touches.length,
    by_approach: {
      dated_signal: 0,
      peer_benchmark: 0,
      operational_friction: 0,
      direct_question: 0
    } as Record<OutreachApproach, number>
  };
  for (const touch of state.touches) {
    multichannelTouches.by_approach[touch.approach] += 1;
  }

  const replies = {
    total: state.replies.length,
    by_category: {
      STOP: 0,
      out_of_office: 0,
      bounce: 0,
      interested: 0,
      question: 0
    } as Record<ReplyCategory, number>
  };
  for (const reply of state.replies) {
    replies.by_category[reply.category] += 1;
  }

  return {
    state_path: statePath,
    updated_at: state.updated_at,
    leads,
    emails,
    multichannel_touches: multichannelTouches,
    replies,
    suppressions: {
      total: state.suppressions.length
    },
    daily_quota: {
      date: today,
      sent_today: sentToday,
      cap,
      remaining: Math.max(0, cap - sentToday)
    }
  };
}
