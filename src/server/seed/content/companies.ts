import "server-only";
import type { CompanySize } from "@/lib/domain/enums";

/**
 * Invented client companies: coined names that do not belong to real
 * businesses, an industry, and the kinds of work each industry hires for
 * (category slugs from the platform taxonomy).
 */

export interface IndustryProfile {
  name: string;
  /** Category slugs this industry hires for, most frequent first. */
  categories: readonly string[];
  /** Nouns for the company name ("Logistics", "Foods"). */
  nameNouns: readonly string[];
  /** One or two sentences about what such a company does ({place} is the city or country). */
  descriptions: readonly string[];
}

export const INDUSTRIES: readonly IndustryProfile[] = [
  {
    name: "Software and SaaS",
    categories: ["web-development", "cloud-and-devops", "software-testing-and-qa", "design-and-creative", "product-and-project-management", "ai-and-machine-learning"],
    nameNouns: ["Software", "Labs", "Systems", "Cloud", "Technologies"],
    descriptions: [
      "We build subscription software for small finance teams and ship updates every two weeks.",
      "We make a scheduling and billing platform for clinics and wellness studios in {place}.",
      "Our product helps field sales teams plan visits, log orders and track targets from their phones.",
    ],
  },
  {
    name: "E-commerce and retail",
    categories: ["web-development", "sales-and-marketing", "design-and-creative", "admin-and-customer-support", "writing-and-content", "data-science-and-analytics"],
    nameNouns: ["Retail", "Store", "Goods", "Market", "Supply"],
    descriptions: [
      "We sell handmade home goods online and ship across {country} from our workshop in {place}.",
      "We run a direct-to-consumer brand of everyday cotton clothing with a growing repeat customer base.",
      "We operate an online store for specialty coffee and brewing gear, with a small team in {place}.",
    ],
  },
  {
    name: "Education technology",
    categories: ["teaching-and-tutoring", "video-and-animation", "writing-and-content", "web-development", "mobile-app-development", "design-and-creative"],
    nameNouns: ["Learning", "Academy", "Classroom", "Education", "Tutors"],
    descriptions: [
      "We run live online classes for school students preparing for board exams.",
      "We build short, practical courses for working professionals who want to change careers.",
      "We help colleges in {place} run blended courses with recorded lectures and weekly assessments.",
    ],
  },
  {
    name: "Healthcare",
    categories: ["mobile-app-development", "data-science-and-analytics", "writing-and-content", "legal", "it-support-and-cybersecurity", "admin-and-customer-support"],
    nameNouns: ["Health", "Care", "Clinics", "Diagnostics", "Wellness"],
    descriptions: [
      "We run a network of neighbourhood diagnostic centres and want patients to book and get reports online.",
      "We operate physiotherapy clinics in {place} and are moving appointments and records to a single system.",
      "We build tools that help small hospitals manage beds, staff rosters and pharmacy stock.",
    ],
  },
  {
    name: "Financial services",
    categories: ["finance-and-accounting", "data-science-and-analytics", "web-development", "legal", "it-support-and-cybersecurity", "writing-and-content"],
    nameNouns: ["Capital", "Finance", "Advisors", "Wealth", "Ledger"],
    descriptions: [
      "We are a fee-only advisory firm that helps salaried families plan investments and taxes.",
      "We provide working-capital loans to small manufacturers and need sharper reporting as we grow.",
      "We help freelancers and small businesses in {place} file returns and keep their books in order.",
    ],
  },
  {
    name: "Logistics and transport",
    categories: ["data-science-and-analytics", "mobile-app-development", "web-development", "cloud-and-devops", "admin-and-customer-support", "product-and-project-management"],
    nameNouns: ["Logistics", "Freight", "Movers", "Fleet", "Express"],
    descriptions: [
      "We run same-day deliveries for neighbourhood stores in {place} and nearby towns.",
      "We manage warehousing and last-mile delivery for online sellers around {place}.",
      "We operate a fleet of refrigerated trucks for dairy and fresh produce suppliers.",
    ],
  },
  {
    name: "Real estate and construction",
    categories: ["engineering-and-architecture", "design-and-creative", "sales-and-marketing", "video-and-animation", "legal", "writing-and-content"],
    nameNouns: ["Realty", "Builders", "Spaces", "Homes", "Estates"],
    descriptions: [
      "We develop mid-size residential projects in {place} and sell most units before completion.",
      "We design and fit out offices and retail spaces for growing companies.",
      "We manage rental apartments for owners who live abroad.",
    ],
  },
  {
    name: "Hospitality and travel",
    categories: ["sales-and-marketing", "design-and-creative", "writing-and-content", "video-and-animation", "translation-and-localisation", "web-development"],
    nameNouns: ["Stays", "Travel", "Journeys", "Hospitality", "Retreats"],
    descriptions: [
      "We run boutique homestays in the hills and sell most nights through our own website.",
      "We organise small-group cultural tours for international travellers visiting {country}.",
      "We operate a café and bakery chain in {place} with a busy catering business.",
    ],
  },
  {
    name: "Media and publishing",
    categories: ["writing-and-content", "video-and-animation", "music-and-audio", "design-and-creative", "sales-and-marketing", "translation-and-localisation"],
    nameNouns: ["Media", "Press", "Studios", "Publishing", "Stories"],
    descriptions: [
      "We publish a weekly newsletter and podcast about personal finance in plain language.",
      "We produce documentary-style video series for brands and cultural organisations.",
      "We are an independent publisher of regional-language fiction and non-fiction.",
    ],
  },
  {
    name: "Manufacturing",
    categories: ["engineering-and-architecture", "data-science-and-analytics", "it-support-and-cybersecurity", "finance-and-accounting", "sales-and-marketing", "hr-and-recruiting"],
    nameNouns: ["Industries", "Manufacturing", "Engineering", "Components", "Works"],
    descriptions: [
      "We make precision machined parts for automotive and pump manufacturers in {place}.",
      "We manufacture solar water heaters and sell through a network of dealers.",
      "We produce packaging for food brands and are modernising our plant and planning.",
    ],
  },
  {
    name: "Marketing agency",
    categories: ["sales-and-marketing", "design-and-creative", "writing-and-content", "video-and-animation", "web-development", "data-science-and-analytics"],
    nameNouns: ["Collective", "Studio", "Agency", "Creative", "Partners"],
    descriptions: [
      "We are a small performance marketing agency working with D2C brands.",
      "We run brand and content programmes for B2B technology companies.",
      "We handle social media and launches for restaurants and lifestyle brands in {place}.",
    ],
  },
  {
    name: "Non-profit",
    categories: ["writing-and-content", "data-science-and-analytics", "design-and-creative", "video-and-animation", "web-development", "translation-and-localisation"],
    nameNouns: ["Foundation", "Trust", "Initiative", "Collective", "Network"],
    descriptions: [
      "We run after-school learning centres for first-generation learners.",
      "We support women-led farmer groups with training, market access and credit.",
      "We work with city governments on cleaner public transport and safer streets.",
    ],
  },
  {
    name: "Food and beverage",
    categories: ["sales-and-marketing", "design-and-creative", "writing-and-content", "web-development", "finance-and-accounting", "video-and-animation"],
    nameNouns: ["Foods", "Kitchen", "Provisions", "Bakehouse", "Organics"],
    descriptions: [
      "We make sauces and pickles in small runs and sell them in grocery chains and online.",
      "We run cloud kitchens in {place} serving regional home-style meals.",
      "We roast and sell single-estate coffee and ship fresh roasts every week from {place}.",
    ],
  },
  {
    name: "Fitness and wellness",
    categories: ["mobile-app-development", "video-and-animation", "sales-and-marketing", "writing-and-content", "design-and-creative", "teaching-and-tutoring"],
    nameNouns: ["Fitness", "Wellbeing", "Studios", "Movement", "Health"],
    descriptions: [
      "We run yoga and strength studios and stream classes to members at home.",
      "We build a habit-tracking app for people managing diabetes through diet and exercise.",
      "We coach corporate teams on sleep, nutrition and stress through short programmes.",
    ],
  },
  {
    name: "Legal services",
    categories: ["legal", "writing-and-content", "admin-and-customer-support", "it-support-and-cybersecurity", "translation-and-localisation", "web-development"],
    nameNouns: ["Legal", "Law Partners", "Counsel", "Associates", "Chambers"],
    descriptions: [
      "We are a boutique firm advising startups on incorporation, contracts and fundraising.",
      "We handle property and family matters for clients in {place} and abroad.",
      "We provide compliance support to mid-size companies across labour and data protection law.",
    ],
  },
  {
    name: "Recruitment and staffing",
    categories: ["hr-and-recruiting", "writing-and-content", "admin-and-customer-support", "sales-and-marketing", "data-science-and-analytics", "web-development"],
    nameNouns: ["Talent", "Staffing", "Careers", "Search", "People"],
    descriptions: [
      "We place engineers and product people with funded startups.",
      "We run campus hiring programmes for manufacturing and services companies.",
      "We help small businesses in {place} hire their first managers.",
    ],
  },
  {
    name: "Renewable energy",
    categories: ["engineering-and-architecture", "data-science-and-analytics", "sales-and-marketing", "writing-and-content", "finance-and-accounting", "web-development"],
    nameNouns: ["Energy", "Solar", "Power", "Renewables", "Grid"],
    descriptions: [
      "We install rooftop solar for homes and small factories and monitor them remotely.",
      "We develop small wind and solar projects for industrial buyers.",
      "We sell energy storage systems to housing societies in {place}.",
    ],
  },
  {
    name: "Gaming and entertainment",
    categories: ["design-and-creative", "video-and-animation", "music-and-audio", "mobile-app-development", "software-testing-and-qa", "writing-and-content"],
    nameNouns: ["Games", "Interactive", "Play", "Entertainment", "Arcade"],
    descriptions: [
      "We make casual mobile puzzle games with a small, independent team.",
      "We run esports tournaments and stream them in four languages.",
      "We produce animated stories for children on video platforms.",
    ],
  },
];

