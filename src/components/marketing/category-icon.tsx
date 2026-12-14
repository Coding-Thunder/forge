import { createElement } from "react";
import { categoryIcon } from "@/lib/domain/category-icons";

/** A category's icon from the safe icon map (unknown names fall back to a briefcase). Decorative. */
export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  return createElement(categoryIcon(name), { className, "aria-hidden": true });
}
