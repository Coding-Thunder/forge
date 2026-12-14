import type { Types } from "mongoose";
import type { Viewer } from "@/server/auth/viewer";
import type { JobAttrs, JobDocument } from "@/server/models/job";
import type { UserDocument } from "@/server/models/user";
import { actorFromUser, createCategory, createClientProfile, createJob, createPlatformSettings, createSkill } from "../../factories";

/**
 * Shared fixtures for the marketplace integration tests: a small taxonomy,
 * clients with profiles and jobs with explicit dates.
 */

/** The viewer a signed-in member would get (no support view). */
export function viewerOf(user: UserDocument): Viewer {
  return actorFromUser(user);
}

/** The same viewer during an admin's support view of this user. */
export function supportViewerOf(user: UserDocument): Viewer {
  return {
    ...actorFromUser(user),
    supportView: {
      sessionId: "support-session-1",
      adminId: "64b7f0c2a1b2c3d4e5f60718",
      adminName: "Support admin",
      adminRole: "ADMIN",
      startedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      reason: "Checking a reported problem",
      canViewMessages: false,
    },
  };
}

export async function setDemoMode(demoMode: boolean): Promise<void> {
  await createPlatformSettings({ features: { demoMode } });
}

export interface Taxonomy {
  web: Types.ObjectId;
  design: Types.ObjectId;
  react: Types.ObjectId;
  node: Types.ObjectId;
  figma: Types.ObjectId;
  webSlug: string;
  designSlug: string;
  reactSlug: string;
  nodeSlug: string;
  figmaSlug: string;
}

export async function createTaxonomy(): Promise<Taxonomy> {
  const web = await createCategory({ name: "Web development", slug: "web-development", order: 1 });
  const design = await createCategory({ name: "Design and creative", slug: "design-creative", order: 2 });
  const react = await createSkill({ name: "React", slug: "react", category: web._id });
  const node = await createSkill({ name: "Node.js", slug: "node-js", category: web._id });
  const figma = await createSkill({ name: "Figma", slug: "figma", category: design._id });
  return {
    web: web._id,
    design: design._id,
    react: react._id,
    node: node._id,
    figma: figma._id,
    webSlug: web.slug,
    designSlug: design.slug,
    reactSlug: react.slug,
    nodeSlug: node.slug,
    figmaSlug: figma.slug,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

/** A job in the web category with the React skill, published `ageDays` ago. */
export function webJob(taxonomy: Taxonomy, overrides: Partial<JobAttrs> & { ageDays?: number } = {}): Promise<JobDocument> {
  const { ageDays = 1, ...attrs } = overrides;
  return createJob({ category: taxonomy.web, skills: [taxonomy.react], publishedAt: daysAgo(ageDays), ...attrs });
}

/** A client with a company profile (for client details on cards). */
export async function clientWithProfile(overrides: { companyName?: string; country?: string; ratingAvg?: number; ratingCount?: number; isDemo?: boolean } = {}) {
  const profile = await createClientProfile({
    ...(overrides.companyName !== undefined ? { companyName: overrides.companyName } : {}),
    location: { city: "Bengaluru", country: overrides.country ?? "India" },
    ratingAvg: overrides.ratingAvg ?? 0,
    ratingCount: overrides.ratingCount ?? 0,
    isDemo: overrides.isDemo ?? false,
  });
  return profile.user;
}
