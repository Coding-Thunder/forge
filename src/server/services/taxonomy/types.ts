/** A category as returned by the taxonomy read service. */
export interface CategoryDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Lucide icon name in kebab-case; render with `categoryIcon()` from @/lib/domain/category-icons. */
  icon: string;
  order: number;
  isActive: boolean;
}

/** A skill as returned by the taxonomy read service. */
export interface SkillDTO {
  id: string;
  name: string;
  slug: string;
  categoryId: string;
  isActive: boolean;
}
