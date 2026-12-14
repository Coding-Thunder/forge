import type { ReportReason, ReportStatus, ReportTargetType } from "@/lib/domain/enums";

/** A report as the member who sent it sees it (dates are ISO strings). */
export interface MyReportDTO {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  createdAt: string;
  handledAt: string | null;
}
