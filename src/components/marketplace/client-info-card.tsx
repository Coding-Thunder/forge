import { MapPinIcon } from "lucide-react";
import { KeyValueList, type KeyValueItem } from "@/components/shared/key-value-list";
import { SampleBadge } from "@/components/shared/sample-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { formatMonthYear, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { JobClientDTO } from "@/server/services/marketplace/types";
import { locationLabel } from "./labels";
import { RatingSummary } from "./rating-summary";
import { SAMPLE_CLIENT } from "./sample-copy";

export interface ClientInfoCardProps {
  client: JobClientDTO;
  /** The job is a seeded sample (its `isDemo`), so its client is a sample too (§17). */
  sample?: boolean;
  className?: string;
}

/**
 * About the client who posted a job: name or company, location, rating,
 * hiring history. A sample client carries the "Sample client" label and no
 * "Member since" date, which the seed invented (§17). Server-safe.
 */
export function ClientInfoCard({ client, sample = false, className }: ClientInfoCardProps) {
  const location = locationLabel(client.city, client.country);
  const showPerson = client.companyName !== null && client.companyName !== client.fullName;
  const facts: KeyValueItem[] = [
    { label: "Rating", value: <RatingSummary ratingAvg={client.ratingAvg} ratingCount={client.ratingCount} variant="full" /> },
    { label: "Jobs posted", value: formatNumber(client.jobsPosted) },
    { label: "Hires", value: formatNumber(client.hires) },
    ...(sample ? [] : [{ label: "Member since", value: formatMonthYear(client.memberSince) }]),
  ];
  return (
    <section aria-labelledby={`client-${client.id}`} className={cn("space-y-4 rounded-lg border bg-card p-4 shadow-2xs", className)}>
      <h2 id={`client-${client.id}`} className="type-overline text-muted-foreground">
        About the client
      </h2>
      <div className="flex items-start gap-3">
        <UserAvatar
          name={client.displayName}
          src={client.logoUrl ?? client.avatarUrl}
          seed={client.id}
          size="lg"
          shape={client.logoUrl ? "square" : "circle"}
        />
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 font-medium break-words text-foreground">{client.displayName}</p>
            {sample ? <SampleBadge label={SAMPLE_CLIENT} /> : null}
          </div>
          {showPerson ? <p className="text-sm text-muted-foreground">{client.fullName}</p> : null}
          {location ? (
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              <MapPinIcon aria-hidden className="size-3.5 shrink-0" />
              {location}
            </p>
          ) : null}
        </div>
      </div>
      <KeyValueList items={facts} />
    </section>
  );
}
