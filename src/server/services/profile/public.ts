import "server-only";
import type { Types } from "mongoose";
import { isValidUsernameFormat } from "@/lib/domain/reserved-usernames";
import { pageSkip, paginated, type PageParams, type Paginated } from "@/lib/pagination";
import { isAdminRole } from "@/server/auth/rbac";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toId, toIso, toIsoOrNull } from "@/server/db/dto";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ReviewModel } from "@/server/models/review";
import { UserModel } from "@/server/models/user";
import { boundedPageParams, taxonomyLookup } from "@/server/services/marketplace/listing";
import { isSafeExternalUrl, lastActiveBucket, safeImageUrl, textOrNull } from "@/server/services/marketplace/mappers";
import type {
  PortfolioItemDTO,
  PublicFreelancerProfileDTO,
  PublicReviewDTO,
} from "@/server/services/marketplace/types";
import { getDemoVisibility } from "@/server/services/settings/demo";

export type { PortfolioItemDTO, PublicFreelancerProfileDTO, PublicReviewDTO } from "@/server/services/marketplace/types";

/**
 * Public freelancer profile (docs/ARCHITECTURE.md §22, §24
 * `/freelancers/[username]`): what members see about a freelancer. Private
 * profiles, accounts that are not active and demo profiles while demo data
 * is hidden are visible only to the freelancer and admins (`restriction`
 * says why); everyone else gets null (a 404).
 */

/** Reviews per page on the profile. */
export const PROFILE_REVIEWS_PAGE_SIZE = 10;
/** Portfolio projects shown on the profile (newest first). */
export const PROFILE_PORTFOLIO_LIMIT = 24;

const IMAGE_MIME_PREFIX = "image/";

function linkOrNull(url: string | null | undefined): string | null {
  return isSafeExternalUrl(url) ? url : null;
}

function reviewsFilter(freelancerId: Types.ObjectId) {
  return { reviewee: freelancerId, direction: "CLIENT_TO_FREELANCER" as const, deletedAt: null };
}

/** Reviews clients wrote about the freelancer, newest first, with reviewer names and contract titles loaded per page. */
export async function listFreelancerReviews(freelancerId: Types.ObjectId, params: PageParams): Promise<Paginated<PublicReviewDTO>> {
  const bounded = boundedPageParams(params);
  await connectDB();
  const filter = reviewsFilter(freelancerId);
  const [total, reviews] = await Promise.all([
    ReviewModel.countDocuments(filter),
    ReviewModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(pageSkip(bounded))
      .limit(bounded.pageSize)
      .select({ contract: 1, reviewer: 1, rating: 1, comment: 1, isDemo: 1, createdAt: 1 })
      .lean(),
  ]);
  if (reviews.length === 0) return paginated([], total, bounded);

  const [reviewers, contracts] = await Promise.all([
    UserModel.find({ _id: { $in: reviews.map((review) => review.reviewer) } }).select({ fullName: 1, avatar: 1 }).lean(),
    ContractModel.find({ _id: { $in: reviews.map((review) => review.contract) } }).select({ title: 1 }).lean(),
  ]);
  const reviewerById = new Map(reviewers.map((user) => [user._id.toHexString(), user]));
  const contractById = new Map(contracts.map((contract) => [contract._id.toHexString(), contract]));

  const items = reviews.map((review): PublicReviewDTO => {
    const reviewerId = review.reviewer.toHexString();
    const reviewer = reviewerById.get(reviewerId);
    const contract = contractById.get(review.contract.toHexString());
    return {
      id: review._id.toHexString(),
      rating: review.rating,
      comment: review.comment ?? "",
      createdAt: toIso(review.createdAt),
      isDemo: review.isDemo === true,
      reviewer: { id: reviewerId, fullName: reviewer?.fullName ?? "Former member", avatarUrl: safeImageUrl(reviewer?.avatar) },
      contract: contract ? { id: contract._id.toHexString(), title: contract.title } : null,
    };
  });
  return paginated(items, total, bounded);
}

async function listPortfolio(freelancerId: Types.ObjectId): Promise<PortfolioItemDTO[]> {
  const projects = await PortfolioProjectModel.find({ freelancer: freelancerId, deletedAt: null })
    .sort({ createdAt: -1 })
    .limit(PROFILE_PORTFOLIO_LIMIT)
    .select({ title: 1, description: 1, category: 1, skills: 1, images: 1, link: 1, completedAt: 1 })
    .lean();
  if (projects.length === 0) return [];
  const taxonomy = await taxonomyLookup(
    projects.flatMap((project) => (project.category ? [toId(project.category)] : [])),
    projects.flatMap((project) => project.skills.map((skill) => toId(skill))),
  );
  return projects.map((project) => ({
    id: project._id.toHexString(),
    title: project.title,
    description: project.description ?? "",
    images: (project.images ?? []).flatMap((image) => {
      const url = safeImageUrl(image.url);
      return url && image.mimeType.startsWith(IMAGE_MIME_PREFIX) ? [{ url, name: image.name, mimeType: image.mimeType }] : [];
    }),
    link: linkOrNull(project.link),
    completedAt: toIsoOrNull(project.completedAt),
    category: project.category ? taxonomy.category(toId(project.category)) : null,
    skills: taxonomy.skills(project.skills.map((skill) => toId(skill))),
  }));
}

