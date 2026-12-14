import { describe, expect, it } from "vitest";
import { createReportSchema } from "@/lib/validation/reports";
import {
  ConflictError,
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
} from "@/server/errors";
import { ReportModel } from "@/server/models/report";
import { createReport, listMyReports } from "@/server/services/reports/service";
import {
  actorFromUser,
  createAdminUser,
  createConversation,
  createJob,
  createMessage,
  createProposal,
  createReview,
  createUser,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { clientMember, freelancerMember } from "../contracts/helpers";

setupTestDatabase();

function report(targetType: "USER" | "JOB" | "PROPOSAL" | "MESSAGE" | "REVIEW", targetId: string, reason = "SPAM" as const) {
  return createReportSchema.parse({ targetType, targetId, reason, details: "Asks for payment outside the platform." });
}

describe("createReport", () => {
  it("reports each kind of content the member can see", async () => {
    const reporter = await clientMember();
    const freelancer = await freelancerMember();
    const job = await createJob();
    const proposal = await createProposal({ job: (await createJob({ client: reporter.user._id }))._id, freelancer: freelancer.user._id });
    const conversation = await createConversation({ participants: [reporter.user._id, freelancer.user._id] });
    const message = await createMessage({ conversation: conversation._id, sender: freelancer.user._id });
    const review = await createReview();

    const targets = [
      report("USER", freelancer.id),
      report("JOB", job._id.toHexString()),
      report("PROPOSAL", proposal._id.toHexString()),
      report("MESSAGE", message._id.toHexString()),
      report("REVIEW", review._id.toHexString()),
    ];
    for (const target of targets) await createReport(reporter.actor, target);
    const stored = await ReportModel.find({ reporter: reporter.user._id }).lean();
    expect(stored.map((item) => item.targetType).sort()).toEqual(["JOB", "MESSAGE", "PROPOSAL", "REVIEW", "USER"]);
    expect(stored.every((item) => item.status === "OPEN" && item.reason === "SPAM" && !item.isDemo)).toBe(true);

    const mine = await listMyReports(reporter.actor, { page: 1, pageSize: 20 });
    expect(mine.total).toBe(5);
    const others = await listMyReports(freelancer.actor, { page: 1, pageSize: 20 });
    expect(others.total).toBe(0);
  });

  it("refuses a second open report of the same thing", async () => {
    const reporter = await freelancerMember();
    const job = await createJob();
    await createReport(reporter.actor, report("JOB", job._id.toHexString()));
    expect(await catchError(createReport(reporter.actor, report("JOB", job._id.toHexString(), "SPAM")))).toBeInstanceOf(ConflictError);

    // Once the team has handled it, the member can report it again.
    await ReportModel.updateOne({ reporter: reporter.user._id }, { $set: { status: "DISMISSED" } });
    await createReport(reporter.actor, report("JOB", job._id.toHexString()));
    expect(await ReportModel.countDocuments({ reporter: reporter.user._id })).toBe(2);
  });

  it("refuses simultaneous duplicates", async () => {
    const reporter = await freelancerMember();
    const job = await createJob();
    const results = await Promise.allSettled([
      createReport(reporter.actor, report("JOB", job._id.toHexString())),
      createReport(reporter.actor, report("JOB", job._id.toHexString())),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await ReportModel.countDocuments()).toBe(1);
  });

  it("refuses reports about yourself or your own content", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id });
    expect(await catchError(createReport(client.actor, report("USER", client.id)))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(createReport(client.actor, report("JOB", job._id.toHexString())))).toBeInstanceOf(ForbiddenError);
    const freelancer = await freelancerMember();
    const proposal = await createProposal({ job: job._id, freelancer: freelancer.user._id });
    expect(await catchError(createReport(freelancer.actor, report("PROPOSAL", proposal._id.toHexString())))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await ReportModel.countDocuments()).toBe(0);
  });

  it("refuses things that do not exist or the member can't see", async () => {
    const reporter = await freelancerMember();
    const otherProposal = await createProposal();
    const strangersConversation = await createConversation();
    const message = await createMessage({ conversation: strangersConversation._id });
    const draft = await createJob({ status: "DRAFT", publishedAt: null });
    const admin = await createAdminUser();
    const cases = [
      report("JOB", "64b7f0c2a1b2c3d4e5f60aaa"),
      report("JOB", "not-an-id"),
      report("JOB", draft._id.toHexString()),
      report("PROPOSAL", otherProposal._id.toHexString()),
      report("MESSAGE", message._id.toHexString()),
      report("USER", admin._id.toHexString()),
    ];
    for (const input of cases) expect(await catchError(createReport(reporter.actor, input))).toBeInstanceOf(NotFoundError);
    expect(await ReportModel.countDocuments()).toBe(0);
  });

  it("allows at most 10 reports a day", async () => {
    const reporter = await clientMember();
    const jobs = await Promise.all(Array.from({ length: 11 }, () => createJob()));
    for (const job of jobs.slice(0, 10)) await createReport(reporter.actor, report("JOB", job._id.toHexString()));
    const error = await catchError(createReport(reporter.actor, report("JOB", jobs[10]?._id.toHexString() ?? "")));
    expect(error).toBeInstanceOf(RateLimitedError);
    expect(await ReportModel.countDocuments({ reporter: reporter.user._id })).toBe(10);
  });

  it("keeps demo and real content apart", async () => {
    const reporter = await clientMember();
    const demoJob = await createJob({ isDemo: true });
    expect(await catchError(createReport(reporter.actor, report("JOB", demoJob._id.toHexString())))).toBeInstanceOf(DemoRestrictedError);
    const demoReporter = await clientMember({ isDemo: true });
    await createReport(demoReporter.actor, report("JOB", demoJob._id.toHexString()));
    expect((await ReportModel.findOne({ reporter: demoReporter.user._id }).orFail().lean()).isDemo).toBe(true);
  });

  it("needs a member with a verified email", async () => {
    const job = await createJob();
    const unverified = actorFromUser(await createUser({ role: "CLIENT", emailVerified: false }));
    expect(await catchError(createReport(unverified, report("JOB", job._id.toHexString())))).toBeInstanceOf(EmailNotVerifiedError);
    const admin = actorFromUser(await createAdminUser());
    expect(await catchError(createReport(admin, report("JOB", job._id.toHexString())))).toBeInstanceOf(ForbiddenError);
  });
});
