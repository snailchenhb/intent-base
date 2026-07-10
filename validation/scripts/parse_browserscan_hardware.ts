/**
 * Parse BrowserScan hardware hints from archived HTML (UI-side evidence).
 *
 * Tries visible text patterns first, then scans __NUXT_DATA__ for numeric fields.
 */

import { readFileSync } from "node:fs";

export interface ParsedBrowserScanHardware {
  cpuCores: number | null;
  memoryGb: number | null;
  source: "innerText" | "nuxt-data" | "none";
  notes: string[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseFromInnerText(text: string): Partial<ParsedBrowserScanHardware> {
  const cpuMatch =
    text.match(/CPU[^\d]*(\d+)\s*cores?/i) ??
    text.match(/(\d+)\s*cores?\s*CPU/i) ??
    text.match(/Processor[^\d]*(\d+)/i);
  const memMatch =
    text.match(/Memory[^\d]*(\d+)\s*GB/i) ??
    text.match(/RAM[^\d]*(\d+)\s*GB/i) ??
    text.match(/(\d+)\s*GB\s*Memory/i);
  return {
    cpuCores: cpuMatch ? Number.parseInt(cpuMatch[1], 10) : null,
    memoryGb: memMatch ? Number.parseInt(memMatch[1], 10) : null,
    source: cpuMatch || memMatch ? "innerText" : undefined,
  };
}

function parseFromNuxtData(html: string): Partial<ParsedBrowserScanHardware> {
  const match = html.match(
    /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match) {
    return {};
  }
  const raw = match[1];
  const hcMatch = raw.match(/"hardwareConcurrency"\s*:\s*(\d+)/i);
  const memMatch = raw.match(/"deviceMemory"\s*:\s*(\d+)/i);
  const cpuCores = hcMatch ? Number.parseInt(hcMatch[1], 10) : null;
  const memoryGb = memMatch ? Number.parseInt(memMatch[1], 10) : null;
  if (cpuCores == null && memoryGb == null) {
    return {};
  }
  return { cpuCores, memoryGb, source: "nuxt-data" };
}

export function parseBrowserscanHardwareHtml(html: string): ParsedBrowserScanHardware {
  const notes: string[] = [];
  const text = stripHtml(html);
  const fromText = parseFromInnerText(text);
  if (fromText.cpuCores != null || fromText.memoryGb != null) {
    return {
      cpuCores: fromText.cpuCores ?? null,
      memoryGb: fromText.memoryGb ?? null,
      source: "innerText",
      notes,
    };
  }

  const fromNuxt = parseFromNuxtData(html);
  if (fromNuxt.cpuCores != null || fromNuxt.memoryGb != null) {
    return {
      cpuCores: fromNuxt.cpuCores ?? null,
      memoryGb: fromNuxt.memoryGb ?? null,
      source: "nuxt-data",
      notes,
    };
  }

  if (text.includes("Browser:") && text.includes(".")) {
    notes.push("page may still show placeholder dots in body text");
  }
  return { cpuCores: null, memoryGb: null, source: "none", notes };
}

export function parseBrowserscanHardwareFile(htmlPath: string): ParsedBrowserScanHardware {
  const html = readFileSync(htmlPath, "utf8");
  return parseBrowserscanHardwareHtml(html);
}
