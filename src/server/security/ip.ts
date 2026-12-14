import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";

/**
 * Client address and request metadata helpers.
 *
 * `getClientIp` reads `x-forwarded-for` first, then `x-real-ip`. When
 * `x-forwarded-for` holds a chain ("client, proxy1, proxy2"), the RIGHT-most
 * valid address is used: it is the one appended by the reverse proxy closest
 * to the app, while the left-most entries can be set by the client. Run FORGE
 * behind a reverse proxy that sets or appends these headers; without one,
 * any header-derived address can be spoofed by the client.
 */

type HeaderSource = Headers | { headers: Headers };

const MAX_USER_AGENT_LENGTH = 500;

function toHeaders(source: HeaderSource): Headers {
  return source instanceof Headers ? source : source.headers;
}

function normaliseIp(raw: string): string | null {
  let value = raw.trim();
  if (!value) return null;
  // "[2001:db8::1]:443" or "203.0.113.7:51234" -> strip the port.
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed?.[1]) value = bracketed[1];
  else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(value)) value = value.slice(0, value.lastIndexOf(":"));
  if (value.toLowerCase().startsWith("::ffff:") && isIP(value.slice(7)) === 4) value = value.slice(7);
  return isIP(value) ? value.toLowerCase() : null;
}

/** Best-effort client IP address, or null when no trustworthy header is present. */
export function getClientIp(source: HeaderSource): string | null {
  const h = toHeaders(source);
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) {
    const chain = forwarded.split(",");
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const candidate = normaliseIp(chain[index] ?? "");
      if (candidate) return candidate;
    }
  }
  const realIp = h.get("x-real-ip");
  return realIp ? normaliseIp(realIp) : null;
}

/** The request's user agent, truncated for storage. */
export function getUserAgent(source: HeaderSource): string | null {
  const value = toHeaders(source).get("user-agent")?.trim();
  if (!value) return null;
  return value.length > MAX_USER_AGENT_LENGTH ? value.slice(0, MAX_USER_AGENT_LENGTH) : value;
}

/**
 * Incoming request headers, or null outside a request (CLI scripts, cron
 * jobs started without a request). Next.js control-flow errors are rethrown.
 */
export async function getRequestHeaders(): Promise<Headers | null> {
  try {
    return await headers();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/** Client IP of the current request, or null. */
export async function getRequestIp(): Promise<string | null> {
  const h = await getRequestHeaders();
  return h ? getClientIp(h) : null;
}
