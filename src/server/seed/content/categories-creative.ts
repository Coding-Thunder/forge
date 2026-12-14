import "server-only";
import type { CategoryContent } from "./catalog";

/** Demo writing for design, video, audio, writing and translation. */

export const DESIGN_AND_CREATIVE: CategoryContent = {
  slug: "design-and-creative",
  roles: ["Product designer", "UI/UX designer", "Brand designer", "Graphic designer"],
  headlines: [
    "{role} designing clear, usable products in {s1}",
    "{role}: {s1}, {s2} and design systems",
    "{role} for brand identities that work everywhere",
    "{role} who turns research into simple interfaces",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience designing apps, websites and brands.",
    "I'm a {role}. For {years} I have helped startups and established companies make their products easier to understand and use.",
    "I'm a {role} from {city}. I care about clarity first and polish second, and I try hard to have both.",
  ],
  bioWork: [
    "Recent projects include a redesign of a lending app's onboarding, a design system for a SaaS dashboard and a brand identity for a specialty food company, mostly in {s1}.",
    "I work in {s1} and {s2}, and I hand over files developers can build from: named layers, components with states, and notes on spacing and behaviour.",
    "I like starting with a short round of research or a look at real usage data, so design decisions have a reason behind them.",
  ],
  rates: { ENTRY: [350, 800], INTERMEDIATE: [800, 1800], EXPERT: [1800, 4000] },
  certifications: [
    { name: "Google UX Design Professional Certificate", issuer: "Google" },
    { name: "Adobe Certified Professional in Graphic Design", issuer: "Adobe" },
    { name: "Interaction Design Foundation UX Certificate", issuer: "Interaction Design Foundation" },
  ],
  degrees: ["B.Des in Communication Design", "Bachelor of Fine Arts", "M.Des in Interaction Design", "Diploma in Graphic Design", "B.Des in Product Design"],
  related: ["web-development", "video-and-animation", "writing-and-content"],
  jobs: [
    {
      titles: [
        "UI/UX designer to redesign our mobile app onboarding",
        "Product designer for a mobile app onboarding redesign",
        "Redesign the sign-up and first-use experience of our app",
      ],
      summaries: [
        "Many people download our app and never finish signing up. We want a designer to review the current onboarding, talk to a few users and design a shorter, clearer first-use experience.",
        "Our onboarding asks for too much too early. We want it redesigned so new users understand the value quickly and finish setup without help.",
      ],
      scope: [
        "Review the current flow and our drop-off data",
        "Run five to eight short user interviews",
        "Design the new flow in Figma with all states",
        "Build a clickable prototype and test it",
        "Prepare developer-ready specs",
      ],
      deliverables: ["Research summary", "Figma designs and prototype", "Developer handover notes"],
      requirements: ["Portfolio with mobile app work and the reasoning behind it", "Experience with user interviews", "Strong Figma skills"],
      skills: ["ui-design", "ux-design", "figma", "prototyping", "ux-research"],
      budgetType: "FIXED",
      fixed: [50000, 140000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Review and interviews", "Designs and prototype", "Testing and handover"],
      deliverableNoun: "the Figma file",
    },
    {
      titles: [
        "Brand identity and logo for a new food brand",
        "Logo and brand identity for our product launch",
      ],
      summaries: [
        "We are launching a range of sauces and spice blends and need a brand identity that stands out on a crowded shelf and works on a small phone screen.",
        "We are a young company with a placeholder logo. We want a proper identity: logo, colours, typography and a few applications we can use straight away.",
      ],
      scope: ["Discovery workshop about the brand", "Three initial logo directions", "Refine the chosen direction", "Colour palette and typography", "Short brand guidelines"],
      deliverables: ["Logo files in all formats", "Brand guidelines PDF", "Social media and packaging mock-ups"],
      requirements: ["Strong logo and identity portfolio", "Clear presentation of options", "Experience with packaging is a plus"],
      skills: ["logo-design", "brand-identity", "adobe-illustrator", "typography", "packaging-design"],
      budgetType: "FIXED",
      fixed: [30000, 90000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Discovery and directions", "Refinement", "Guidelines and final files"],
      deliverableNoun: "the logo directions",
    },
    {
      titles: [
        "Design system in Figma for our SaaS dashboard",
        "Build a component library and design system",
      ],
      summaries: [
        "Our dashboard has grown screen by screen, with five button styles and inconsistent spacing. We want a design system in Figma that matches our code components and makes new screens faster to design.",
      ],
      scope: ["Audit existing screens", "Define colour, type and spacing tokens", "Build core components with states", "Document usage guidelines"],
      deliverables: ["Figma library", "Usage documentation", "Updated key screens as examples"],
      requirements: ["Built a design system before", "Understands how components are built in code"],
      skills: ["design-systems", "figma", "ui-design"],
      budgetType: "EITHER",
      fixed: [60000, 160000],
      hourly: [900, 2000],
      durations: ["ONE_TO_THREE_MONTHS"],
      milestones: ["Audit and tokens", "Components", "Documentation and examples"],
      deliverableNoun: "the component library",
    },
    {
      titles: [
        "Graphic designer for monthly social media creatives",
        "Ongoing designer for social posts and ads",
      ],
      summaries: [
        "We post four times a week on Instagram and LinkedIn and run a few ads every month. We need a designer who can follow our brand guidelines and turn briefs around quickly.",
      ],
      scope: ["Design 15 to 20 posts a month", "Ad variations for testing", "Simple carousels and story formats", "Keep a tidy shared file"],
      deliverables: ["Monthly creatives in agreed formats", "Editable source files"],
      requirements: ["Social media design portfolio", "Fast and reliable", "Comfortable with Canva and Adobe tools"],
      skills: ["social-media-graphics", "graphic-design", "canva", "adobe-photoshop"],
      budgetType: "HOURLY",
      hourly: [400, 900],
      durations: ["THREE_TO_SIX_MONTHS", "MORE_THAN_SIX_MONTHS"],
      milestones: ["First month's creatives", "Second month's creatives", "Third month's creatives"],
      deliverableNoun: "this batch of creatives",
    },
  ],
  portfolio: [
    {
      title: "Lending app onboarding redesign",
      description: "Redesigned the onboarding of {client}'s lending app after eight user interviews. Fewer steps, clearer document requests and better error messages.",
      skills: ["ux-design", "ui-design", "figma", "ux-research"],
    },
    {
      title: "Specialty food brand identity",
      description: "Logo, colour palette and packaging system for {client}. The identity works at shelf distance and as a small app icon.",
      skills: ["brand-identity", "logo-design", "packaging-design", "typography"],
    },
    {
      title: "SaaS design system",
      description: "Figma design system for {client}'s dashboard with tokens, 40 components and usage notes, matched to the engineering team's component library.",
      skills: ["design-systems", "figma", "ui-design"],
    },
    {
      title: "Social media templates",
      description: "Reusable post and story templates for {client} so their team can publish on-brand content without a designer for every post.",
      skills: ["social-media-graphics", "canva", "graphic-design"],
    },
  ],
  clientQuestions: [
    "Can you walk us through how you would run the user interviews?",
    "How many revision rounds are included?",
    "Will your files be easy for our developers to work from?",
  ],
  freelancerAnswers: [
    "I would recruit five to eight recent sign-ups, including some who dropped off, and run 30-minute calls with a short script. You'll get a summary with quotes and the three biggest problems.",
    "Two rounds at each stage. In practice, a clear brief and early check-ins mean the second round is usually small.",
    "Yes. Components have all their states, spacing follows a scale, and I add notes for behaviour that a static screen cannot show.",
  ],
  progressNotes: [
    "Interviews are done. The biggest issue is the document upload step; summary is in the shared folder.",
    "First version of the new flow is in Figma. I left comments on the two places where I need your decision.",
    "Prototype link is ready for testing. I've set up five sessions for Thursday.",
    "Final files are in the handover page with specs and exported assets.",
  ],
};

export const VIDEO_AND_ANIMATION: CategoryContent = {
  slug: "video-and-animation",
  roles: ["Video editor", "Motion designer", "Animator", "Video producer"],
  headlines: [
    "{role} for YouTube, ads and course videos ({s1}, {s2})",
    "{role}: {s1}, {s2} and clean, punchy edits",
    "{role} making explainers people watch to the end",
    "{role} who turns raw footage into stories",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience editing for creators, brands and course platforms.",
    "I'm a {role}. For {years} I have made explainer videos, ads and YouTube edits that keep people watching.",
    "I'm a {role} from {city}, working mostly with small teams who publish video every week.",
  ],
  bioWork: [
    "Recent work includes a weekly YouTube series for a personal finance channel, a set of product explainers for a SaaS company and short-form ads for a skincare brand, edited in {s1}.",
    "I use {s1}, {s2} and {s3}. I care about pacing, clean audio and captions that are easy to read on a phone.",
    "I keep projects organised so revisions are quick, and I deliver in every format you need, from landscape to vertical.",
  ],
  rates: { ENTRY: [300, 700], INTERMEDIATE: [700, 1600], EXPERT: [1600, 3500] },
  certifications: [
    { name: "Adobe Certified Professional in Video Design", issuer: "Adobe" },
    { name: "DaVinci Resolve Certified User", issuer: "Blackmagic Design" },
    { name: "Apple Certified Pro – Final Cut Pro", issuer: "Apple" },
  ],
  degrees: ["B.Sc. in Animation and VFX", "Diploma in Film Editing", "Bachelor of Mass Media", "B.A. in Film Studies"],
  related: ["design-and-creative", "music-and-audio", "sales-and-marketing"],
  jobs: [
    {
      titles: [
        "Video editor for our weekly YouTube channel",
        "YouTube video editor for long-form educational content",
        "Ongoing editor for a finance YouTube channel",
      ],
      summaries: [
        "We publish one long-form video a week about personal finance. We record the raw footage and need an editor for cuts, graphics, captions and thumbnails ideas.",
        "Our channel teaches practical skills in 15 to 20 minute videos. We want an editor who can keep the pace up without losing clarity.",
      ],
      scope: ["Edit one 15 to 20 minute video a week", "Add simple graphics and lower thirds", "Clean audio and add music", "Burn-in captions", "Cut two shorts from each video"],
      deliverables: ["Final video in 4K", "Two vertical shorts", "Project files on request"],
      requirements: ["YouTube editing portfolio", "Reliable weekly turnaround", "Premiere Pro or DaVinci Resolve"],
      skills: ["youtube-video-editing", "video-editing", "adobe-premiere-pro", "short-form-video", "motion-graphics"],
      budgetType: "HOURLY",
      hourly: [400, 1000],
      durations: ["MORE_THAN_SIX_MONTHS", "THREE_TO_SIX_MONTHS"],
      milestones: ["First four videos", "Videos five to eight", "Videos nine to twelve"],
      deliverableNoun: "this week's edit",
    },
    {
      titles: [
        "2D explainer video for our product (90 seconds)",
        "Animated explainer video for our app launch",
      ],
      summaries: [
        "We need a 90-second animated explainer for our homepage and sales calls: what the product does, who it is for and how it works. We have a draft script.",
      ],
      scope: ["Polish the script", "Storyboard", "Illustration in our brand style", "Animation and sound design", "Two rounds of revisions"],
      deliverables: ["Final video in landscape and square", "Storyboard PDF", "Source files"],
      requirements: ["Explainer portfolio", "Comfortable working from a brand guide"],
      skills: ["explainer-videos", "2d-animation", "adobe-after-effects", "motion-graphics"],
      budgetType: "FIXED",
      fixed: [40000, 120000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["Script and storyboard", "Animation", "Sound and final delivery"],
      deliverableNoun: "the storyboard",
    },
    {
      titles: [
        "Short-form video editor for Instagram Reels and ads",
        "Editor for vertical ads and Reels",
      ],
      summaries: [
        "We sell skincare online and want a steady flow of short vertical videos for Reels and ads, cut from creator footage and product shoots.",
      ],
      scope: ["Edit 12 to 15 short videos a month", "Hooks in the first two seconds", "Captions and on-screen text", "Variations for ad testing"],
      deliverables: ["Vertical videos ready to post", "Ad variations"],
      requirements: ["Short-form portfolio with results you can talk about", "Fast turnaround"],
      skills: ["short-form-video", "video-editing", "motion-graphics"],
      budgetType: "FIXED",
      fixed: [20000, 50000],
      durations: ["LESS_THAN_1_MONTH", "ONE_TO_THREE_MONTHS"],
      milestones: ["First batch", "Second batch"],
      deliverableNoun: "the first batch of edits",
    },
    {
      titles: [
        "Product video shoot and edit in our studio",
        "Videographer for a one-day product shoot",
      ],
      summaries: [
        "We need a one-day shoot of our furniture range in our studio, edited into a brand film and short clips for the website and social media.",
      ],
      scope: ["Shot list with our team", "One-day shoot with lighting", "Edit a 60-second brand film", "Ten short product clips"],
      deliverables: ["Brand film", "Product clips", "Raw footage"],
      requirements: ["Own camera and lighting", "Product videography portfolio"],
      skills: ["videography", "video-production", "colour-grading", "video-editing"],
      budgetType: "FIXED",
      fixed: [35000, 90000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Shot list and shoot", "Edit and delivery"],
      deliverableNoun: "the first cut",
    },
  ],
  portfolio: [
    {
      title: "Weekly YouTube series",
      description: "Edited a weekly long-form series for {client} with graphics, captions and two shorts cut from each episode.",
      skills: ["youtube-video-editing", "video-editing", "adobe-premiere-pro"],
    },
    {
      title: "Product explainer",
      description: "A 90-second animated explainer for {client}, from script polish and storyboard to animation and sound design.",
      skills: ["explainer-videos", "2d-animation", "adobe-after-effects"],
    },
    {
      title: "Reels ad set",
      description: "A set of vertical ads for {client} cut from creator footage, with three hook variations for each concept.",
      skills: ["short-form-video", "video-editing"],
    },
    {
      title: "Studio brand film",
      description: "One-day studio shoot and a 60-second brand film for {client}, with graded product clips for their website.",
      skills: ["videography", "colour-grading", "video-production"],
    },
  ],
  clientQuestions: [
    "What is your usual turnaround for a 15-minute video?",
    "Can you share a video where you also handled the audio clean-up?",
    "How do you prefer to receive feedback?",
  ],
  freelancerAnswers: [
    "Two working days for the first cut and one day for revisions, as long as the footage arrives by Monday.",
    "Yes, the finance series in my portfolio was recorded in a home office with a lot of echo. The clean-up is the main thing people notice.",
    "Timestamped comments on a review link work best. A short voice note is fine too for bigger changes.",
  ],
  progressNotes: [
    "First cut is on the review link. I trimmed the intro to keep the pace up; let me know if you want it back.",
    "Captions and graphics are done. Thumbnail stills are in the shared folder.",
    "Storyboard is ready for your comments, frame by frame.",
    "Final exports are uploaded in landscape, square and vertical.",
  ],
};

export const MUSIC_AND_AUDIO: CategoryContent = {
  slug: "music-and-audio",
  roles: ["Voice-over artist", "Audio engineer", "Podcast editor", "Music producer"],
  headlines: [
    "{role}: warm, clear {s1} for ads, apps and e-learning",
    "{role} for podcasts that sound professional ({s1}, {s2})",
    "{role} with a home studio and quick turnaround",
    "{role} for jingles, background music and sound design",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience in voice and audio work.",
    "I'm a {role}. For {years} I have recorded, edited and mixed audio for brands, podcasts and course creators.",
    "I'm a {role} from {city}, working from a treated home studio with broadcast-quality equipment.",
  ],
  bioWork: [
    "Recent work includes {s1} for e-learning modules, a weekly interview podcast and jingles for regional radio ads.",
    "I work with {s1}, {s2} and {s3}. Files come back clean, levelled to the right loudness for each platform, and named so you can find them.",
    "I am happy to record several takes with different reads, and I follow pronunciation guides carefully.",
  ],
  rates: { ENTRY: [300, 700], INTERMEDIATE: [700, 1500], EXPERT: [1500, 3200] },
  certifications: [
    { name: "Avid Pro Tools User Certification", issuer: "Avid" },
    { name: "Ableton Certified Trainer", issuer: "Ableton" },
  ],
  degrees: ["Diploma in Sound Engineering", "B.A. in Music", "Diploma in Audio Production", "Bachelor of Performing Arts"],
  related: ["video-and-animation", "writing-and-content"],
  jobs: [
    {
      titles: [
        "Hindi and English voice-over for e-learning modules",
        "Voice-over artist for an online course (Hindi and English)",
      ],
      summaries: [
        "We are producing 30 short e-learning modules for frontline staff. We need a clear, friendly voice in Hindi and English, recorded to our scripts with consistent levels.",
      ],
      scope: ["Record 30 modules in both languages", "Follow our pronunciation guide", "Deliver edited, levelled files", "Pick-ups for script changes"],
      deliverables: ["WAV files per module and language", "Pick-up recordings"],
      requirements: ["E-learning voice-over samples", "Home studio with low noise floor", "Fluent Hindi and English"],
      skills: ["voice-over", "hindi-voice-over", "audio-editing"],
      budgetType: "FIXED",
      fixed: [25000, 70000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["First ten modules", "Remaining modules and pick-ups"],
      deliverableNoun: "the first recordings",
    },
    {
      titles: [
        "Podcast editor for a weekly interview show",
        "Edit and mix our weekly podcast",
      ],
      summaries: [
        "We record a weekly 45-minute interview podcast over video calls. We need editing for flow, clean audio, music, show notes and a short audiogram for social media.",
      ],
      scope: ["Edit for flow and remove long pauses", "Noise reduction and levelling", "Intro and outro music", "Show notes with timestamps"],
      deliverables: ["Final episode audio", "Show notes", "One audiogram clip"],
      requirements: ["Podcast editing samples", "Turnaround within three days"],
      skills: ["podcast-editing", "audio-mixing", "audio-editing", "podcast-production"],
      budgetType: "HOURLY",
      hourly: [400, 900],
      durations: ["MORE_THAN_SIX_MONTHS", "THREE_TO_SIX_MONTHS"],
      milestones: ["Episodes one to four", "Episodes five to eight", "Episodes nine to twelve"],
      deliverableNoun: "this week's episode",
    },
    {
      titles: [
        "Jingle and sound logo for our brand",
        "Compose a short jingle and sound logo",
      ],
      summaries: [
        "We want a memorable 15-second jingle and a three-second sound logo for radio, video ads and our app.",
      ],
      scope: ["Two musical directions", "Develop the chosen direction", "Vocal version and instrumental", "Short sound logo"],
      deliverables: ["Final mixes in all lengths", "Stems", "Licence for commercial use"],
      requirements: ["Jingle portfolio", "Clear licensing terms"],
      skills: ["jingles", "music-composition", "music-production", "sound-design"],
      budgetType: "FIXED",
      fixed: [20000, 60000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Directions", "Production and final mixes"],
      deliverableNoun: "the demo mixes",
    },
  ],
  portfolio: [
    {
      title: "E-learning narration",
      description: "Recorded narration for {client}'s compliance training in Hindi and English: 40 modules with consistent tone and levels.",
      skills: ["voice-over", "hindi-voice-over"],
    },
    {
      title: "Interview podcast",
      description: "Weekly editing and mixing for {client}'s interview podcast recorded over video calls, with show notes and audiograms.",
      skills: ["podcast-editing", "audio-mixing"],
    },
    {
      title: "Radio jingle",
      description: "A 15-second jingle and sound logo for {client}, used in radio spots and the app's start-up screen.",
      skills: ["jingles", "music-production"],
    },
  ],
  clientQuestions: [
    "Could you send a short custom sample from our script?",
    "What does your recording setup look like?",
    "How do you handle pick-ups if we change the script later?",
  ],
  freelancerAnswers: [
    "Of course. I'll record the first paragraph in two reads, one warmer and one more neutral, so you can choose the tone.",
    "A treated room, a large-diaphragm condenser microphone and a quiet audio interface. My noise floor is low enough for broadcast.",
    "Small pick-ups within two weeks of delivery are included. After that, I charge per minute of finished audio.",
  ],
  progressNotes: [
    "First ten modules are recorded and uploaded to the shared folder.",
    "Episode edit is done. I removed a few long pauses and levelled the guest's microphone.",
    "Two jingle directions are ready to listen to: one upbeat, one calmer.",
    "Pick-ups for the revised scripts are uploaded with the same file names.",
  ],
};

export const WRITING_AND_CONTENT: CategoryContent = {
  slug: "writing-and-content",
  roles: ["Content writer", "Copywriter", "Technical writer", "Editor"],
  headlines: [
    "{role} writing clear, useful content for {s1} and {s2}",
    "{role}: {s1}, {s2} and plain-language editing",
    "{role} for SaaS, finance and B2B brands",
    "{role} who turns expert knowledge into readable articles",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience writing for websites, products and newsletters.",
    "I'm a {role}. For {years} I have written articles, product copy and documentation that people actually read.",
    "I'm a {role} from {city}. I interview subject experts, read the source material and write it up in plain language.",
  ],
  bioWork: [
    "Recent work includes {s1} for a fintech blog, product pages for a SaaS company and a weekly newsletter for a learning platform.",
    "I write {s1}, {s2} and {s3}. I research properly, cite sources and meet search intent without stuffing keywords.",
    "Editors like working with me because drafts arrive on time, follow the brief and need light edits rather than rewrites.",
  ],
  rates: { ENTRY: [250, 600], INTERMEDIATE: [600, 1300], EXPERT: [1300, 3000] },
  certifications: [
    { name: "HubSpot Content Marketing Certification", issuer: "HubSpot Academy" },
    { name: "Google Technical Writing One", issuer: "Google" },
    { name: "SEMrush SEO Writing Certification", issuer: "Semrush Academy" },
  ],
  degrees: ["B.A. in English Literature", "M.A. in English", "Bachelor of Mass Media", "B.A. in Journalism", "PG Diploma in Communication"],
  related: ["sales-and-marketing", "translation-and-localisation", "design-and-creative"],
  jobs: [
    {
      titles: [
        "SEO blog writer for personal finance articles",
        "Content writer for a fintech blog (8 articles a month)",
        "Long-form blog writer for a finance website",
      ],
      summaries: [
        "We publish practical articles about saving, investing and taxes for salaried people in India. We need a writer for eight in-depth articles a month based on our keyword briefs.",
        "Our blog brings in most of our sign-ups. We want a writer who can explain financial topics simply, back claims with sources and follow our style guide.",
      ],
      scope: ["Write eight 1,500 to 2,000 word articles a month", "Research using official and reputable sources", "Follow our SEO briefs and internal linking", "Suggest images and summary boxes"],
      deliverables: ["Articles in Google Docs", "Meta titles and descriptions", "Source list for each article"],
      requirements: ["Published finance writing samples", "Strong research habits", "Comfortable with SEO briefs"],
      skills: ["blog-writing", "seo-writing", "content-writing", "article-writing", "editing"],
      budgetType: "EITHER",
      fixed: [20000, 50000],
      hourly: [500, 1200],
      durations: ["THREE_TO_SIX_MONTHS", "MORE_THAN_SIX_MONTHS", "ONE_TO_THREE_MONTHS"],
      milestones: ["First four articles", "Articles five to eight"],
      deliverableNoun: "the first drafts",
    },
    {
      titles: [
        "Technical writer for our API documentation",
        "Write developer documentation and guides for our API",
      ],
      summaries: [
        "Our API reference is generated from code but developers still struggle to get started. We want a technical writer to create a quick start, guides for common tasks and clearer reference descriptions.",
      ],
      scope: ["Interview our engineers", "Write a quick start guide", "Write five task-based guides", "Improve reference descriptions and examples"],
      deliverables: ["Docs in Markdown in our repository", "Style notes for future docs"],
      requirements: ["API documentation samples", "Can read code and run requests", "Clear, concise style"],
      skills: ["technical-writing", "api-documentation", "editing"],
      budgetType: "FIXED",
      fixed: [40000, 110000],
      durations: ["ONE_TO_THREE_MONTHS", "LESS_THAN_1_MONTH"],
      milestones: ["Quick start", "Task guides", "Reference improvements"],
      deliverableNoun: "the quick start draft",
    },
    {
      titles: [
        "Website copywriter for our new homepage and product pages",
        "Copywriter to rewrite our website",
      ],
      summaries: [
        "We are redesigning our website and the copy needs to catch up. We want a copywriter to rewrite the homepage, three product pages and the about page so they are clear, specific and convincing.",
      ],
      scope: ["Review our positioning and customer interviews", "Write homepage and product page copy", "Write microcopy for forms and buttons", "Two rounds of edits"],
      deliverables: ["Copy doc matched to the wireframes", "Headline options"],
      requirements: ["B2B or SaaS website copy samples", "Comfortable working with designers"],
      skills: ["copywriting", "website-content", "ux-writing"],
      budgetType: "FIXED",
      fixed: [25000, 75000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Homepage copy", "Product and about pages"],
      deliverableNoun: "the homepage copy",
    },
    {
      titles: [
        "Case study writer for B2B customer stories",
        "Write four customer case studies",
      ],
      summaries: [
        "We have happy customers but no written stories. We want four case studies based on customer interviews, each showing the problem, what changed and what they would tell a peer.",
      ],
      scope: ["Prepare interview questions", "Interview customers over video calls", "Write and edit four case studies", "Get customer approval"],
      deliverables: ["Four case studies", "Interview notes", "Pull quotes for the website"],
      requirements: ["Case study samples", "Comfortable interviewing customers"],
      skills: ["case-studies", "business-writing", "editing"],
      budgetType: "FIXED",
      fixed: [30000, 80000],
      durations: ["ONE_TO_THREE_MONTHS"],
      milestones: ["Interviews", "Drafts", "Approvals and final versions"],
      deliverableNoun: "the case study drafts",
    },
  ],
  portfolio: [
    {
      title: "Personal finance article series",
      description: "A series of in-depth explainers for {client} on tax-saving options and emergency funds, written for first-time investors and backed by official sources.",
      skills: ["blog-writing", "seo-writing", "article-writing"],
    },
    {
      title: "API quick start and guides",
      description: "Rewrote {client}'s developer docs with a quick start and task-based guides, after interviews with their engineers and support team.",
      skills: ["technical-writing", "api-documentation"],
    },
    {
      title: "SaaS website copy",
      description: "Homepage and product page copy for {client}'s relaunch, built from customer interview notes and tested with five target users.",
      skills: ["copywriting", "website-content", "ux-writing"],
    },
    {
      title: "Customer case studies",
      description: "Four customer stories for {client} based on interviews, each with a clear problem, change and outcome, approved by the customers.",
      skills: ["case-studies", "business-writing"],
    },
  ],
  clientQuestions: [
    "Do you have samples on similar topics?",
    "How do you research topics you have not written about before?",
    "Are you comfortable with our editor reworking parts of your drafts?",
  ],
  freelancerAnswers: [
    "Yes, the finance series in my portfolio is the closest. I can also share two unpublished samples written to a brief like yours.",
    "Official sources first, then reputable publications, then I ask your subject expert to check anything I'm unsure about. Every claim gets a source in the doc.",
    "Of course. I'd also like to see the edits, because they help me match your style faster.",
  ],
  progressNotes: [
    "Outlines for the first four articles are in the shared folder. Let me know if the angles work before I draft.",
    "First two drafts are ready for review, with sources listed at the end.",
    "Updated the drafts with your editor's comments. The second article was cut to 1,600 words as suggested.",
    "All articles for this month are done, with meta titles and descriptions.",
  ],
};

export const TRANSLATION_AND_LOCALISATION: CategoryContent = {
  slug: "translation-and-localisation",
  roles: ["Translator", "Localisation specialist", "Subtitler", "Transcriptionist"],
  headlines: [
    "{role}: {s1} and {s2} that read naturally",
    "{role} for apps, websites and legal documents",
    "{role} with careful terminology and consistent style",
    "{role} for subtitles, transcripts and localisation",
  ],
  bioOpeners: [
    "I'm a {role} based in {city} with {years} of experience translating for businesses, publishers and app teams.",
    "I'm a {role}. For {years} I have helped companies reach readers in their own language, without awkward literal phrasing.",
    "I'm a {role} from {city}, working between English and the languages I grew up with.",
  ],
  bioWork: [
    "Recent work includes {s1} for a banking app, {s2} for a health information website and subtitles for a documentary series.",
    "I keep glossaries and style notes for every client, so terms stay consistent from the first file to the hundredth.",
    "I translate meaning, not just words, and I flag anything that will not work culturally before it goes live.",
  ],
  rates: { ENTRY: [250, 550], INTERMEDIATE: [550, 1200], EXPERT: [1200, 2500] },
  certifications: [
    { name: "Certificate in Translation Studies", issuer: "IGNOU" },
    { name: "DELF B2", issuer: "France Éducation international" },
    { name: "JLPT N2", issuer: "Japan Foundation" },
  ],
  degrees: ["M.A. in Hindi", "M.A. in Translation Studies", "B.A. in Linguistics", "B.A. in French", "M.A. in English"],
  related: ["writing-and-content", "video-and-animation"],
  jobs: [
    {
      titles: [
        "Translate our app and website into Hindi and Marathi",
        "App localisation into Hindi, Marathi and Gujarati",
      ],
      summaries: [
        "We want our app and website to work for people who prefer Hindi and Marathi. We need natural translations of about 6,000 words of interface text and help pages, plus a check in the app itself.",
      ],
      scope: ["Translate interface strings and help pages", "Build a glossary with our team", "Check translations in context in the app", "Fix text that does not fit"],
      deliverables: ["Translated string files", "Glossary", "In-context review notes"],
      requirements: ["Native-level Hindi or Marathi", "App localisation experience", "Comfortable with string files"],
      skills: ["app-localisation", "english-to-hindi-translation", "marathi-translation", "website-localisation"],
      budgetType: "FIXED",
      fixed: [20000, 60000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Glossary and app strings", "Help pages and in-context review"],
      deliverableNoun: "the translated strings",
    },
    {
      titles: [
        "Subtitles in English and Hindi for a video course",
        "Subtitling for 20 course videos",
      ],
      summaries: [
        "We have 20 course videos in English and want accurate English subtitles plus Hindi translations, timed properly and easy to read on a phone.",
      ],
      scope: ["Transcribe and time English subtitles", "Translate subtitles into Hindi", "Check reading speed and line breaks"],
      deliverables: ["SRT files in both languages"],
      requirements: ["Subtitling samples", "Good ear for Indian English accents"],
      skills: ["subtitling", "transcription", "english-to-hindi-translation"],
      budgetType: "FIXED",
      fixed: [15000, 45000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["English subtitles", "Hindi subtitles"],
      deliverableNoun: "the subtitle files",
    },
    {
      titles: [
        "Legal document translation from Tamil to English",
        "Translate property documents from Tamil to English",
      ],
      summaries: [
        "We need accurate English translations of property documents in Tamil for a sale abroad. Terminology must be precise and the layout should follow the original.",
      ],
      scope: ["Translate about 25 pages", "Keep the original layout", "Note unclear or damaged text"],
      deliverables: ["Translated documents in Word and PDF", "Notes on unclear passages"],
      requirements: ["Legal translation experience", "Native-level Tamil and excellent English"],
      skills: ["legal-translation", "tamil-translation"],
      budgetType: "FIXED",
      fixed: [10000, 30000],
      durations: ["LESS_THAN_1_MONTH"],
      milestones: ["Translation", "Review and final files"],
      deliverableNoun: "the translated documents",
    },
  ],
  portfolio: [
    {
      title: "Banking app localisation",
      description: "Localised {client}'s banking app into Hindi with a shared glossary and in-context checks, fixing labels that did not fit on small screens.",
      skills: ["app-localisation", "english-to-hindi-translation"],
    },
    {
      title: "Course subtitles",
      description: "English and Hindi subtitles for {client}'s video course, timed for comfortable reading on phones.",
      skills: ["subtitling", "transcription"],
    },
    {
      title: "Health website translation",
      description: "Translated patient information pages for {client}, reviewed with a doctor for terminology.",
      skills: ["medical-translation", "website-localisation"],
    },
  ],
  clientQuestions: [
    "How do you keep terms consistent across the app and the website?",
    "Can you check the translations inside the app, not just in a spreadsheet?",
    "What is your turnaround for about 6,000 words?",
  ],
  freelancerAnswers: [
    "I'll start a glossary with your team in the first two days and use it for every file. Any new term gets added and agreed before I use it.",
    "Yes, that is where most problems show up. With a test build I can check every screen and fix text that is cut off.",
    "About eight working days including the in-context review.",
  ],
  progressNotes: [
    "Glossary draft is ready with 60 terms. Please check the five I've marked as questions.",
    "App strings are translated. A few labels are long in Marathi; I've suggested shorter alternatives.",
    "English subtitles for the first ten videos are uploaded.",
    "Final files are uploaded, with notes on two unclear passages in the originals.",
  ],
};
