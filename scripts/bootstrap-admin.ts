// What: creates the first FORGE Super Admin (a verified email-and-password account), or one more with --force-additional, and records it in the audit log.
// Inputs: --email <address> --name "<full name>" [--force-additional] [--allow-remote (operator only)]; the password from a hidden prompt or ADMIN_BOOTSTRAP_PASSWORD; MONGODB_URI / MONGODB_DB_NAME / APP_URL / BETTER_AUTH_SECRET (env or .env.local).
// Outputs: progress lines on stdout (never the password); exit code 0 on success, 1 on invalid input or failure, 2 when the database target is refused.
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/validation/auth";
import { deliverableEmailSchema } from "@/lib/validation/common";
import { recordAudit } from "@/server/audit";
import { createCredentialUser } from "@/server/auth/admin-users";
import { connectDB, disconnectDB } from "@/server/db/connect";
import { waitForPendingEmails } from "@/server/email";
import { isAppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { guardScriptTarget, hasFlag } from "./lib/target";

const SCRIPT = "admin:bootstrap";
const USAGE = 'Usage: pnpm admin:bootstrap --email you@company.com --name "Full Name" [--force-additional]';

/** A problem the operator can fix (shown as a plain message, not a stack trace). */
class InputError extends Error {}

function say(line: string): void {
  process.stdout.write(`[${SCRIPT}] ${line}\n`);
}

function complain(line: string): void {
  process.stderr.write(`[${SCRIPT}] ${line}\n`);
}

/** `--name value` or `--name=value`. */
function flagValue(name: string): string | null {
  const args = process.argv.slice(2);
  const index = args.indexOf(name);
  if (index >= 0) {
    const value = args[index + 1];
    return value !== undefined && !value.startsWith("--") ? value : null;
  }
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : null;
}

/** Reads one line from the terminal without echoing it. */
function readHiddenLine(prompt: string): Promise<string> {
  const input = process.stdin;
  return new Promise((resolve, reject) => {
    if (!input.isTTY) {
      reject(new InputError("There is no terminal to type the password into. Set ADMIN_BOOTSTRAP_PASSWORD instead."));
      return;
    }
    let value = "";
    const finish = (error: Error | null) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === "\r" || character === "\n") return finish(null);
        if (character === "\u0003" || character === "\u0004") return finish(new InputError("Cancelled. Nothing was changed."));
        if (character === "\u007f" || character === "\b") value = value.slice(0, -1);
        else if (character >= " ") value += character;
      }
    };
    process.stdout.write(prompt);
    input.setEncoding("utf8");
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

async function readPassword(): Promise<string> {
  const fromEnvironment = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (fromEnvironment) {
    say("Using the password from ADMIN_BOOTSTRAP_PASSWORD.");
    return fromEnvironment;
  }
  const password = await readHiddenLine(`Password (${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters): `);
  const again = await readHiddenLine("Type the password again: ");
  if (password !== again) throw new InputError("The passwords do not match. Nothing was changed.");
  return password;
}

async function main(): Promise<number> {
  guardScriptTarget(SCRIPT, { remoteAllowed: true });

  const email = deliverableEmailSchema.safeParse(flagValue("--email") ?? "");
  const fullName = (flagValue("--name") ?? "").trim();
  if (!email.success || fullName.length < 2) {
    complain(USAGE);
    return 1;
  }

  await connectDB();
  const existing = await UserModel.countDocuments({ role: "SUPER_ADMIN", deletedAt: null });
  const additional = existing > 0;
  if (additional && !hasFlag("--force-additional")) {
    complain(`A Super Admin already exists (${existing}). Nothing was changed. Pass --force-additional to create another one.`);
    return 1;
  }

  const password = await readPassword();
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH || password.trim().length === 0) {
    complain(`The password must be ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters and not only spaces.`);
    return 1;
  }

  const { userId, username } = await createCredentialUser({
    email: email.data,
    fullName,
    password,
    role: "SUPER_ADMIN",
    emailVerified: true,
    isDemo: false,
  });
  await recordAudit({
    actor: null,
    action: "admin.bootstrap",
    targetType: "user",
    targetId: userId,
    targetUserId: userId,
    metadata: { email: email.data, role: "SUPER_ADMIN", additional },
  });
  await waitForPendingEmails();

  say(`Created Super Admin ${email.data} (user ${userId}${username ? `, @${username}` : ""}). Sign in at /login.`);
  return 0;
}

main()
  .catch((error: unknown) => {
    if (error instanceof InputError || (isAppError(error) && error.expose)) complain(error.message);
    else logger.error("admin_bootstrap.failed", { error });
    return 1;
  })
  .then(async (code) => {
    await disconnectDB().catch((error: unknown) => logger.warn("admin_bootstrap.disconnect_failed", { error }));
    process.exit(code);
  });
