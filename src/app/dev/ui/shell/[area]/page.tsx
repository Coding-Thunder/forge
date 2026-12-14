import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isProduction } from "@/lib/env";
import { ShellPreview, isShellArea } from "../../_components/shell-preview";

export const metadata: Metadata = {
  title: "App shell preview",
  robots: { index: false, follow: false },
};

/** Full-viewport app shell with a sample viewer (development only). */
export default async function ShellPreviewPage({ params }: PageProps<"/dev/ui/shell/[area]">) {
  if (isProduction()) notFound();
  const { area } = await params;
  if (!isShellArea(area)) notFound();
  return <ShellPreview area={area} bounded={false} />;
}
