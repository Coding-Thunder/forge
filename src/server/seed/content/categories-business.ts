import "server-only";
import type { CategoryContent } from "./catalog";

/** Demo writing for marketing, operations, finance, legal, engineering, product, HR and teaching. */

export const SALES_AND_MARKETING: CategoryContent = {
  slug: "sales-and-marketing",
  roles: ["Performance marketer", "SEO specialist", "Digital marketing consultant", "Growth marketer"],
  headlines: [
    "{role}: {s1}, {s2} and honest reporting",
    "{role} helping D2C brands grow with {s1}",
    "{role} for search, paid social and email",
    "{role} who ties marketing spend to real sales",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience running campaigns for D2C and B2B brands.",
    "I'm a {role}. For {years} I have helped businesses find the channels that bring paying customers, not just clicks.",
    "I'm a {role} from {city}, working with founders and small marketing teams.",
  ],
  bioWork: [
    "Recent work includes {s1} for a skincare brand, {s2} for a B2B software company and an email programme that brought back lapsed customers.",
    "I work across {s1}, {s2} and {s3}. Every engagement starts with tracking we can trust, because most wasted budgets come from measuring the wrong thing.",
    "I report weekly in plain language: what we spent, what it brought in, what I would change next.",
  ],
  rates: { ENTRY: [350, 750], INTERMEDIATE: [750, 1800], EXPERT: [1800, 4000] },
  certifications: [
    { name: "Google Ads Search Certification", issuer: "Google" },
    { name: "Meta Certified Media Buying Professional", issuer: "Meta" },
    { name: "HubSpot Inbound Marketing Certification", issuer: "HubSpot Academy" },
    { name: "Google Analytics Certification", issuer: "Google" },
  ],
  degrees: ["MBA in Marketing", "BBA", "Bachelor of Mass Media", "PG Diploma in Digital Marketing", "B.Com"],
  related: ["writing-and-content", "design-and-creative", "data-science-and-analytics"],
  jobs: [
    {
      titles: [
        "Performance marketer to run Meta and Google Ads for our D2C brand",
        "Paid ads specialist for an online store",
        "Run and optimise our Google and Meta ad campaigns",
      ],
      summaries: [
        "We sell home and kitchen products online and spend on Meta and Google Ads every month. Results have been flat for three months. We want a performance marketer to take over the accounts, fix tracking and improve return on spend.",
        "Our ads are run by our founder in spare time. We want an experienced marketer to restructure the campaigns, test creatives properly and report weekly.",
      ],
      scope: ["Audit current campaigns and tracking", "Restructure campaigns and audiences", "Plan and run creative tests", "Weekly reporting on spend and sales", "Monthly planning call"],
      deliverables: ["Audit with recommendations", "Restructured accounts", "Weekly reports", "Monthly summary"],
      requirements: ["Managed D2C ad budgets with results you can explain", "Strong with conversion tracking", "Clear reporting"],
      skills: ["meta-ads", "google-ads", "performance-marketing", "e-commerce-marketing", "google-analytics"],
      budgetType: "HOURLY",
      hourly: [700, 1800],
      durations: ["THREE_TO_SIX_MONTHS", "MORE_THAN_SIX_MONTHS"],
      milestones: ["Audit and restructure", "First month of optimisation", "Second month of optimisation"],
      deliverableNoun: "the weekly report",
    },
    {
      titles: [
        "SEO specialist to grow organic traffic to our blog and product pages",
        "SEO audit and content plan for our website",
      ],
      summaries: [
        "Our website gets most of its traffic from a handful of old blog posts. We want a technical SEO audit, a content plan and help with on-page fixes for our product pages.",
      ],
      scope: ["Technical SEO audit", "Keyword research for our product categories", "Content plan for six months", "On-page fixes with our developer"],
      deliverables: ["Audit report", "Keyword map", "Content calendar"],
      requirements: ["SEO case studies you can walk us through", "Comfortable working with developers"],
      skills: ["seo", "content-marketing", "google-analytics", "market-research"],
      budgetType: "FIXED",
      fixed: [30000, 90000],
      durations: ["ONE_TO_THREE_MONTHS", "LESS_THAN_1_MONTH"],
      milestones: ["Technical audit", "Keyword research and content plan", "On-page fixes"],
      deliverableNoun: "the audit report",
    },
    {
      titles: [
        "Email marketing specialist to set up automated flows",
        "Set up welcome, cart and win-back email flows",
      ],
      summaries: [
        "We collect emails at checkout but send only occasional newsletters. We want automated flows for welcome, abandoned cart, post-purchase and win-back, written and designed to match our brand.",
      ],
      scope: ["Map the customer journey", "Write and design four flows", "Set up segments", "Test and launch"],
      deliverables: ["Live flows", "Copy doc", "Performance review after one month"],
      requirements: ["Experience with email platforms for online stores", "Strong copywriting"],
      skills: ["email-marketing", "copywriting", "e-commerce-marketing", "hubspot"],
      budgetType: "FIXED",
      fixed: [25000, 70000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Journey map and copy", "Design, setup and launch"],
      deliverableNoun: "the email flows",
    },
    {
      titles: [
        "LinkedIn lead generation for a B2B services company",
        "B2B outreach and lead generation specialist",
      ],
      summaries: [
        "We sell accounting software to small manufacturers. We want a structured outreach programme on LinkedIn and email to book qualified demos for our sales team.",
      ],
      scope: ["Define the ideal customer profile", "Build prospect lists", "Write outreach sequences", "Book demos and track results in our CRM"],
      deliverables: ["Prospect lists", "Sequences", "Weekly pipeline report"],
      requirements: ["B2B outreach experience", "Comfortable with Salesforce or HubSpot"],
      skills: ["lead-generation", "linkedin-marketing", "sales-outreach", "salesforce"],
      budgetType: "HOURLY",
      hourly: [500, 1200],
      durations: ["THREE_TO_SIX_MONTHS"],
      milestones: ["Profile and lists", "First month of outreach", "Second month of outreach"],
      deliverableNoun: "the pipeline report",
    },
  ],
  portfolio: [
    {
      title: "Paid social turnaround",
      description: "Took over {client}'s Meta and Google Ads, rebuilt tracking and restructured campaigns. Return on spend improved steadily over three months of weekly tests.",
      skills: ["meta-ads", "google-ads", "performance-marketing"],
    },
    {
      title: "SEO audit and content plan",
      description: "Technical SEO audit and six-month content plan for {client}, with product page fixes done together with their developer.",
      skills: ["seo", "content-marketing"],
    },
    {
      title: "Lifecycle email flows",
      description: "Welcome, cart, post-purchase and win-back flows for {client}, written and designed to match the brand.",
      skills: ["email-marketing", "copywriting"],
    },
    {
      title: "B2B outreach programme",
      description: "LinkedIn and email outreach for {client} with a clear ideal customer profile and CRM tracking from first message to demo.",
      skills: ["lead-generation", "linkedin-marketing", "sales-outreach"],
    },
  ],
  clientQuestions: [
    "What would you change first in our ad accounts?",
    "How do you report results?",
    "What budget would you recommend for testing?",
  ],
  freelancerAnswers: [
    "Tracking. From what you described, purchases are being counted twice, so the numbers you optimise against are wrong. That comes before any campaign change.",
    "A short weekly report: spend, sales, cost per sale and what I tested, plus a monthly call to plan the next month.",
    "Keep your current spend for the first month while we fix tracking and test creatives. Scale only what proves itself.",
  ],
  progressNotes: [
    "Audit is done. The main issue is duplicate purchase events; I've shared the fix with your developer.",
    "New campaign structure is live. Spend is steady while the algorithms learn.",
    "This week's report is in the shared folder. Two new creatives beat the old ones; I'm moving budget to them.",
    "Content plan is ready, with the first three topics briefed.",
  ],
};

export const ADMIN_AND_CUSTOMER_SUPPORT: CategoryContent = {
  slug: "admin-and-customer-support",
  roles: ["Virtual assistant", "Customer support specialist", "Executive assistant", "Operations assistant"],
  headlines: [
    "{role}: {s1}, {s2} and organised follow-through",
    "Dependable {role} for founders and small teams",
    "{role} for customer support on email, chat and phone",
    "{role} who keeps inboxes, calendars and orders under control",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience supporting founders, online stores and service businesses.",
    "I'm a {role}. For {years} I have handled the everyday tasks that take up a busy person's week.",
    "I'm a {role} from {city}, known for being reliable, quick to reply and careful with details.",
  ],
  bioWork: [
    "I currently handle {s1} and {s2} for two clients, including customer emails, order issues and weekly reports.",
    "I work with {s1}, {s2} and {s3}. I write things down, set up simple checklists and make sure nothing falls through the cracks.",
    "Customers tell my clients they appreciate quick, polite and specific answers. That is the standard I keep.",
  ],
  rates: { ENTRY: [200, 400], INTERMEDIATE: [400, 800], EXPERT: [800, 1600] },
  certifications: [
    { name: "Zendesk Support Administrator", issuer: "Zendesk" },
    { name: "Microsoft Office Specialist", issuer: "Microsoft" },
    { name: "Freshdesk Certified Agent", issuer: "Freshworks" },
  ],
  degrees: ["B.Com", "B.A. in English", "BBA", "Diploma in Office Administration"],
  related: ["sales-and-marketing", "writing-and-content"],
  jobs: [
    {
      titles: [
        "Customer support executive for our online store (email and chat)",
        "Part-time customer support for an online store",
      ],
      summaries: [
        "We get 40 to 60 customer messages a day about orders, returns and product questions. We need a friendly, accurate support person on email and chat during Indian business hours.",
      ],
      scope: ["Answer email and chat within our response targets", "Process returns and refunds in our store admin", "Update order status with our courier", "Log common issues for the team"],
      deliverables: ["Daily handling of the support queue", "Weekly summary of common issues"],
      requirements: ["Customer support experience", "Excellent written English; Hindi a plus", "Comfortable with Freshdesk or Zendesk"],
      skills: ["customer-support", "email-support", "live-chat-support", "freshdesk", "e-commerce-order-management"],
      budgetType: "HOURLY",
      hourly: [200, 450],
      durations: ["MORE_THAN_SIX_MONTHS", "THREE_TO_SIX_MONTHS"],
      milestones: ["First month", "Second month", "Third month"],
      deliverableNoun: "the weekly summary",
    },
    {
      titles: [
        "Virtual assistant for a busy founder",
        "Executive assistant: inbox, calendar and travel",
      ],
      summaries: [
        "I run a growing consultancy and spend too much time on email and scheduling. I need an organised assistant for about 15 hours a week.",
      ],
      scope: ["Manage my inbox and flag what needs me", "Schedule meetings across time zones", "Book travel", "Prepare simple documents and follow-ups"],
      deliverables: ["Clean inbox daily", "Weekly calendar review"],
      requirements: ["Previous assistant experience", "Discreet and organised", "Strong written English"],
      skills: ["executive-assistance", "inbox-management", "calendar-management", "virtual-assistance"],
      budgetType: "HOURLY",
      hourly: [300, 700],
      durations: ["MORE_THAN_SIX_MONTHS"],
      milestones: ["First month", "Second month", "Third month"],
      deliverableNoun: "the weekly review",
    },
    {
      titles: [
        "Upload 500 products to our marketplace listings",
        "Product listing and data entry for Amazon and Flipkart",
      ],
      summaries: [
        "We are listing our catalogue on two marketplaces. We need someone careful to create 500 listings from our spreadsheet and photos, following each marketplace's rules.",
      ],
      scope: ["Create listings from our product sheet", "Upload and order images", "Fill attributes correctly", "Fix rejected listings"],
      deliverables: ["Live listings", "Error log"],
      requirements: ["Marketplace listing experience", "Accuracy with data"],
      skills: ["marketplace-product-listings", "data-entry", "microsoft-excel"],
      budgetType: "FIXED",
      fixed: [10000, 30000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["First 250 listings", "Remaining listings and fixes"],
      deliverableNoun: "the first batch of listings",
    },
  ],
  portfolio: [
    {
      title: "Online store support desk",
      description: "Handled email and chat support for {client}, set up saved replies and a weekly report of common issues that led to two product page fixes.",
      skills: ["customer-support", "email-support", "live-chat-support"],
    },
    {
      title: "Founder support",
      description: "Inbox, calendar and travel management for {client}'s founder across three time zones.",
      skills: ["executive-assistance", "calendar-management", "inbox-management"],
    },
    {
      title: "Marketplace catalogue setup",
      description: "Created and maintained 600 marketplace listings for {client}, with an error log for rejected listings.",
      skills: ["marketplace-product-listings", "data-entry"],
    },
  ],
  clientQuestions: [
    "What hours can you cover?",
    "How would you handle an angry customer whose order is late?",
    "Have you used Freshdesk before?",
  ],
  freelancerAnswers: [
    "10 a.m. to 6 p.m. IST on weekdays, and I can check the queue twice on Saturdays.",
    "Apologise once, check the actual status with the courier, give a specific update and a date, and follow up before that date without being asked.",
    "Yes, for my current client. I'm comfortable with views, saved replies and tags.",
  ],
  progressNotes: [
    "Queue is clear for today. Three customers are waiting on courier updates; I'll follow up tomorrow morning.",
    "This week's summary is in the shared doc. Sizing questions are the top issue again.",
    "First 250 listings are live. Twelve were rejected for image size; fixing them now.",
    "Calendar for next week is sorted, and travel for the conference is booked.",
  ],
};

export const FINANCE_AND_ACCOUNTING: CategoryContent = {
  slug: "finance-and-accounting",
  roles: ["Accountant", "Financial analyst", "Bookkeeper", "Virtual CFO"],
  headlines: [
    "{role}: {s1}, {s2} and on-time compliance",
    "{role} for startups and small businesses",
    "{role} building financial models investors understand",
    "{role} who keeps books clean and filings on time",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience in accounting and compliance for small businesses.",
    "I'm a {role}. For {years} I have helped founders understand their numbers and stay on the right side of deadlines.",
    "I'm a {role} from {city}, working with startups, traders and professional firms.",
  ],
  bioWork: [
    "I handle {s1} and {s2} for a dozen regular clients and build {s3} for companies raising their first rounds.",
    "I work with {s1}, {s2} and {s3}. Books are reconciled monthly, so year-end is a review rather than a rescue.",
    "I explain the numbers in plain language and send reminders well before every due date.",
  ],
  rates: { ENTRY: [350, 750], INTERMEDIATE: [750, 1700], EXPERT: [1700, 4000] },
  certifications: [
    { name: "Chartered Accountant (ICAI)", issuer: "ICAI" },
    { name: "Certified Management Accountant", issuer: "Institute of Management Accountants" },
    { name: "Financial Modeling and Valuation Analyst (FMVA)", issuer: "Corporate Finance Institute" },
    { name: "Tally Certified Professional", issuer: "Tally Education" },
  ],
  degrees: ["B.Com", "M.Com", "MBA in Finance", "CA Intermediate", "B.Com (Honours)"],
  related: ["legal", "data-science-and-analytics"],
  jobs: [
    {
      titles: [
        "Accountant for monthly bookkeeping and GST returns",
        "Monthly bookkeeping, GST and TDS compliance",
        "Part-time accountant for a small trading company",
      ],
      summaries: [
        "We are a small trading company and our books are behind. We need an accountant to bring them up to date and then handle monthly bookkeeping, GST returns and TDS.",
        "We want a dependable accountant on a monthly arrangement: bookkeeping in Zoho Books, GST and TDS filings and a short monthly summary.",
      ],
      scope: ["Catch up on the last six months of entries", "Monthly bank reconciliation", "GST returns and reconciliation with supplier data", "TDS deductions and filings", "Monthly profit and loss summary"],
      deliverables: ["Up-to-date books", "Filed returns with acknowledgements", "Monthly summary"],
      requirements: ["Several small business clients", "Strong GST knowledge", "Tally or Zoho Books"],
      skills: ["bookkeeping", "gst-returns", "tds-compliance", "zoho-books", "bank-reconciliation", "tally"],
      budgetType: "EITHER",
      fixed: [15000, 45000],
      hourly: [400, 1000],
      durations: ["MORE_THAN_SIX_MONTHS", "THREE_TO_SIX_MONTHS"],
      milestones: ["Catch-up entries", "First month of compliance", "Second month of compliance"],
      deliverableNoun: "the monthly summary",
    },
    {
      titles: [
        "Financial model for our seed fundraise",
        "Build a three-year financial model for investors",
      ],
      summaries: [
        "We are raising a seed round and need a clean three-year financial model with clear assumptions, scenarios and a summary investors can follow.",
      ],
      scope: ["Review our current numbers and plans", "Build revenue and cost drivers", "Scenarios and sensitivity", "Summary dashboard"],
      deliverables: ["Model in Google Sheets or Excel", "Assumptions document", "Walkthrough call"],
      requirements: ["Startup fundraising models you can show", "Clear structure and labelling"],
      skills: ["financial-modelling", "fundraising-financials", "startup-finance", "budgeting-and-forecasting"],
      budgetType: "FIXED",
      fixed: [40000, 120000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Assumptions and structure", "Model and scenarios", "Review and walkthrough"],
      deliverableNoun: "the model",
    },
    {
      titles: [
        "Payroll processing for a 30-person team",
        "Monthly payroll and statutory compliance",
      ],
      summaries: [
        "We need someone to run monthly payroll for 30 employees, including PF, ESI, professional tax and TDS, and send payslips on time.",
      ],
      scope: ["Monthly payroll calculation", "Statutory deductions and filings", "Payslips", "Year-end forms"],
      deliverables: ["Payroll register", "Filings", "Payslips"],
      requirements: ["Payroll experience in India", "Accuracy and confidentiality"],
      skills: ["payroll-processing", "tds-compliance", "microsoft-excel"],
      budgetType: "FIXED",
      fixed: [8000, 25000],
      durations: ["MORE_THAN_SIX_MONTHS"],
      milestones: ["First payroll run", "Second payroll run", "Third payroll run"],
      deliverableNoun: "the payroll register",
    },
  ],
  portfolio: [
    {
      title: "Books catch-up and GST clean-up",
      description: "Brought {client}'s books up to date after eight months of backlog and reconciled GST with supplier data before the annual return.",
      skills: ["bookkeeping", "gst-returns", "bank-reconciliation"],
    },
    {
      title: "Seed round financial model",
      description: "Three-year model for {client}'s seed round with clear drivers, scenarios and a one-page summary used in investor meetings.",
      skills: ["financial-modelling", "fundraising-financials"],
    },
    {
      title: "Payroll setup",
      description: "Set up monthly payroll for {client} with statutory deductions, payslips and a simple checklist for every run.",
      skills: ["payroll-processing", "tds-compliance"],
    },
  ],
  clientQuestions: [
    "Our books are about six months behind. How long would the catch-up take?",
    "Which accounting software do you prefer?",
    "How do you make sure we never miss a filing date?",
  ],
  freelancerAnswers: [
    "Usually two to three weeks, depending on how complete the bank statements and invoices are. I'll send a list of what I need on day one.",
    "I work in Tally, Zoho Books and QuickBooks. If you have none yet, Zoho Books is a good fit for your size.",
    "A shared compliance calendar with reminders a week before each due date, and I send you the acknowledgement once each return is filed.",
  ],
  progressNotes: [
    "Catch-up entries are done up to September. A few supplier invoices are missing; the list is in the shared sheet.",
    "GST return for this month is filed. Acknowledgement is in the folder.",
    "First version of the model is ready with the base case. Scenarios next.",
    "Payroll for this month is calculated. Please approve by Thursday so salaries go out on time.",
  ],
};

export const LEGAL: CategoryContent = {
  slug: "legal",
  roles: ["Corporate lawyer", "Legal consultant", "IP attorney", "Contracts lawyer"],
  headlines: [
    "{role} for startups: {s1}, {s2} and practical advice",
    "{role}: {s1} and clear, readable contracts",
    "{role} helping founders protect their brand and IP",
    "{role} for privacy, compliance and commercial contracts",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience advising startups and small companies.",
    "I'm a {role}. For {years} I have drafted and reviewed agreements for technology, media and services businesses.",
    "I'm a {role} from {city}, focused on giving clear advice that founders can act on.",
  ],
  bioWork: [
    "Recent work includes {s1} for a SaaS company's customer agreements, {s2} for a consumer brand and incorporation for several early-stage startups.",
    "I work on {s1}, {s2} and {s3}. I explain the risks in plain language and suggest what is worth negotiating and what is not.",
    "I keep fees predictable with fixed quotes for well-defined work.",
  ],
  rates: { ENTRY: [600, 1200], INTERMEDIATE: [1200, 3000], EXPERT: [3000, 7000] },
  certifications: [
    { name: "Enrolled Advocate, Bar Council", issuer: "Bar Council of India" },
    { name: "Certificate in Intellectual Property Law", issuer: "WIPO Academy" },
    { name: "Certified Information Privacy Professional (CIPP/E)", issuer: "IAPP" },
  ],
  degrees: ["LL.B.", "B.A. LL.B. (Hons.)", "LL.M. in Corporate Law", "LL.M. in Intellectual Property"],
  related: ["finance-and-accounting", "writing-and-content"],
  jobs: [
    {
      titles: [
        "Lawyer to draft our SaaS terms of service and privacy policy",
        "Privacy policy and terms for our app",
      ],
      summaries: [
        "We are launching a subscription app and need terms of service and a privacy policy that fit how the product actually works and comply with Indian data protection law.",
      ],
      scope: ["Review how we collect and use data", "Draft terms of service", "Draft a privacy policy", "Explain the key points to our team"],
      deliverables: ["Final terms and policy", "Short summary of obligations"],
      requirements: ["Drafted terms and policies for apps", "Familiar with Indian data protection law"],
      skills: ["terms-and-conditions", "privacy-policies", "data-protection-compliance", "contract-drafting"],
      budgetType: "FIXED",
      fixed: [25000, 75000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Data review and first drafts", "Final documents and briefing"],
      deliverableNoun: "the first drafts",
    },
    {
      titles: [
        "Trademark search and registration for our brand",
        "File trademark applications for our brand name and logo",
      ],
      summaries: [
        "We want to register our brand name and logo as trademarks before our launch and need a search to check for conflicts first.",
      ],
      scope: ["Trademark search in the relevant classes", "Advice on risks and classes", "File applications", "Track status and respond to objections"],
      deliverables: ["Search report", "Filed applications", "Status updates"],
      requirements: ["Trademark filing experience", "Clear communication"],
      skills: ["trademark-registration", "intellectual-property-law"],
      budgetType: "FIXED",
      fixed: [10000, 35000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Search and advice", "Filing"],
      deliverableNoun: "the search report",
    },
    {
      titles: [
        "Review our vendor and customer contracts",
        "Contract review for a growing services company",
      ],
      summaries: [
        "We sign a few contracts a month with customers and vendors and want an experienced lawyer to review them, flag risks and help us create our own templates.",
      ],
      scope: ["Review incoming contracts", "Mark up risky clauses", "Create master services agreement template", "Short guide for our sales team"],
      deliverables: ["Marked-up contracts", "Templates", "Negotiation guide"],
      requirements: ["Commercial contract experience", "Fast turnaround"],
      skills: ["contract-review", "contract-drafting", "corporate-law"],
      budgetType: "HOURLY",
      hourly: [1500, 4000],
      durations: ["THREE_TO_SIX_MONTHS", "ONE_TO_THREE_MONTHS"],
      milestones: ["First month of reviews", "Templates", "Second month of reviews"],
      deliverableNoun: "the marked-up contract",
    },
  ],
  portfolio: [
    {
      title: "SaaS customer terms",
      description: "Drafted customer terms, a privacy policy and a data processing agreement for {client}, matched to how the product handles data.",
      skills: ["terms-and-conditions", "privacy-policies", "data-protection-compliance"],
    },
    {
      title: "Brand protection",
      description: "Trademark search and filings for {client}'s brand name and logo across three classes, including a response to an examination report.",
      skills: ["trademark-registration", "intellectual-property-law"],
    },
    {
      title: "Contract templates",
      description: "Master services agreement and statement of work templates for {client}, with a one-page negotiation guide for their sales team.",
      skills: ["contract-drafting", "contract-review"],
    },
  ],
  clientQuestions: [
    "Is a fixed fee possible for this?",
    "How long would the first drafts take?",
    "Will you explain the documents to our team?",
  ],
  freelancerAnswers: [
    "Yes. The scope is clear, so I can quote a fixed fee including one round of revisions.",
    "About a week after our call about how the product handles data.",
    "Yes, I'll walk your team through the key points in a 30-minute call and leave a short written summary.",
  ],
  progressNotes: [
    "First drafts are in the shared folder, with comments where I need information from you.",
    "The search is done. One similar mark exists in a related class; my note explains the risk.",
    "Applications are filed. Acknowledgements are in the folder.",
    "Marked-up contract is attached with the three clauses I would push back on.",
  ],
};

export const ENGINEERING_AND_ARCHITECTURE: CategoryContent = {
  slug: "engineering-and-architecture",
  roles: ["Mechanical design engineer", "Architect", "Interior designer", "Embedded systems engineer"],
  headlines: [
    "{role}: {s1}, {s2} and manufacturable designs",
    "{role} for residential and commercial projects ({s1})",
    "{role} turning concepts into detailed drawings",
    "{role} for prototypes, PCBs and IoT devices",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience in design and detailing.",
    "I'm a {role}. For {years} I have taken projects from sketches to drawings that contractors and factories can build from.",
    "I'm a {role} from {city}, working with builders, manufacturers and hardware startups.",
  ],
  bioWork: [
    "Recent projects include {s1} for a machine enclosure, {s2} for a residential renovation and a prototype IoT sensor.",
    "I work in {s1}, {s2} and {s3}, and I check designs against how they will actually be made and installed.",
    "My drawings are clearly labelled and dimensioned, with revision history, so there are fewer questions on site.",
  ],
  rates: { ENTRY: [400, 850], INTERMEDIATE: [850, 1900], EXPERT: [1900, 4000] },
  certifications: [
    { name: "Certified SOLIDWORKS Professional (CSWP)", issuer: "Dassault Systèmes" },
    { name: "Autodesk Certified Professional: Revit for Architectural Design", issuer: "Autodesk" },
    { name: "Council of Architecture registration", issuer: "Council of Architecture" },
  ],
  degrees: ["B.E. in Mechanical Engineering", "B.Arch", "B.Tech in Electronics", "M.Tech in Structural Engineering", "Diploma in Interior Design"],
  related: ["design-and-creative"],
  jobs: [
    {
      titles: [
        "Mechanical design engineer for a product enclosure in SolidWorks",
        "Design a sheet metal enclosure for our device",
      ],
      summaries: [
        "We are building a small industrial controller and need a sheet metal enclosure designed for manufacturing, with mounting for our PCB, ventilation and cable entry.",
      ],
      scope: ["3D model in SolidWorks", "Design for sheet metal manufacturing", "Drawings with tolerances", "Support during first samples"],
      deliverables: ["3D models", "Manufacturing drawings", "Bill of materials"],
      requirements: ["Sheet metal design experience", "SolidWorks", "Worked with fabricators before"],
      skills: ["solidworks", "mechanical-engineering", "industrial-design", "autocad"],
      budgetType: "FIXED",
      fixed: [30000, 90000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Concept and 3D model", "Drawings and BOM", "Sample review"],
      deliverableNoun: "the 3D model",
    },
    {
      titles: [
        "Interior design and 3D renders for a two-bedroom apartment",
        "Interior designer for apartment layout and renders",
      ],
      summaries: [
        "We are renovating a two-bedroom apartment and want a layout plan, material suggestions and photorealistic renders before we hire a contractor.",
      ],
      scope: ["Measure-based layout plan", "Furniture and storage plan", "Material and colour palette", "Renders of the main rooms"],
      deliverables: ["Layout drawings", "Renders", "Material list"],
      requirements: ["Residential interior portfolio", "SketchUp or 3ds Max rendering"],
      skills: ["interior-design", "3d-rendering", "sketchup", "autocad"],
      budgetType: "FIXED",
      fixed: [25000, 80000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Layout and palette", "Renders and material list"],
      deliverableNoun: "the renders",
    },
    {
      titles: [
        "Embedded engineer for an IoT sensor prototype",
        "Build a prototype soil moisture sensor with Wi-Fi",
      ],
      summaries: [
        "We want a working prototype of a battery-powered sensor that reports readings over Wi-Fi to our cloud API every 15 minutes.",
      ],
      scope: ["Select components", "Firmware for readings and upload", "Power optimisation", "Two working prototypes"],
      deliverables: ["Schematics", "Firmware source", "Prototypes"],
      requirements: ["Low-power embedded experience", "ESP32 or similar"],
      skills: ["embedded-systems", "iot-development", "pcb-design", "arduino"],
      budgetType: "FIXED",
      fixed: [40000, 120000],
      durations: ["ONE_TO_THREE_MONTHS"],
      milestones: ["Design and components", "Firmware", "Prototypes and testing"],
      deliverableNoun: "the prototype",
    },
  ],
  portfolio: [
    {
      title: "Controller enclosure",
      description: "Sheet metal enclosure for {client}'s industrial controller, designed for local fabrication with drawings and a bill of materials.",
      skills: ["solidworks", "mechanical-engineering"],
    },
    {
      title: "Apartment renovation",
      description: "Layout, material palette and renders for {client}'s apartment renovation, used to brief the contractor.",
      skills: ["interior-design", "3d-rendering", "sketchup"],
    },
    {
      title: "Wi-Fi sensor prototype",
      description: "Battery-powered sensor prototype for {client} with firmware that uploads readings every 15 minutes and sleeps in between.",
      skills: ["embedded-systems", "iot-development"],
    },
  ],
  clientQuestions: [
    "Have you worked with local fabricators before?",
    "What do you need from us to start?",
    "How many design revisions are included?",
  ],
  freelancerAnswers: [
    "Yes, most of my enclosure work is fabricated locally, so I design for the bends and tolerances they can actually hold.",
    "The PCB outline, connector positions and any constraints on size or mounting.",
    "Two rounds on the concept and one on the final drawings.",
  ],
  progressNotes: [
    "The first 3D model is ready to review in the viewer link.",
    "Drawings are done with tolerances. The fabricator confirmed they can make it as drawn.",
    "Renders of the living room and kitchen are uploaded.",
    "The prototype is running on battery and uploading readings every 15 minutes.",
  ],
};

export const PRODUCT_AND_PROJECT_MANAGEMENT: CategoryContent = {
  slug: "product-and-project-management",
  roles: ["Product manager", "Project manager", "Scrum master", "Business analyst"],
  headlines: [
    "{role}: {s1}, {s2} and calm delivery",
    "{role} who turns fuzzy ideas into clear plans",
    "{role} for startups that need structure without bureaucracy",
    "Fractional {role} for product and engineering teams",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience leading software projects.",
    "I'm a {role}. For {years} I have helped teams decide what to build, plan it and ship it.",
    "I'm a {role} from {city}, working with founders and engineering leads who need someone to own the plan.",
  ],
  bioWork: [
    "Recent work includes {s1} for a fintech launch, {s2} for an agency's delivery process and requirements for a logistics platform.",
    "I use {s1}, {s2} and {s3}, but I adapt to how your team already works rather than adding process for its own sake.",
    "I write clearly, keep stakeholders informed and make trade-offs visible early.",
  ],
  rates: { ENTRY: [500, 1000], INTERMEDIATE: [1000, 2400], EXPERT: [2400, 5000] },
  certifications: [
    { name: "Project Management Professional (PMP)", issuer: "PMI" },
    { name: "Certified ScrumMaster (CSM)", issuer: "Scrum Alliance" },
    { name: "Professional Scrum Product Owner I", issuer: "Scrum.org" },
  ],
  degrees: ["MBA", "B.Tech in Computer Science", "B.E. in Mechanical Engineering", "M.Sc. in Management"],
  related: ["web-development", "design-and-creative"],
  jobs: [
    {
      titles: [
        "Fractional product manager for our early-stage startup",
        "Part-time product manager to own our roadmap",
      ],
      summaries: [
        "We have a small engineering team and a founder who is stretched thin. We want a part-time product manager to own the roadmap, write clear specs and run the weekly planning.",
      ],
      scope: ["Talk to customers and summarise what you hear", "Maintain the roadmap", "Write specs and user stories", "Run planning and reviews"],
      deliverables: ["Roadmap", "Specs for upcoming features", "Weekly updates"],
      requirements: ["Product management experience in startups", "Strong writing", "Comfortable with engineers"],
      skills: ["product-management", "product-roadmaps", "user-stories", "product-strategy", "stakeholder-management"],
      budgetType: "HOURLY",
      hourly: [1200, 3000],
      durations: ["THREE_TO_SIX_MONTHS", "MORE_THAN_SIX_MONTHS"],
      milestones: ["First month", "Second month", "Third month"],
      deliverableNoun: "the roadmap",
    },
    {
      titles: [
        "Project manager to deliver a website and app launch",
        "Technical project manager for a three-month launch",
      ],
      summaries: [
        "We have designers, two developer agencies and a marketing team working towards one launch date. We need a project manager to keep everyone aligned and the date realistic.",
      ],
      scope: ["Build the plan and dependencies", "Weekly status across teams", "Track risks and decisions", "Run the launch checklist"],
      deliverables: ["Project plan", "Weekly status reports", "Launch checklist"],
      requirements: ["Delivered multi-team launches", "Jira and Confluence", "Calm under pressure"],
      skills: ["project-management", "technical-project-management", "jira", "risk-management"],
      budgetType: "FIXED",
      fixed: [60000, 180000],
      durations: ["ONE_TO_THREE_MONTHS"],
      milestones: ["Plan and kickoff", "Delivery tracking", "Launch and wrap-up"],
      deliverableNoun: "the project plan",
    },
    {
      titles: [
        "Business analyst to write requirements for a new platform",
        "Requirements gathering for an operations platform",
      ],
      summaries: [
        "We are replacing spreadsheets with a custom operations platform. We need a business analyst to map current processes and write requirements our developers can estimate.",
      ],
      scope: ["Interview the operations team", "Map current processes", "Write requirements and user stories", "Review estimates with developers"],
      deliverables: ["Process maps", "Requirements document", "Prioritised backlog"],
      requirements: ["Business analysis experience", "Clear writing"],
      skills: ["business-analysis", "requirements-gathering", "user-stories", "process-improvement"],
      budgetType: "FIXED",
      fixed: [40000, 110000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Interviews and process maps", "Requirements and backlog"],
      deliverableNoun: "the requirements document",
    },
  ],
  portfolio: [
    {
      title: "Fractional product management",
      description: "Owned the roadmap for {client} for six months: customer interviews, specs and weekly planning with a four-person engineering team.",
      skills: ["product-management", "product-roadmaps", "user-stories"],
    },
    {
      title: "Multi-team launch",
      description: "Coordinated design, two development agencies and marketing for {client}'s launch, with a shared plan and weekly status.",
      skills: ["project-management", "technical-project-management", "jira"],
    },
    {
      title: "Operations platform requirements",
      description: "Mapped {client}'s operations processes and wrote the requirements and backlog for a custom platform.",
      skills: ["business-analysis", "requirements-gathering"],
    },
  ],
  clientQuestions: [
    "How would you spend your first two weeks with us?",
    "Which tools do you prefer?",
    "How do you deal with a slipping deadline?",
  ],
  freelancerAnswers: [
    "Listening: customer calls, sessions with the founder and each engineer, and a review of the backlog. Then a draft roadmap for you to react to.",
    "Whatever you already use. If you have nothing, a simple Jira board and one shared document per feature.",
    "Say so early, with options: what we can cut, what we can move, and what it would take to keep the date.",
  ],
  progressNotes: [
    "Roadmap draft is ready, with the reasoning for each item.",
    "Specs for the next two features are written and reviewed with engineering.",
    "This week's status: design is on track, the payments integration is a week behind, details in the report.",
    "Requirements are done and the developers have estimated the first phase.",
  ],
};

export const HR_AND_RECRUITING: CategoryContent = {
  slug: "hr-and-recruiting",
  roles: ["Technical recruiter", "HR consultant", "Talent sourcer", "People operations specialist"],
  headlines: [
    "{role}: {s1}, {s2} and a good candidate experience",
    "{role} helping startups hire their first teams",
    "{role} for HR policies, onboarding and compliance",
    "{role} who fills roles with people who stay",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience in hiring and people operations.",
    "I'm a {role}. For {years} I have helped growing companies hire well and look after the people they hire.",
    "I'm a {role} from {city}, working with startups and mid-size companies.",
  ],
  bioWork: [
    "Recent work includes {s1} for engineering roles, {s2} for a 60-person company and an onboarding programme for a remote team.",
    "I work on {s1}, {s2} and {s3}, with clear role briefs and structured interviews so decisions are fair and fast.",
    "Candidates hear back from me quickly, whatever the outcome.",
  ],
  rates: { ENTRY: [300, 650], INTERMEDIATE: [650, 1400], EXPERT: [1400, 3000] },
  certifications: [
    { name: "SHRM Certified Professional", issuer: "SHRM" },
    { name: "LinkedIn Certified Professional – Recruiter", issuer: "LinkedIn" },
    { name: "CIPD Level 5 Certificate in People Management", issuer: "CIPD" },
  ],
  degrees: ["MBA in Human Resources", "M.A. in Psychology", "BBA", "PG Diploma in HR Management"],
  related: ["admin-and-customer-support", "legal"],
  jobs: [
    {
      titles: [
        "Technical recruiter to hire three backend engineers",
        "Recruiter for software engineering roles",
      ],
      summaries: [
        "We need to hire three backend engineers in the next two months. We want a recruiter to source candidates, run first screens and coordinate interviews with our team.",
      ],
      scope: ["Write role briefs with the hiring manager", "Source candidates", "First-round screens", "Coordinate interviews and feedback"],
      deliverables: ["Weekly pipeline report", "Shortlists with screen notes"],
      requirements: ["Hired engineers before", "Strong sourcing skills", "Good candidate communication"],
      skills: ["technical-recruiting", "talent-sourcing", "candidate-screening", "interview-coordination"],
      budgetType: "EITHER",
      fixed: [60000, 150000],
      hourly: [700, 1600],
      durations: ["ONE_TO_THREE_MONTHS"],
      milestones: ["Role briefs and sourcing", "Screens and shortlists", "Offers"],
      deliverableNoun: "the shortlist",
    },
    {
      titles: [
        "HR consultant to write policies and an employee handbook",
        "Employee handbook and HR policies for a growing company",
      ],
      summaries: [
        "We have grown to 40 people without written HR policies. We want a handbook covering leave, conduct, remote work and grievances, compliant with labour law.",
      ],
      scope: ["Review current practices", "Draft policies", "Compile the handbook", "Brief managers"],
      deliverables: ["Employee handbook", "Policy documents", "Manager briefing"],
      requirements: ["HR policy experience", "Knowledge of labour law compliance"],
      skills: ["hr-policies", "hr-consulting", "labour-law-compliance"],
      budgetType: "FIXED",
      fixed: [30000, 90000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Review and policy drafts", "Handbook and briefing"],
      deliverableNoun: "the handbook draft",
    },
    {
      titles: [
        "Design an onboarding programme for new hires",
        "Onboarding programme for a remote team",
      ],
      summaries: [
        "New joiners tell us their first weeks feel disorganised. We want a structured onboarding programme with checklists, buddy guidance and a first-month plan.",
      ],
      scope: ["Interview recent joiners", "Design the programme", "Checklists for managers", "Measure how it works"],
      deliverables: ["Onboarding playbook", "Checklists", "Feedback survey"],
      requirements: ["Designed onboarding before", "Remote team experience"],
      skills: ["employee-onboarding", "employee-engagement", "learning-and-development"],
      budgetType: "FIXED",
      fixed: [25000, 70000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Interviews and design", "Playbook and checklists"],
      deliverableNoun: "the onboarding playbook",
    },
  ],
  portfolio: [
    {
      title: "Engineering hiring sprint",
      description: "Hired four engineers for {client} in ten weeks with structured screens and quick feedback to every candidate.",
      skills: ["technical-recruiting", "talent-sourcing", "candidate-screening"],
    },
    {
      title: "Employee handbook",
      description: "Wrote HR policies and an employee handbook for {client}, reviewed for labour law compliance and briefed to managers.",
      skills: ["hr-policies", "labour-law-compliance"],
    },
    {
      title: "Remote onboarding programme",
      description: "Designed a first-month onboarding programme for {client}'s remote team, with buddy guidance and manager checklists.",
      skills: ["employee-onboarding", "learning-and-development"],
    },
  ],
  clientQuestions: [
    "Where would you source candidates for these roles?",
    "How do you keep candidates engaged during a long process?",
    "How quickly can you share the first shortlist?",
  ],
  freelancerAnswers: [
    "LinkedIn and referrals first, then communities where backend engineers are active. I'll share the search approach in the first week.",
    "Clear timelines from the start, an update every few days, and honest feedback whatever the outcome.",
    "Usually within ten working days of agreeing the role brief.",
  ],
  progressNotes: [
    "Role briefs are approved. Sourcing started this week.",
    "First shortlist of five candidates is in the shared tracker with screen notes.",
    "Policy drafts are ready for your review.",
    "Two candidates are at the final round; feedback from the panel is due Friday.",
  ],
};

export const TEACHING_AND_TUTORING: CategoryContent = {
  slug: "teaching-and-tutoring",
  roles: ["Online tutor", "Instructional designer", "Course creator", "Language trainer"],
  headlines: [
    "{role}: {s1} and {s2} with patient, clear teaching",
    "{role} helping students build real confidence",
    "{role} for e-learning courses that people finish",
    "{role} for exam preparation and spoken English",
  ],
  bioOpeners: [
    "I'm an {role} based in {city} with {years} of experience teaching students and working professionals.",
    "I'm an {role}. For {years} I have helped learners move from memorising to understanding.",
    "I'm an {role} from {city}, teaching online with interactive whiteboards and short, regular practice.",
  ],
  bioWork: [
    "I currently teach {s1} and {s2}, and I design {s3} for a training company.",
    "I work with {s1}, {s2} and {s3}. Every learner gets a plan, regular feedback and practice between sessions.",
    "Parents and managers get a short progress note every month.",
  ],
  rates: { ENTRY: [250, 550], INTERMEDIATE: [550, 1200], EXPERT: [1200, 2500] },
  certifications: [
    { name: "CELTA", issuer: "Cambridge English" },
    { name: "Certified Instructional Designer", issuer: "Association for Talent Development" },
    { name: "TEFL Certificate", issuer: "TEFL Academy" },
  ],
  degrees: ["B.Ed.", "M.Sc. in Mathematics", "M.A. in English", "B.Sc. in Physics", "M.A. in Education"],
  related: ["writing-and-content", "video-and-animation"],
  jobs: [
    {
      titles: [
        "Online maths tutor for a Class 10 student",
        "Mathematics tutor for board exam preparation",
      ],
      summaries: [
        "Our daughter is in Class 10 and struggles with algebra and geometry. We are looking for a patient online tutor for three sessions a week until the board exams.",
      ],
      scope: ["Assess current level", "Weekly lesson plan", "Three one-hour sessions a week", "Practice papers and feedback"],
      deliverables: ["Lesson plan", "Monthly progress notes"],
      requirements: ["Experience teaching the CBSE syllabus", "Patient and encouraging", "Reliable schedule"],
      skills: ["mathematics-tutoring", "online-tutoring", "lesson-planning"],
      budgetType: "HOURLY",
      hourly: [400, 900],
      durations: ["THREE_TO_SIX_MONTHS"],
      milestones: ["First month", "Second month", "Third month"],
      deliverableNoun: "the progress note",
    },
    {
      titles: [
        "Instructional designer to build an online course",
        "Turn our workshop into a self-paced e-learning course",
      ],
      summaries: [
        "We run a successful two-day workshop on customer service. We want it turned into a self-paced online course with short videos, activities and quizzes in our Moodle.",
      ],
      scope: ["Review workshop materials", "Design course structure and outcomes", "Write scripts and activities", "Build modules in Moodle"],
      deliverables: ["Course design document", "Scripts", "Published modules"],
      requirements: ["E-learning development experience", "Moodle", "Strong writing"],
      skills: ["instructional-design", "e-learning-development", "course-creation", "moodle"],
      budgetType: "FIXED",
      fixed: [50000, 140000],
      durations: ["ONE_TO_THREE_MONTHS"],
      milestones: ["Course design", "Scripts and activities", "Moodle build"],
      deliverableNoun: "the course outline",
    },
    {
      titles: [
        "Spoken English trainer for our customer support team",
        "Business English coaching for a support team",
      ],
      summaries: [
        "Our support team handles international customers on calls. We want a trainer to improve clarity, confidence and phone etiquette through weekly group sessions.",
      ],
      scope: ["Assess each team member", "Weekly group sessions", "Role-plays based on real calls", "Progress reports"],
      deliverables: ["Assessment summary", "Session plans", "Monthly progress reports"],
      requirements: ["Corporate training experience", "CELTA or similar"],
      skills: ["spoken-english", "corporate-training", "foreign-language-teaching"],
      budgetType: "HOURLY",
      hourly: [600, 1400],
      durations: ["THREE_TO_SIX_MONTHS", "ONE_TO_THREE_MONTHS"],
      milestones: ["Assessment and first month", "Second month", "Third month"],
      deliverableNoun: "the progress report",
    },
  ],
  portfolio: [
    {
      title: "Board exam preparation",
      description: "Year-long maths tutoring for {client} with weekly practice papers and monthly progress notes for parents.",
      skills: ["mathematics-tutoring", "online-tutoring"],
    },
    {
      title: "Self-paced workshop course",
      description: "Turned {client}'s in-person workshop into a self-paced Moodle course with short videos, activities and quizzes.",
      skills: ["instructional-design", "e-learning-development", "moodle"],
    },
    {
      title: "Support team communication training",
      description: "Twelve weeks of spoken English sessions for {client}'s support team, built around role-plays of real customer calls.",
      skills: ["spoken-english", "corporate-training"],
    },
  ],
  clientQuestions: [
    "How do you assess where the student is starting from?",
    "What does a typical session look like?",
    "How will we know it is working?",
  ],
  freelancerAnswers: [
    "A short diagnostic test and a conversation in the first session. I share the results and a plan afterwards.",
    "A quick review of homework, one new concept with worked examples, then practice with feedback in the same session.",
    "Monthly progress notes with scores on practice papers, and I'll tell you honestly what still needs work.",
  ],
  progressNotes: [
    "Diagnostic is done. Algebra basics are solid; geometry proofs need the most work. Plan attached.",
    "This month's progress note is in the shared folder.",
    "Course design document is ready for review.",
    "The first two modules are live in Moodle for your team to test.",
  ],
};
