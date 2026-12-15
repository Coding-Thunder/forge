import "server-only";

/**
 * Short, anonymous descriptions of past clients for portfolio projects
 * ("{client}" in a portfolio description). Projects whose description
 * implies a kind of client have their own list, keyed by template title;
 * the rest use the general list.
 */

export const GENERAL_PORTFOLIO_CLIENTS: readonly string[] = [
  "a logistics startup",
  "a SaaS company",
  "a fintech startup",
  "a regional retail chain",
  "an e-commerce company",
  "a healthcare provider",
  "a manufacturing company",
  "an education startup",
  "a real estate developer",
  "a travel company",
  "a media company",
  "a non-profit",
  "a consulting firm",
  "a food and beverage brand",
  "a hospitality group",
  "an IT services firm",
];

export const PORTFOLIO_CLIENTS: Readonly<Record<string, readonly string[]>> = {
  "Clinic booking system": ["a multi-specialty clinic", "a dental clinic chain", "a physiotherapy practice"],
  "Order management dashboard": ["an online grocery store", "a D2C furniture brand", "a logistics startup"],
  "Legacy site migration": ["an online home decor store", "a spice exporter", "a D2C apparel brand"],
  "Reporting API": ["a logistics company", "a courier startup", "a freight forwarder"],
  "Online store theme rebuild": ["a D2C apparel brand", "an online footwear store", "a kidswear label"],
  "Delivery tracking app": ["a food delivery startup", "a grocery delivery service", "a courier company"],
  "Field sales app with offline sync": ["an FMCG distributor", "a snacks manufacturer", "a pharmaceutical distributor"],
  "Habit tracker": ["a wellness startup", "a fitness coach", "a mental health non-profit"],
  "Event companion app": ["an industry association", "a tech community", "an events company"],
  "Weekly demand forecast": ["a supermarket chain", "a pharmacy chain", "a regional retail chain"],
  "Review topic classifier": ["a consumer electronics brand", "an online marketplace seller", "a D2C skincare brand"],
  "Analytics pipeline": ["a fintech startup", "a subscription app company", "an edtech company"],
  "Churn analysis": ["a subscription app company", "a meal-kit startup", "an online learning platform"],
  "End-to-end test suite": ["a travel booking startup", "a salon booking app", "a healthtech startup"],
  "Lending app onboarding redesign": ["a lending startup", "a fintech company", "a microfinance company"],
  "Specialty food brand identity": ["a tea brand", "a snack company", "an organic foods brand"],
  "Weekly YouTube series": ["a personal finance channel", "a cooking channel", "an edtech company"],
  "Reels ad set": ["a D2C skincare brand", "a snack brand", "a fitness app"],
  "Studio brand film": ["a jewellery brand", "a furniture maker", "a cosmetics brand"],
  "E-learning narration": ["a private bank", "an insurance company", "a pharmaceutical company"],
  "Interview podcast": ["a startup founder", "a media company", "a non-profit"],
  "Radio jingle": ["a food delivery app", "a regional bank", "a fintech app"],
  "Personal finance article series": ["a personal finance platform", "an investment app", "a wealth management firm"],
  "API quick start and guides": ["a payments API company", "a developer tools startup", "a SaaS company"],
  "Banking app localisation": ["a private bank", "a payments app", "a cooperative bank"],
  "Course subtitles": ["an online course creator", "an edtech platform", "a coding bootcamp"],
  "Health website translation": ["a hospital", "a diagnostics chain", "a health insurance company"],
  "Paid social turnaround": ["a home and kitchen brand", "a D2C skincare brand", "an online furniture store"],
  "Lifecycle email flows": ["an online store", "a D2C coffee brand", "a pet supplies store"],
  "B2B outreach programme": ["a B2B software company", "an accounting software company", "an IT services firm"],
  "Online store support desk": ["an online fashion store", "a home appliances seller", "a D2C nutrition brand"],
  "Founder support": ["a consulting firm", "a design agency", "a growing D2C brand"],
  "Marketplace catalogue setup": ["a kitchenware brand", "a toy company", "a home decor brand"],
  "Books catch-up and GST clean-up": ["a trading company", "a small manufacturer", "a design studio"],
  "Early-stage financial model": ["an agritech startup", "a SaaS startup", "a healthtech startup"],
  "SaaS customer terms": ["a SaaS company", "an HR software startup", "a fintech startup"],
  "Brand protection": ["a skincare brand", "a coffee chain", "a fashion label"],
  "Contract templates": ["an IT services firm", "a digital agency", "a consulting company"],
  "Controller enclosure": ["an industrial automation company", "a hardware startup", "an electronics manufacturer"],
  "Apartment renovation": ["a young family", "a homeowner", "a retired couple"],
  "Wi-Fi sensor prototype": ["an agritech startup", "a smart farming startup", "a research lab"],
  "Operations platform requirements": ["a logistics company", "a manufacturing company", "a facilities management firm"],
  "Engineering hiring sprint": ["a fintech startup", "a SaaS company", "an e-commerce company"],
  "Board exam preparation": ["a Class 10 student", "a Class 12 student", "two siblings preparing for board exams"],
  "Self-paced workshop course": ["a training company", "a customer service academy", "a hospitality group"],
  "Support team communication training": ["a BPO company", "a travel company", "an e-commerce company"],
};

export function portfolioClients(templateTitle: string): readonly string[] {
  return PORTFOLIO_CLIENTS[templateTitle] ?? GENERAL_PORTFOLIO_CLIENTS;
}
