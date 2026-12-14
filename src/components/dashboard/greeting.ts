/**
 * The dashboard heading: a greeting by the time of day in India, with the
 * first name. During an admin support view the heading names the account
 * instead, since the person reading is not its owner.
 */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export function firstName(fullName: string): string {
  const [first] = fullName.trim().split(/\s+/);
  return first ?? "";
}

export function greetingFor(fullName: string, now: Date): string {
  const hour = new Date(now.getTime() + IST_OFFSET_MS).getUTCHours();
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const name = firstName(fullName);
  return name ? `${part}, ${name}` : part;
}

export function dashboardHeading(viewer: { fullName: string; supportView: unknown }, now: Date): string {
  if (viewer.supportView) {
    const name = viewer.fullName.trim();
    return name ? `${name}'s dashboard` : "Dashboard";
  }
  return greetingFor(viewer.fullName, now);
}
