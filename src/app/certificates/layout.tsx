import PublicLayout from "@/app/(public)/layout";

/**
 * Certificate pages (§24, docs/CERTIFICATES.md) use the public header and
 * footer. They sit outside the (public) group on purpose: its loading.tsx
 * starts streaming before the page runs, and once streaming has started an
 * unknown certificate ID could only be answered with a 200, not a 404
 * (Next.js docs, loading.js "Status codes"). Do not add a loading.tsx here.
 */
export default function CertificatesLayout(props: LayoutProps<"/certificates">) {
  return <PublicLayout {...props} />;
}
