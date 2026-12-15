import "server-only";
import type { CategoryContent } from "./catalog";
import {
  ADMIN_AND_CUSTOMER_SUPPORT,
  ENGINEERING_AND_ARCHITECTURE,
  FINANCE_AND_ACCOUNTING,
  HR_AND_RECRUITING,
  LEGAL,
  PRODUCT_AND_PROJECT_MANAGEMENT,
  SALES_AND_MARKETING,
  TEACHING_AND_TUTORING,
} from "./categories-business";
import {
  DESIGN_AND_CREATIVE,
  MUSIC_AND_AUDIO,
  TRANSLATION_AND_LOCALISATION,
  VIDEO_AND_ANIMATION,
  WRITING_AND_CONTENT,
} from "./categories-creative";
import {
  AI_AND_MACHINE_LEARNING,
  CLOUD_AND_DEVOPS,
  DATA_SCIENCE_AND_ANALYTICS,
  IT_SUPPORT_AND_CYBERSECURITY,
  MOBILE_APP_DEVELOPMENT,
  SOFTWARE_TESTING_AND_QA,
  WEB_DEVELOPMENT,
} from "./categories-tech";

/**
 * The demo writing per taxonomy category, how common each category is, and
 * a plain fallback for categories an admin added after the catalogue was
 * written (built from the category's own name and skills).
 */

export type { CategoryContent, JobTemplate, PortfolioTemplate } from "./catalog";
export { ROLE_SKILLS, TOOL_SKILLS } from "./role-skills";

const ALL_CONTENT: readonly CategoryContent[] = [
  WEB_DEVELOPMENT,
  MOBILE_APP_DEVELOPMENT,
  AI_AND_MACHINE_LEARNING,
  DATA_SCIENCE_AND_ANALYTICS,
  CLOUD_AND_DEVOPS,
  IT_SUPPORT_AND_CYBERSECURITY,
  SOFTWARE_TESTING_AND_QA,
  DESIGN_AND_CREATIVE,
  VIDEO_AND_ANIMATION,
  MUSIC_AND_AUDIO,
  WRITING_AND_CONTENT,
  TRANSLATION_AND_LOCALISATION,
  SALES_AND_MARKETING,
  ADMIN_AND_CUSTOMER_SUPPORT,
  FINANCE_AND_ACCOUNTING,
  LEGAL,
  ENGINEERING_AND_ARCHITECTURE,
  PRODUCT_AND_PROJECT_MANAGEMENT,
  HR_AND_RECRUITING,
  TEACHING_AND_TUTORING,
];

export const CATEGORY_CONTENT: ReadonlyMap<string, CategoryContent> = new Map(
  ALL_CONTENT.map((content) => [content.slug, content]),
);

/** Relative share of demo freelancers and jobs per category slug. */
const CATEGORY_WEIGHTS: Readonly<Record<string, number>> = {
  "web-development": 14,
  "mobile-app-development": 7,
  "ai-and-machine-learning": 6,
  "data-science-and-analytics": 6,
  "cloud-and-devops": 5,
  "it-support-and-cybersecurity": 4,
  "software-testing-and-qa": 4,
  "design-and-creative": 10,
  "video-and-animation": 6,
  "music-and-audio": 3,
  "writing-and-content": 9,
  "translation-and-localisation": 4,
  "sales-and-marketing": 7,
  "admin-and-customer-support": 5,
  "finance-and-accounting": 4,
  legal: 2,
  "engineering-and-architecture": 3,
  "product-and-project-management": 3,
  "hr-and-recruiting": 2,
  "teaching-and-tutoring": 4,
};

/** Weight of a category the catalogue does not know (added by an admin). */
const UNKNOWN_CATEGORY_WEIGHT = 2;

export function categoryWeight(slug: string): number {
  return CATEGORY_WEIGHTS[slug] ?? UNKNOWN_CATEGORY_WEIGHT;
}

/** First words of catalogue roles that are names and keep their capital mid-sentence. */
/**
 * First words of names that keep their capital mid-sentence: products,
 * platforms, languages and methods ("React Native developer", "Adobe
 * Photoshop", "Hindi to English translation", "Scrum").
 */
