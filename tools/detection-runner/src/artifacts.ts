/**
 * Artifact directory layout and safe file writers.
 *
 *   <root>/
 *     report.json
 *     summary.json
 *     diff.json
 *     screenshots/<id>.png
 *     html/<id>.html
 *     raw/<id>.json
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Reduce an arbitrary target id to a filesystem-safe slug. */
export function sanitizeName(name: string): string {
  const slug = (name || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\.+$/g, "");
  return slug || "unnamed";
}

/** Build the default timestamped run directory: reports/<profile>/<ts>. */
export function defaultRunDir(
  profileId: string,
  timestamp: string,
  reportsRoot = "reports",
): string {
  const safeTs = timestamp.replace(/[:.]/g, "-");
  return path.join(reportsRoot, sanitizeName(profileId), safeTs);
}

export class ArtifactWriter {
  readonly rootDir: string;
  private readonly screenshots: string[] = [];
  private readonly html: string[] = [];

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  ensure(): void {
    mkdirSync(this.rootDir, { recursive: true });
    mkdirSync(path.join(this.rootDir, "screenshots"), { recursive: true });
    mkdirSync(path.join(this.rootDir, "html"), { recursive: true });
    mkdirSync(path.join(this.rootDir, "raw"), { recursive: true });
  }

  private rel(p: string): string {
    return path.relative(this.rootDir, p).split(path.sep).join("/");
  }

  screenshotPath(targetId: string): string {
    return path.join(
      this.rootDir,
      "screenshots",
      `${sanitizeName(targetId)}.png`,
    );
  }

  htmlPath(targetId: string): string {
    return path.join(this.rootDir, "html", `${sanitizeName(targetId)}.html`);
  }

  rawPath(targetId: string): string {
    return path.join(this.rootDir, "raw", `${sanitizeName(targetId)}.json`);
  }

  writeRaw(targetId: string, data: unknown): string {
    const p = this.rawPath(targetId);
    writeFileSync(p, JSON.stringify(data, null, 2), "utf8");
    return this.rel(p);
  }

  writeHtml(targetId: string, html: string): string {
    const p = this.htmlPath(targetId);
    writeFileSync(p, html, "utf8");
    const rel = this.rel(p);
    this.html.push(rel);
    return rel;
  }

  recordScreenshot(targetId: string): string {
    return this.rel(this.screenshotPath(targetId));
  }

  trackScreenshot(rel: string): void {
    this.screenshots.push(rel);
  }

  writeJsonFile(name: string, data: unknown): string {
    const p = path.join(this.rootDir, name);
    writeFileSync(p, JSON.stringify(data, null, 2), "utf8");
    return p;
  }

  writeTextFile(name: string, content: string): string {
    const p = path.join(this.rootDir, name);
    writeFileSync(p, content, "utf8");
    return p;
  }

  get screenshotList(): string[] {
    return [...this.screenshots];
  }

  get htmlList(): string[] {
    return [...this.html];
  }
}
