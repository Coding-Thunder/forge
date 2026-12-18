import { describe, expect, it } from "vitest";
import {
  EnvValidationError,
  parseEnv,
  RAZORPAY_DEFAULT_API_BASE_URL,
  RAZORPAY_DEFAULT_CHECKOUT_URL,
  razorpayConfigFor,
  razorpayStateFor,
  testKeysAllowedFor,
  uriNamesDatabase,
} from "@/lib/env";

const base = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  MONGODB_URI: "mongodb://127.0.0.1:27018/forge?replicaSet=rs0",
  BETTER_AUTH_SECRET: "forge-test-fixture-secret-not-for-production-48c",
  CRON_SECRET: "forge-test-fixture-cron-secret-0001",
};

const testKeys = {
  RAZORPAY_KEY_ID: "rzp_test_fixture000000",
  RAZORPAY_KEY_SECRET: "fixture-key-secret",
  RAZORPAY_WEBHOOK_SECRET: "fixture-webhook-secret",
};

const productionBase = {
  ...base,
  NODE_ENV: "production",
  APP_URL: "https://forge.example.test",
  EMAIL_TRANSPORT: "resend",
  RESEND_API_KEY: "re_test_fixture_not_a_key",
  STORAGE_DRIVER: "s3",
  S3_BUCKET: "forge-test-fixture",
  S3_PUBLIC_URL: "https://forge-test-fixture.example.test",
  S3_ACCESS_KEY: "fixture-access-key",
  S3_SECRET_KEY: "fixture-secret-key",
};

const simulator = {
  RAZORPAY_API_BASE_URL: "http://127.0.0.1:4010",
  RAZORPAY_CHECKOUT_URL: "http://127.0.0.1:4010/v1/checkout.js",
};

function problemsOf(source: Record<string, string>): string[] {
  try {
    parseEnv(source);
    return [];
  } catch (error) {
    if (error instanceof EnvValidationError) return error.problems;
    throw error;
  }
}