const NAME_WORDS: ReadonlySet<string> = new Set([
  "Ableton",
  "Active",
  "Adobe",
  "Agile",
  "Amazon",
  "Android",
  "Angular",
  "Ansible",
  "Apache",
  "Appium",
  "Arabic",
  "Arduino",
  "Asana",
  "Bengali",
  "Blender",
  "Canva",
  "Confluence",
  "Cypress",
  "Dart",
  "Django",
  "Docker",
  "English",
  "Expo",
  "Figma",
  "Final",
  "Firebase",
  "Flutter",
  "French",
  "Freshdesk",
  "Fusion",
  "German",
  "Go",
  "Google",
  "Gujarati",
  "Hindi",
  "Hugging",
  "Instagram",
  "Ionic",
  "Japanese",
  "Jenkins",
  "Jetpack",
  "Jira",
  "Kanban",
  "Kannada",
  "Kotlin",
  "Kubernetes",
  "Laravel",
  "Linux",
  "Logic",
  "Looker",
  "Malayalam",
  "Marathi",
  "Meta",
  "Microsoft",
  "Moodle",
  "Next.js",
  "Nginx",
  "Node.js",
  "Notion",
  "Pandas",
  "Playwright",
  "Postman",
  "Power",
  "Punjabi",
  "Python",
  "Raspberry",
  "React",
  "Redis",
  "Revit",
  "Ruby",
  "Salesforce",
  "Scrum",
  "Selenium",
  "Shopify",
  "Snowflake",
  "Spanish",
  "Spring",
  "Swift",
  "Tableau",
  "Tailwind",
  "Tally",
  "Tamil",
  "Telugu",
  "Terraform",
  "Urdu",
  "Vue.js",
  "Wi",
  "Xero",
  "Zendesk",
  "Zoho",
]);

/**
 * Lowercases the first letter for use mid-sentence, unless the first word is
 * an acronym, has a capital inside it or is a name ("AI and…", "DevOps
 * engineer", "Flutter developer" and "Adobe Photoshop" stay; "Web developer"
 * and "Endpoint management" do not).
 */
export function lowerFirst(text: string): string {
  if (text.length < 2) return text.toLowerCase();
  const first = text.split(/[\s/-]/, 1)[0] ?? text;
  if (first.slice(1) !== first.slice(1).toLowerCase() || NAME_WORDS.has(first)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * Writing for a category without catalogue content. `skillSlugs` are the
 * category's active skills (at least one), most useful first.
 */
export function genericCategoryContent(category: { slug: string; name: string }, skillSlugs: readonly string[]): CategoryContent {
  const area = lowerFirst(category.name);
  const primary = skillSlugs.slice(0, 6);
  const secondary = skillSlugs.slice(0, 4);
  return {
    slug: category.slug,
    roles: [`${category.name} specialist`, `${category.name} consultant`, `Freelance ${area} professional`],
    headlines: [
      "{role} focused on {s1} and {s2}",
      "{role}: {s1}, {s2} and {s3}",
      "Experienced {role} for {s1} projects",
      "{role} | {s1} and {s3}",
      "{role} helping small teams with {s1}",
      "{role} for {s1} and {s2}, delivered in clear stages",
    ],
    bioOpeners: [
      "I'm a {role} based in {city} with {years} of experience.",
      "I'm a {role}. For {years} I have helped businesses with {s1} and {s2}.",
    ],
    bioWork: [
      "Most of my recent work involves {s1}, {s2} and {s3} for small and mid-size companies.",
      "I work with {s1} and {s2}, and I agree on clear milestones before starting.",
    ],
    rates: { ENTRY: [300, 650], INTERMEDIATE: [650, 1500], EXPERT: [1500, 3200] },
    certifications: [],
    degrees: ["Bachelor's degree", "Master's degree", "Postgraduate diploma"],
    related: [],
    jobs: [
      {
        titles: [
          `${category.name} specialist for a short project`,
          `Help with ${area}: an ongoing piece of work`,
          `Freelancer for ${area} work, starting soon`,
          `${category.name} help for a small team`,
          `${category.name} freelancer for a clearly scoped project`,
          `${category.name} work in stages with clear milestones`,
        ],
        summaries: [
          `We need an experienced freelancer for ${area} work. The brief and examples are ready, and we would like to start within two weeks.`,
          `We are a small team looking for help with ${area}. We want someone who can plan the work, deliver in stages and explain their choices.`,
        ],
        scope: ["Review our brief and current materials", "Agree on a plan and milestones", "Deliver the work in reviewable stages", "Hand over files and notes"],
        deliverables: ["The agreed deliverables", "Handover notes"],
        requirements: [`Relevant ${area} work you can show`, "Clear written communication"],
        skills: primary,
        budgetType: "EITHER",
        fixed: [15000, 60000],
        hourly: [400, 1200],
        durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
        milestones: ["Plan and first draft", "Final delivery"],
        deliverableNoun: "the first draft",
        projectNoun: `the ${area} work`,
      },
    ],
    portfolio: [
      {
        title: `${category.name} project`,
        titles: [`${category.name} work for {client}`, `${category.name} support for {client}`, `${category.name} brief, delivered in stages`],
        description: `${category.name} work for {client}, delivered in stages with a handover at the end.`,
        skills: secondary,
      },
    ],
    clientQuestions: ["How would you approach the first week?", "What do you need from us to start?"],
    freelancerAnswers: [
      "I would review everything you have, agree on priorities with you on a short call and share a written plan.",
      "Access to your current materials, a contact for questions and about thirty minutes for a kickoff call.",
    ],
    progressNotes: [
      "The plan is ready for your review.",
      "The first draft is in the shared folder.",
      "I've made the changes from your notes. Let me know if anything else needs work.",
    ],
  };
}
