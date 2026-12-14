import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TaxonomyRefDTO } from "@/server/services/marketplace/types";

export interface SkillListProps {
  skills: TaxonomyRefDTO[];
  /** Show at most this many, then "+N more". */
  max?: number;
  label?: string;
  className?: string;
}

/** Skill chips (not interactive). Server-safe. */
export function SkillList({ skills, max, label = "Skills", className }: SkillListProps) {
  if (skills.length === 0) return null;
  const shown = max !== undefined ? skills.slice(0, max) : skills;
  const hidden = skills.length - shown.length;
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {shown.map((skill) => (
        <li key={skill.id}>
          <Badge variant="muted" className="font-normal">
            {skill.name}
          </Badge>
        </li>
      ))}
      {hidden > 0 ? (
        <li>
          <Badge variant="outline" className="font-normal text-muted-foreground">
            +{hidden} more
          </Badge>
        </li>
      ) : null}
    </ul>
  );
}
