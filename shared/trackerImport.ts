/**
 * Turns a spreadsheet export (CSV) of an opportunity tracker into rows the app can import.
 * Works with the "Thinker Opportunity Tracker" layout (Deadline, Days left, Opportunity,
 * Category, Fit, What to do / catch, Link, Status, Basis) and with similar sheets: columns
 * are matched by name, in any order.
 */

export const IMPORT_TYPES = ["scholarship", "grant", "seminar", "conference", "job", "phd", "internship", "fellowship", "paper"] as const;
export const IMPORT_STAGES = ["new", "shortlisted", "preparing", "applied", "under_review", "interview", "won", "rejected"] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];
export type ImportStage = (typeof IMPORT_STAGES)[number];

export type TrackerImportRow = {
  title: string;
  url: string | null;
  type: ImportType;
  stage: ImportStage;
  deadline: string | null; // ISO date (YYYY-MM-DD)
  notes: string | null;
};

export const MAX_IMPORT_ROWS = 300;

/** RFC 4180-style CSV parsing: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += char;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter(cells => cells.some(cell => cell.trim()));
}

const HEADER_ALIASES: Record<string, string[]> = {
  title: ["opportunity", "title", "name", "programme", "program", "role", "position"],
  url: ["link", "url", "website", "apply link", "application link"],
  type: ["category", "type", "kind"],
  deadline: ["deadline", "closing date", "due date", "due"],
  status: ["status", "stage", "progress"],
  fit: ["fit", "match"],
  action: ["what to do / catch", "what to do", "catch", "next step", "notes", "note"],
  basis: ["basis", "source", "why"],
};

function findColumn(headers: string[], key: keyof typeof HEADER_ALIASES) {
  const normalized = headers.map(header => header.trim().toLowerCase());
  for (const alias of HEADER_ALIASES[key]) {
    const index = normalized.indexOf(alias);
    if (index >= 0) return index;
  }
  return normalized.findIndex(header => HEADER_ALIASES[key].some(alias => header.startsWith(alias)));
}

export function guessImportType(value: string): ImportType {
  const text = value.toLowerCase();
  if (/conference|summit|congress|symposium/.test(text)) return "conference";
  if (/seminar|workshop|webinar|training|bootcamp/.test(text)) return "seminar";
  if (/paper|journal|manuscript|abstract|call for papers|cfp/.test(text)) return "paper";
  if (/grant|funding|prize|award|competition|challenge|accelerator/.test(text) && !/scholar/.test(text)) return "grant";
  if (/fellowship/.test(text)) return "fellowship";
  if (/phd|ph\.d|master|msc|m\.sc|postgrad|studentship|doctoral/.test(text)) return "phd";
  if (/scholar/.test(text)) return "scholarship";
  if (/intern|siwes/.test(text)) return "internship";
  if (/job|nysc|graduate (?:programme|program|trainee)|role|position|career|engineer/.test(text)) return "job";
  return "job";
}

export function guessImportStage(value: string): ImportStage {
  const text = value.toLowerCase().trim();
  if (!text) return "new";
  if (/reject|unsuccessful|declined|not selected/.test(text)) return "rejected";
  if (/\bwon\b|accepted|offer|admitted|selected|awarded/.test(text)) return "won";
  if (/interview/.test(text)) return "interview";
  if (/review|shortlisted by|assessment|waiting/.test(text)) return "under_review";
  if (/applied|submitted|sent/.test(text)) return "applied";
  if (/prepar|in progress|drafting|writing|started/.test(text)) return "preparing";
  if (/shortlist|interested|to apply|plan|todo|to do|consider/.test(text)) return "shortlisted";
  return "new";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Accepts 2026-12-17, 17/12/2026 (day first), 17 Dec 2026, Dec 17, 2026. Returns YYYY-MM-DD or null. */
export function parseImportDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const build = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
  };
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return build(+match[1], +match[2], +match[3]);
  match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (match) return build(+match[3], +match[2], +match[1]);
  match = text.match(/^(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4})$/i);
  if (match) {
    const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
    return month ? build(+match[3], month, +match[1]) : null;
  }
  match = text.match(/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i);
  if (match) {
    const month = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
    return month ? build(+match[3], month, +match[2]) : null;
  }
  return null;
}

export function rowsFromTrackerCsv(text: string): { rows: TrackerImportRow[]; skipped: number; missingColumns: string[] } {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], skipped: 0, missingColumns: ["Opportunity"] };
  const [headers, ...body] = table;
  const columns = {
    title: findColumn(headers, "title"),
    url: findColumn(headers, "url"),
    type: findColumn(headers, "type"),
    deadline: findColumn(headers, "deadline"),
    status: findColumn(headers, "status"),
    fit: findColumn(headers, "fit"),
    action: findColumn(headers, "action"),
    basis: findColumn(headers, "basis"),
  };
  if (columns.title < 0) return { rows: [], skipped: body.length, missingColumns: ["Opportunity"] };
  const cell = (cells: string[], index: number) => (index >= 0 ? (cells[index] ?? "").trim() : "");
  let skipped = 0;
  const rows: TrackerImportRow[] = [];
  for (const cells of body) {
    const title = cell(cells, columns.title).slice(0, 500);
    if (!title) { skipped++; continue; }
    const rawUrl = cell(cells, columns.url);
    const url = /^https?:\/\/\S+$/i.test(rawUrl) ? rawUrl.slice(0, 2_000) : null;
    const notes = [
      cell(cells, columns.action) && `Next step / catch: ${cell(cells, columns.action)}`,
      cell(cells, columns.fit) && `Fit: ${cell(cells, columns.fit)}`,
      cell(cells, columns.basis) && `Basis: ${cell(cells, columns.basis)}`,
    ].filter(Boolean).join("\n").slice(0, 4_000);
    rows.push({
      title,
      url,
      type: guessImportType(`${cell(cells, columns.type)} ${title}`),
      stage: guessImportStage(cell(cells, columns.status)),
      deadline: parseImportDate(cell(cells, columns.deadline)),
      notes: notes || null,
    });
    if (rows.length >= MAX_IMPORT_ROWS) break;
  }
  return { rows, skipped, missingColumns: [] };
}
