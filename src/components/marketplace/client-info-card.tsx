import { MapPinIcon } from "lucide-react";
import { KeyValueList } from "@/components/shared/key-value-list";
import { UserAvatar } from "@/components/shared/user-avatar";
import { formatMonthYear, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { JobClientDTO } from "@/server/services/marketplace/types";
import { locationLabel } from "./labels";
import { RatingSummary } from "./rating-summary";

export interface ClientInfoCardProps {
  client: JobClientDTO;
  className?: string;
}

/** About the client who posted a job: name or company, location, rating, hiring history. Server-safe. */
export function ClientInfoCard({ client, className }: ClientInfoCardProps) {
  const location = locationLabel(client.city, client.country);
  const showPerson = client.companyName !== null && client.companyName !== client.fullName;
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
          <p className="font-medium break-words text-foreground">{client.displayName}</p>
          {showPerson ? <p className="text-sm text-muted-foreground">{client.fullName}</p> : null}
          {location ? (
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              <MapPinIcon aria-hidden className="size-3.5 shrink-0" />
              {location}
            </p>
          ) : null}
        </div>
      </div>
      <KeyValueList
        items={[
          { label: "Rating", value: <RatingSummary ratingAvg={client.ratingAvg} ratingCount={client.ratingCount} variant="full" /> },
          { label: "Jobs posted", value: formatNumber(client.jobsPosted) },
          { label: "Hires", value: formatNumber(client.hires) },
          { label: "Member since", value: formatMonthYear(client.memberSince) },
        ]}
      />
    </section>
  );
}