describe("Razorpay simulator overrides", () => {
  it("are accepted with test keys outside production", () => {
    expect(problemsOf({ ...base, ...testKeys, ...simulator })).toEqual([]);
  });

  it("are accepted for local production-build testing", () => {
    expect(
      problemsOf({ ...productionBase, ...testKeys, ...simulator, FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true" }),
    ).toEqual([]);
  });

  it("are refused in a real production process", () => {
    const problems = problemsOf({ ...productionBase, ...testKeys, ...simulator });
    expect(problems.some((p) => p.includes("RAZORPAY_API_BASE_URL"))).toBe(true);
    expect(problems.some((p) => p.includes("RAZORPAY_CHECKOUT_URL"))).toBe(true);
  });

  it("are refused with live keys", () => {
    const problems = problemsOf({ ...base, ...testKeys, RAZORPAY_KEY_ID: "rzp_live_fixture000000", ...simulator });
    expect(problems.some((p) => p.includes("RAZORPAY_API_BASE_URL"))).toBe(true);
  });

  it("must be http(s) URLs", () => {
    const problems = problemsOf({ ...base, ...testKeys, RAZORPAY_API_BASE_URL: "javascript:alert(1)" });
    expect(problems.some((p) => p.includes("RAZORPAY_API_BASE_URL"))).toBe(true);
  });

  it("are not needed: defaults point at Razorpay", () => {
    expect(RAZORPAY_DEFAULT_API_BASE_URL).toBe("https://api.razorpay.com");
    expect(RAZORPAY_DEFAULT_CHECKOUT_URL).toBe("https://checkout.razorpay.com/v1/checkout.js");
  });
});

const liveKeys = {
  RAZORPAY_KEY_ID: "rzp_live_fixture000000",
  RAZORPAY_KEY_SECRET: "fixture-live-key-secret",
  RAZORPAY_WEBHOOK_SECRET: "fixture-live-webhook-secret",
};

describe("Razorpay live mode (§21)", () => {
  it("is not configured without keys", () => {
    const e = parseEnv(base);
    expect(razorpayStateFor(e)).toBe("not-configured");
    expect(razorpayConfigFor(e)).toBeNull();
  });

  it("opens checkout with test keys in development", () => {
    const config = razorpayConfigFor(parseEnv({ ...base, ...testKeys }));
    expect(config?.mode).toBe("test");
    expect(config?.checkoutOpen).toBe(true);
  });

  it("ignores live keys in development, so no real payment can start there", () => {
    const e = parseEnv({ ...base, ...liveKeys, RAZORPAY_LIVE_CHECKOUT_ENABLED: "true" });
    expect(razorpayStateFor(e)).toBe("live-keys-ignored");
    expect(razorpayConfigFor(e)).toBeNull();
  });

  it("ignores live keys in a local production build used for testing", () => {
    const e = parseEnv({
      ...productionBase,
      ...liveKeys,
      RAZORPAY_LIVE_CHECKOUT_ENABLED: "true",
      FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true",
    });
    expect(razorpayStateFor(e)).toBe("live-keys-ignored");
    expect(razorpayConfigFor(e)).toBeNull();
  });

  it("ignores test keys in a real production deployment, so a test card can never buy real access", () => {
    const e = parseEnv({ ...productionBase, ...testKeys, RAZORPAY_LIVE_CHECKOUT_ENABLED: "true" });
    expect(razorpayStateFor(e)).toBe("test-keys-ignored");
    expect(razorpayConfigFor(e)).toBeNull();
  });

  it("opens test-mode checkout in a real production deployment only with RAZORPAY_TEST_MODE_IN_PRODUCTION", () => {
    const off = parseEnv({ ...productionBase, ...testKeys });
    expect(off.RAZORPAY_TEST_MODE_IN_PRODUCTION).toBe(false);
    expect(testKeysAllowedFor(off)).toBe(false);

    const on = parseEnv({ ...productionBase, ...testKeys, RAZORPAY_TEST_MODE_IN_PRODUCTION: "true" });
    expect(testKeysAllowedFor(on)).toBe(true);
    expect(razorpayStateFor(on)).toBe("ready");
    expect(razorpayConfigFor(on)).toMatchObject({ mode: "test", checkoutOpen: true });
  });

  it("gives RAZORPAY_TEST_MODE_IN_PRODUCTION no effect with live keys", () => {
    const e = parseEnv({ ...productionBase, ...liveKeys, RAZORPAY_TEST_MODE_IN_PRODUCTION: "true" });
    expect(razorpayStateFor(e)).toBe("checkout-closed");
    expect(razorpayConfigFor(e)).toMatchObject({ mode: "live", checkoutOpen: false });
  });

  it("still opens checkout with test keys in a local production build used for testing", () => {
    const e = parseEnv({ ...productionBase, ...testKeys, FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true" });
    expect(razorpayStateFor(e)).toBe("ready");
    expect(razorpayConfigFor(e)?.mode).toBe("test");
  });

  it("requires an https S3_PUBLIC_URL with S3 storage in a real production deployment", () => {
    const withoutPublicUrl: Record<string, string> = { ...productionBase };
    delete withoutPublicUrl.S3_PUBLIC_URL;
    expect(() => parseEnv(withoutPublicUrl)).toThrow(/S3_PUBLIC_URL/);
    expect(() => parseEnv({ ...productionBase, S3_PUBLIC_URL: "http://cdn.forge.example.test" })).toThrow(/S3_PUBLIC_URL/);
    expect(() => parseEnv({ ...withoutPublicUrl, FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true" })).not.toThrow();
  });

  it("requires a database name in a real production deployment", () => {
    const atlasWithoutPath = "mongodb+srv://forge:fixture-password@cluster0.example.test/?retryWrites=true";
    expect(() => parseEnv({ ...productionBase, MONGODB_URI: atlasWithoutPath })).toThrow(/MONGODB_DB_NAME/);
    expect(() => parseEnv({ ...productionBase, MONGODB_URI: atlasWithoutPath, MONGODB_DB_NAME: "forge" })).not.toThrow();
    expect(() => parseEnv({ ...productionBase, MONGODB_URI: "mongodb+srv://forge:fixture-password@cluster0.example.test/forge?retryWrites=true" })).not.toThrow();
    expect(uriNamesDatabase("mongodb://127.0.0.1:27018/forge?replicaSet=rs0")).toBe(true);
    expect(uriNamesDatabase("mongodb://127.0.0.1:27018/?replicaSet=rs0")).toBe(false);
    expect(uriNamesDatabase("mongodb://127.0.0.1:27018")).toBe(false);
  });

  it("reads the database name from MONGODB_URI the way the MongoDB driver does", () => {
    // No "/" before "?": the "/" inside the tlsCAFile value does not start a database name.
    const hostListWithoutPath =
      "mongodb://u:p@db1:27017,db2:27017,db3:27017?replicaSet=rs0&tls=true&tlsCAFile=/etc/ssl/mongo-ca.pem";
    expect(uriNamesDatabase(hostListWithoutPath)).toBe(false);
    // Surrounding whitespace is ignored, as the driver ignores it.
    expect(uriNamesDatabase("mongodb+srv://u:p@cluster0.example.test/\n")).toBe(false);
    expect(uriNamesDatabase("mongodb+srv://u:p@cluster0.example.test/ ")).toBe(false);
    expect(uriNamesDatabase("mongodb+srv://u:p@cluster0.example.test/?retryWrites=true")).toBe(false);
    expect(uriNamesDatabase("mongodb://u:p@db1:27017,db2:27017/forge?replicaSet=rs0")).toBe(true);
    expect(uriNamesDatabase("mongodb+srv://u:p@cluster0.example.test/forge\n")).toBe(true);
    expect(uriNamesDatabase("mongodb://127.0.0.1:27018/forge%2Dprod?replicaSet=rs0")).toBe(true);
    // A malformed string names no database, and the check does not throw.
    expect(uriNamesDatabase("mongodb://u:p@ss@db1:27017/forge")).toBe(false);

    // A real production deployment with such a URI needs MONGODB_DB_NAME.
    expect(() => parseEnv({ ...productionBase, MONGODB_URI: hostListWithoutPath })).toThrow(/MONGODB_DB_NAME/);
    expect(() => parseEnv({ ...productionBase, MONGODB_URI: "mongodb+srv://u:p@cluster0.example.test/\n" })).toThrow(
      /MONGODB_DB_NAME/,
    );
    expect(() => parseEnv({ ...productionBase, MONGODB_URI: hostListWithoutPath, MONGODB_DB_NAME: "forge" })).not.toThrow();
  });

  it("names MONGODB_URI, not MONGODB_DB_NAME, when a real production deployment's connection string is malformed", () => {
    // Both name the database "forge", but the unescaped "@" in the password ends the hosts early, so the driver refuses them.
    const malformed = ["mongodb://u:p@ss@db1:27017/forge", "mongodb+srv://forge:p@ss@cluster0.example.test/forge?retryWrites=true"];
    for (const uri of malformed) {
      expect(problemsOf({ ...productionBase, MONGODB_URI: uri })).toEqual([expect.stringMatching(/^MONGODB_URI: is not a valid connection string/)]);
      // MONGODB_DB_NAME does not make it readable.
      expect(problemsOf({ ...productionBase, MONGODB_URI: uri, MONGODB_DB_NAME: "forge" })).toEqual([
        expect.stringMatching(/^MONGODB_URI: .*percent-encode/),
      ]);
    }
    // Percent-encoded, the same string is accepted.
    expect(problemsOf({ ...productionBase, MONGODB_URI: "mongodb+srv://forge:p%40ss@cluster0.example.test/forge?retryWrites=true" })).toEqual([]);
    // A string that is not a MongoDB URI at all gets the scheme message only.
    expect(problemsOf({ ...productionBase, MONGODB_URI: "postgres://db1/forge" })).toEqual(["MONGODB_URI: must start with mongodb:// or mongodb+srv://"]);
    // Outside a real production deployment connectDB reports a malformed string when it connects (§27).
    expect(problemsOf({ ...base, MONGODB_URI: "mongodb://u:p@ss@127.0.0.1:27018/forge" })).toEqual([]);
  });

  it("keeps live checkout closed in production until it is enabled, while verification keys stay available", () => {
    const e = parseEnv({ ...productionBase, ...liveKeys });
    expect(razorpayStateFor(e)).toBe("checkout-closed");
    const config = razorpayConfigFor(e);
    expect(config?.mode).toBe("live");
    expect(config?.checkoutOpen).toBe(false);
    expect(config?.apiBaseUrl).toBe(RAZORPAY_DEFAULT_API_BASE_URL);
  });

  it("opens live checkout in production only when RAZORPAY_LIVE_CHECKOUT_ENABLED is true", () => {
    const e = parseEnv({ ...productionBase, ...liveKeys, RAZORPAY_LIVE_CHECKOUT_ENABLED: "true" });
    expect(razorpayStateFor(e)).toBe("ready");
    expect(razorpayConfigFor(e)?.checkoutOpen).toBe(true);
  });

  it("never points live keys at the simulator", () => {
    expect(problemsOf({ ...productionBase, ...liveKeys, ...simulator })).not.toEqual([]);
  });
});

describe("production without an email provider or S3 (§19, DEPLOY-TELOSFORGE §4)", () => {
  const minimalProduction = {
    NODE_ENV: "production",
    APP_URL: "https://forge.example.test",
    MONGODB_URI: "mongodb+srv://forge-user:fixture@cluster0.example.test/?retryWrites=true",
    MONGODB_DB_NAME: "forge",
    BETTER_AUTH_SECRET: "forge-test-fixture-secret-not-for-production-48c",
    CRON_SECRET: "forge-test-fixture-cron-secret-0001",
  };

  it("starts with only the core variables: no email, files on local disk", () => {
    const env = parseEnv(minimalProduction);
    expect(env.EMAIL_TRANSPORT).toBe("none");
    expect(env.STORAGE_DRIVER).toBe("local");
    expect(env.LOCAL_STORAGE_DIR).toBe(".data/uploads");
    expect(env.S3_PUBLIC_URL).toBeUndefined();
  });

  it("still requires CRON_SECRET, an https APP_URL and a database name", () => {
    const problems = (source: Record<string, string | undefined>) => {
      try {
        parseEnv(source);
        return [];
      } catch (error) {
        return (error as EnvValidationError).problems;
      }
    };
    expect(problems({ ...minimalProduction, CRON_SECRET: undefined })).toEqual(["CRON_SECRET: required in production"]);
    expect(problems({ ...minimalProduction, APP_URL: "http://forge.example.test" })).toEqual(["APP_URL: must use https in production"]);
    expect(problems({ ...minimalProduction, MONGODB_DB_NAME: undefined })).toEqual([
      "MONGODB_DB_NAME: required in production unless MONGODB_URI names the database",
    ]);
  });

  it("refuses the development outbox in a real production deployment", () => {
    expect(() => parseEnv({ ...minimalProduction, EMAIL_TRANSPORT: "outbox" })).toThrow(/EMAIL_TRANSPORT: must be none, resend or smtp in production/);
  });

  it("accepts an explicit EMAIL_TRANSPORT=none and still accepts resend with its key", () => {
    expect(parseEnv({ ...minimalProduction, EMAIL_TRANSPORT: "none" }).EMAIL_TRANSPORT).toBe("none");
    expect(parseEnv({ ...productionBase, MONGODB_DB_NAME: "forge" }).EMAIL_TRANSPORT).toBe("resend");
    expect(() => parseEnv({ ...minimalProduction, EMAIL_TRANSPORT: "resend" })).toThrow(/RESEND_API_KEY: required when EMAIL_TRANSPORT=resend/);
  });

  it("keeps S3 optional but complete: S3 storage still needs its bucket, keys and an https public URL", () => {
    expect(() => parseEnv({ ...minimalProduction, STORAGE_DRIVER: "s3" })).toThrow(/S3_BUCKET: required when STORAGE_DRIVER=s3/);
    expect(() => parseEnv({ ...minimalProduction, STORAGE_DRIVER: "local", S3_PUBLIC_URL: "http://cdn.example.test" })).toThrow(
      /S3_PUBLIC_URL: must use https in production/,
    );
  });

  it("defaults to the development outbox outside a real production deployment", () => {
    expect(parseEnv(base).EMAIL_TRANSPORT).toBe("outbox");
    expect(parseEnv({ ...base, NODE_ENV: "test" }).EMAIL_TRANSPORT).toBe("outbox");
    expect(parseEnv({ ...minimalProduction, APP_URL: "http://127.0.0.1:3200", FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true" }).EMAIL_TRANSPORT).toBe(
      "outbox",
    );
  });
});
