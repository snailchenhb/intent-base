/**
 * Minimal static file server for tools/detection-pages.
 *
 * Worker / SharedWorker / ServiceWorker probes require a real http(s) origin;
 * file:// + blob: workers trigger a DCHECK FATAL in debug Chromium builds
 * (service_worker_security_utils origin mismatch).
 */

import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

export interface StaticServerHandle {
  server: Server;
  baseUrl: string;
  port: number;
}

function contentTypeFor(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".png":
      return "image/png";
    default:
      return "application/octet-stream";
  }
}

/** Serve `root` read-only on 127.0.0.1; `port` 0 picks a free port. */
export async function startDetectionPagesServer(
  root: string,
  port = 0,
): Promise<StaticServerHandle> {
  const normalizedRoot = path.resolve(root);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const rel = decodeURIComponent(url.pathname).replace(/^\//, "");
      const filePath = path.normalize(path.join(normalizedRoot, rel));
      if (!filePath.startsWith(normalizedRoot)) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, { "Content-Type": contentTypeFor(filePath) });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(port, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("static server failed to bind");
  }

  return {
    server,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

export function stopDetectionPagesServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}