type ProfileRestriction = PublicFreelancerProfileDTO["restriction"];

/**
 * Why members other than the freelancer and admins cannot see a profile:
 * an account that is not active (or deleted), a PRIVATE profile, or demo
 * data while demo mode is off. Null when the profile is visible.
 */
export function profileRestriction(
  account: { status: string; deletedAt?: Date | null },
  profile: { visibility: string },
  isDemo: boolean,
  demoMode: boolean,
): ProfileRestriction {
  if (account.deletedAt || account.status !== "ACTIVE") return "INACTIVE";
  if (profile.visibility === "PRIVATE") return "PRIVATE";
  if (isDemo && !demoMode) return "DEMO_HIDDEN";
  return null;
}

/** The freelancer for `username` and the viewer's access, or null when there is none or it is hidden from the viewer. */
async function findVisibleFreelancer(username: string, viewer: Viewer | null) {
  const normalized = username.trim().toLowerCase();
  if (!isValidUsernameFormat(normalized)) return null;
  await connectDB();
  const user = await UserModel.findOne({ username: normalized })
    .select({ fullName: 1, username: 1, avatar: 1, role: 1, status: 1, deletedAt: 1, isDemo: 1, lastActiveAt: 1, createdAt: 1 })
    .lean();
  if (!user || user.role !== "FREELANCER" || !user.username) return null;
  const [profile, { demoMode }] = await Promise.all([
    FreelancerProfileModel.findOne({ user: user._id }).lean(),
    getDemoVisibility(),
  ]);
  if (!profile) return null;

  const userId = user._id.toHexString();
  const isOwner = viewer?.id === userId;
  const isDemo = profile.isDemo === true || user.isDemo === true;
  const restriction = profileRestriction(user, profile, isDemo, demoMode);
  if (restriction && !isOwner && !isAdminRole(viewer?.role)) return null;
  return { user: { ...user, username: user.username }, profile, userId, isOwner, isDemo, restriction };
}

/** Name and headline for page metadata, with the same visibility rules (no portfolio or reviews loaded). */
export async function getPublicFreelancerSummary(
  username: string,
  viewer: Viewer | null,
): Promise<{ fullName: string; headline: string } | null> {
  const found = await findVisibleFreelancer(username, viewer);
  return found ? { fullName: found.user.fullName, headline: found.profile.headline ?? "" } : null;
}

/**
 * The public profile of the freelancer with `username`, or null when there
 * is none or the viewer may not see it. `reviewsPage` selects the page of
 * reviews (10 per page). A sample profile has no `lastActive`: the seed
 * invented that activity (§17).
 */
export async function getPublicFreelancerProfile(
  username: string,
  viewer: Viewer | null,
  options: { reviewsPage?: number } = {},
): Promise<PublicFreelancerProfileDTO | null> {
  const found = await findVisibleFreelancer(username, viewer);
  if (!found) return null;
  const { user, profile, userId, isOwner, isDemo, restriction } = found;

  const [taxonomy, portfolio, reviews] = await Promise.all([
    taxonomyLookup(
      profile.primaryCategory ? [toId(profile.primaryCategory)] : [],
      profile.skills.map((skill) => toId(skill)),
    ),
    listPortfolio(user._id),
    listFreelancerReviews(user._id, { page: options.reviewsPage ?? 1, pageSize: PROFILE_REVIEWS_PAGE_SIZE }),
  ]);
  const memberSince = toIso(user.createdAt);

  return {
    user: {
      id: userId,
      username: user.username,
      fullName: user.fullName,
      avatarUrl: safeImageUrl(user.avatar),
      memberSince,
    },
    profile: {
      headline: profile.headline ?? "",
      bio: profile.bio ?? "",
      hourlyRate: profile.hourlyRate ?? 0,
      currency: "INR",
      experienceLevel: profile.experienceLevel ?? null,
      yearsExperience: profile.yearsExperience ?? 0,
      availability: profile.availability,
      location: { city: textOrNull(profile.location?.city), country: textOrNull(profile.location?.country) },
      category: profile.primaryCategory ? taxonomy.category(toId(profile.primaryCategory)) : null,
      skills: taxonomy.skills(profile.skills.map((skill) => toId(skill))),
      languages: (profile.languages ?? []).map((language) => ({ name: language.name, proficiency: language.proficiency })),
      education: (profile.education ?? []).map((entry) => ({
        school: entry.school,
        degree: textOrNull(entry.degree),
        from: entry.from ?? null,
        to: entry.to ?? null,
      })),
      certifications: (profile.certifications ?? []).map((entry) => ({
        name: entry.name,
        issuer: textOrNull(entry.issuer),
        year: entry.year ?? null,
      })),
      links: {
        website: linkOrNull(profile.links?.website),
        github: linkOrNull(profile.links?.github),
        linkedin: linkOrNull(profile.links?.linkedin),
        portfolio: linkOrNull(profile.links?.portfolio),
      },
    },
    portfolio,
    reviews,
    stats: {
      ratingAvg: profile.ratingAvg ?? 0,
      ratingCount: profile.ratingCount ?? 0,
      jobsCompleted: profile.jobsCompleted ?? 0,
      memberSince,
      lastActive: isDemo ? null : lastActiveBucket(user.lastActiveAt),
    },
    isDemo,
    isOwner,
    restriction,
  };
}
