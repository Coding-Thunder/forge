import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { PATHS, toRoute } from "@/components/layout/nav";

const POINTS = [
  {
    title: "Post work or find it",
    body: "Clients describe the job and budget; freelancers send proposals with their price and timeline.",
  },
  {
    title: "Agree on milestones",
    body: "Contracts break work into milestones that are submitted, reviewed and approved in one place.",
  },
  {
    title: "Keep everything together",
    body: "Messages, files, payments records and reviews stay attached to the work they belong to.",
  },
] as const;

/** Sign-in, registration and password pages: a centred form beside a quiet brand panel on wide screens. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="flex flex-col px-4 py-6 sm:px-8">
        <Link href={toRoute(PATHS.home)} className="inline-flex self-start rounded-md" aria-label="FORGE home">
          <Logo size={24} decorative />
        </Link>
        <main id="main-content" tabIndex={-1} className="flex flex-1 items-center justify-center py-10 outline-none">
          <div className="w-full max-w-[25rem] rounded-xl border bg-card p-6 shadow-sm sm:p-8">{children}</div>
        </main>
        <nav aria-label="Company and policies" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 type-caption text-muted-foreground">
          <Link href={toRoute(PATHS.pricing)} className="hover:text-foreground">
            Pricing
          </Link>
          <Link href={toRoute(PATHS.about)} className="hover:text-foreground">
            About
          </Link>
          <Link href={toRoute(PATHS.terms)} className="hover:text-foreground">
            Terms
          </Link>
          <Link href={toRoute(PATHS.privacy)} className="hover:text-foreground">
            Privacy
          </Link>
          <Link href={toRoute(PATHS.refundPolicy)} className="hover:text-foreground">
            Refund policy
          </Link>
          <Link href={toRoute(PATHS.shippingPolicy)} className="hover:text-foreground">
            Shipping and delivery
          </Link>
          <Link href={toRoute(PATHS.contact)} className="hover:text-foreground">
            Contact
          </Link>
        </nav>
      </div>
      <aside className="relative hidden overflow-hidden bg-inverse text-inverse-foreground lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="forge-grid absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <div className="relative px-12 pt-14">
          <Logo size={30} tone="inverse" decorative />
          <p className="mt-10 max-w-md type-title-1 text-inverse-foreground">Build. Connect. Earn.</p>
          <p className="mt-3 max-w-md type-body-lg text-inverse-muted">
            The freelance marketplace for clients and independent professionals.
          </p>
        </div>
        <ul className="relative space-y-6 px-12 pb-14">
          {POINTS.map((point, index) => (
            <li key={point.title} className="flex gap-4">
              <span className="type-figure mt-0.5 text-sm text-ember-bright">{String(index + 1).padStart(2, "0")}</span>
              <span className="max-w-sm">
                <span className="block font-medium text-inverse-foreground">{point.title}</span>
                <span className="mt-0.5 block text-inverse-muted">{point.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
