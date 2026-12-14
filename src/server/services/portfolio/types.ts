import type { FileRefDTO } from "@/server/storage";

/** A portfolio project as the owner's screens show it (F3). */
export interface PortfolioProjectDTO {
  id: string;
  title: string;
  description: string;
  category: { id: string; name: string } | null;
  skills: { id: string; name: string }[];
  images: FileRefDTO[];
  link: string | null;
  /** ISO date, or null. */
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OwnPortfolioDTO {
  items: PortfolioProjectDTO[];
  /** Projects kept (deleted ones excluded). */
  total: number;
  /** Most projects allowed. */
  limit: number;
}
