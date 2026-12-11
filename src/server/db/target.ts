import { ProductionSafetyError } from "@/server/errors";

/**
 * Credential-free descriptions of MongoDB connection strings (pure; no
 * database access). Used by the production-data guards in `./safety.ts`, by
 * `connectDB()` (development processes only connect to local databases) and by
 * CLI scripts. See docs/ARCHITECTURE.md §27.
 */

export interface DatabaseTarget {
  scheme: "mongodb" | "mongodb+srv";
  hosts: string[];
  database: string | null;
  /** Every host is a loopback address; never true for mongodb+srv. */
  loopbackOnly: boolean;
}

const LOOPBACK_IPV4 = /^127(?:\.\d{1,3}){3}$/;

/**
 * Same shape as the MongoDB driver's connection-string parser
 * (mongodb-connection-string-url): optional "user[:password]@", then hosts up
 * to the first "/", "?" or "@", then the rest. Matching the driver matters: a
 * guard that read the hosts differently from the driver could be fooled.
 */
const CONNECTION_STRING = /^(mongodb(?:\+srv)?):\/\/(?:[^:@]*(?::[^@]*)?@)?((?!:)[^/?@]*)(.*)$/i;

/** True for localhost, ::1 and 127.0.0.0/8, with or without a port. */
export function isLoopbackHost(hostWithPort: string): boolean {
  let host = hostWithPort.trim().toLowerCase();
  if (!host) return false;
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    host = end === -1 ? host.slice(1) : host.slice(1, end);
  } else {
    const firstColon = host.indexOf(":");
    // Exactly one colon means "host:port"; more than one is a bare IPv6 literal.
    if (firstColon !== -1 && firstColon === host.lastIndexOf(":")) host = host.slice(0, firstColon);
  }
  return host === "localhost" || host === "::1" || LOOPBACK_IPV4.test(host);
}

/**
 * Describe a MongoDB connection string without its credentials. Throws
 * ProductionSafetyError for anything that is not a well-formed MongoDB URI
 * (refusing is the safe default).
 */
export function describeDatabaseTarget(uri: string, databaseOverride?: string | null): DatabaseTarget {
  const match = CONNECTION_STRING.exec(uri.trim());
  const scheme = match?.[1]?.toLowerCase();
  const hostList = match?.[2];
  const rest = match?.[3] ?? "";
  if (!match || (scheme !== "mongodb" && scheme !== "mongodb+srv") || hostList === undefined) {
    throw new ProductionSafetyError("The database connection string is not a mongodb:// or mongodb+srv:// URI.");
  }
  if (rest !== "" && !rest.startsWith("/") && !rest.startsWith("?")) {
    throw new ProductionSafetyError("The database connection string is malformed (unescaped characters in the credentials?).");
  }
  const hosts = hostList
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  if (hosts.length === 0) throw new ProductionSafetyError("The database connection string names no host.");

  let database: string | null = null;
  if (rest.startsWith("/")) {
    const end = rest.indexOf("?");
    const raw = end === -1 ? rest.slice(1) : rest.slice(1, end);
    try {
      database = decodeURIComponent(raw) || null;
    } catch {
      database = raw || null;
    }
  }
  if (databaseOverride) database = databaseOverride;

  const loopbackOnly = scheme === "mongodb" && hosts.every(isLoopbackHost);
  return { scheme, hosts, database, loopbackOnly };
}

/** Credential-free summary, safe to log: "mongodb://127.0.0.1:27018/forge". */
export function formatDatabaseTarget(target: DatabaseTarget): string {
  return `${target.scheme}://${target.hosts.join(",")}/${target.database ?? "(default database)"}`;
}
