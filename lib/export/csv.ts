import type { BusinessDTO } from "@/types/business";
import { businessTable, type Cell, type Table } from "./table";

function cell(v: Cell): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Neutralise spreadsheet formula injection (=, +, -, @ at the start).
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tableToCsv(t: Table): string {
  const rows = [t.headers.map(cell).join(","), ...t.rows.map((r) => r.map(cell).join(","))];
  return `﻿${rows.join("\r\n")}`; // BOM so Excel reads UTF-8
}

export function businessesToCsv(list: BusinessDTO[]): string {
  return tableToCsv(businessTable(list));
}

export function downloadBlob(filename: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  downloadBlob(filename, text, type);
}