/** Distinctive first parts for company names (coined, not real brands). */
export const COMPANY_NAME_STEMS: readonly string[] = [
  "Tidewell", "Brightloom", "Kestrelwick", "Saffronvale", "Copperwren", "Northgrove", "Ambermill", "Fernhollow",
  "Lotusmere", "Indigoreach", "Cedarquill", "Marigold Lane", "Pebblecrest", "Harbourlight", "Sunmesh", "Quillstone",
  "Larkspur Fields", "Dunewater", "Sablebrook", "Thistledown", "Wrenfield", "Orchidline", "Velvetpeak", "Mossgate",
  "Glintwood", "Teakhouse", "Jasmine Row", "Coralpath", "Brasswing", "Monsoonbay", "Riverkite", "Neemtree",
  "Bluejay Hill", "Silkroute", "Banyan Arc", "Peacock Lane", "Kingfisher Row", "Tamarind Hill", "Ironbark", "Saltpan",
  "Mangogrove", "Chalkline", "Willowmere", "Stonepine", "Goldfinch", "Hazelbrook", "Driftmark", "Cobaltway",
  "Emberfield", "Openfold", "Kitecraft", "Lanternly", "Palmyra Point", "Hilltrack", "Ravenmoor", "Seabright Quay",
];

export const COMPANY_SIZE_WEIGHTS: readonly (readonly [CompanySize, number])[] = [
  ["SOLO", 15],
  ["2_10", 30],
  ["11_50", 27],
  ["51_200", 16],
  ["201_1000", 8],
  ["1000_PLUS", 4],
];

