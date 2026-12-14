import { unstable_rethrow } from "next/navigation";
import { AnnouncementBanner } from "@/components/layout/announcement-banner";
import { toClientViewer, type ClientViewer } from "@/components/layout/client-viewer";
import { EmailVerificationBanner } from "@/components/layout/email-verification-banner";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { getViewer } from "@/server/auth/viewer";
import { logger } from "@/server/logger";
import { getCompanyDetails } from "@/server/services/public/company";
import type { CompanyDetailsDTO } from "@/server/services/public/types";

/** Public pages work for visitors even when the session cannot be read. */
async function loadViewer(): Promise<ClientViewer | null> {
  try {
    return toClientViewer(await getViewer());
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.public_viewer_unavailable", { error });
    return null;
  }
}

/** The footer's business details (§28); the footer still renders its links when settings cannot be read. */
async function loadCompany(): Promise<CompanyDetailsDTO | null> {
  try {
    return await getCompanyDetails();
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("layout.public_company_unavailable", { error });
    return null;
  }
}

export default async function PublicLayout({ children }: LayoutProps<"/">) {
  const [viewer, company] = await Promise.all([loadViewer(), loadCompany()]);
  return (
    <ViewerProvider viewer={viewer}>
      <PublicHeader viewer={viewer} />
      <EmailVerificationBanner viewer={viewer} />
      <AnnouncementBanner viewer={viewer} />
      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
      <PublicFooter viewer={viewer} company={company} />
    </ViewerProvider>
  );
}
