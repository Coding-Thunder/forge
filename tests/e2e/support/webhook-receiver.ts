// What: a throwaway HTTP receiver on 127.0.0.1 for harness tests: records every request (method, path, headers, raw body) and answers with a configurable status.
// Inputs: an optional status (or a function of the request) and port (0 = any free port).
// Outputs: { url, requests, waitForRequests(n), setStatus(), close() }; the raw body is kept byte-exact so signatures can be checked.
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { waitFor, type WaitOptions } from "./wait";

export interface ReceivedRequest {
  method: string;
  /** Path and query string. */
  path: string;
  headers: IncomingHttpHeaders;
  rawBody: string;
  receivedAt: number;
}

export interface WebhookReceiver {
  /** Base URL, e.g. http://127.0.0.1:53111 (append any path: every path is recorded). */
  readonly url: string;
  readonly requests: ReceivedRequest[];
  /** Status for later requests: a number, or a function of the request. */
  setStatus(status: number | ((request: ReceivedRequest) => number)): void;
  waitForRequests(count: number, options?: WaitOptions): Promise<ReceivedRequest[]>;
  close(): Promise<void>;
}

export async function startWebhookReceiver(
  options: { status?: number | ((request: ReceivedRequest) => number); port?: number } = {},
): Promise<WebhookReceiver> {
  let status = options.status ?? 200;
  const requests: ReceivedRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const record: ReceivedRequest = {
        method: req.method ?? "GET",
        path: req.url ?? "/",
        headers: req.headers,
        rawBody: Buffer.concat(chunks).toString("utf8"),
        receivedAt: Date.now(),
      };
      requests.push(record);
      const code = typeof status === "function" ? status(record) : status;
      const body = JSON.stringify({ received: true, status: code });
      res.writeHead(code, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
      res.end(body);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setStatus(next) {
      status = next;
    },
    waitForRequests(count, waitOptions = {}) {
      return waitFor(async () => (requests.length >= count ? [...requests] : null), {
        timeoutMs: 10_000,
        intervalMs: 25,
        message: `${count} request(s) at the webhook receiver (got ${requests.length})`,
        ...waitOptions,
      });
    },
    close() {
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