/** Budget multiplier by company size (bigger companies post bigger jobs). */
export const COMPANY_SIZE_BUDGET_FACTOR: Record<CompanySize, number> = {
  SOLO: 0.7,
  "2_10": 0.85,
  "11_50": 1,
  "51_200": 1.15,
  "201_1000": 1.3,
  "1000_PLUS": 1.45,
};

/** Closing sentences for client descriptions. */
export const CLIENT_DESCRIPTION_CLOSERS: readonly string[] = [
  "We work with freelancers for focused projects and like clear weekly updates.",
  "Most of our freelance work is remote, with a short call at the start of each project.",
  "We prefer written briefs, shared documents and honest estimates.",
  "We often go back to freelancers who did good work for us before.",
  "We pay on time and give quick feedback on drafts.",
];

/** The same closing lines for a person hiring for themselves (SOLO), who writes "I", not "we". */
export const SOLO_DESCRIPTION_CLOSERS: readonly string[] = [
  "I work with freelancers on focused projects and like a short written update each week.",
  "Most of my freelance work is remote, with a short call at the start of each project.",
  "I prefer written briefs, shared documents and honest estimates.",
  "I often go back to freelancers who did good work for me before.",
  "I pay on time and give quick feedback on drafts.",
];

/** How SOLO clients describe themselves. */
export const SOLO_DESCRIPTIONS: readonly string[] = [
  "Independent consultant hiring help for client projects and my own small products.",
  "Founder of an early-stage side project, looking for reliable freelancers to build the first version.",
  "I run a small online business on my own and hire freelancers for design, content and setup work.",
  "Self-employed professional who outsources specialist work a few times a year.",
];
