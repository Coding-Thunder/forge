import {
  AudioLines,
  Bot,
  BrainCircuit,
  Briefcase,
  Bug,
  Calculator,
  Camera,
  ChartColumn,
  Clapperboard,
  Cloud,
  CodeXml,
  Database,
  DraftingCompass,
  FileText,
  Film,
  Gamepad2,
  Globe,
  GraduationCap,
  Headset,
  HeartPulse,
  Landmark,
  Languages,
  Leaf,
  Megaphone,
  Mic,
  Network,
  Palette,
  PenLine,
  Presentation,
  Scale,
  ServerCog,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Sparkles,
  SquareKanban,
  Stethoscope,
  Truck,
  UsersRound,
  Video,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/**
 * Icons a category may use. `categories.icon` stores the lucide icon name in
 * kebab-case (the name lucide.dev and `lucide-react/dynamic` use). Admin
 * forms offer exactly this list; renderers call `categoryIcon(name)`, which
 * falls back to a briefcase for unknown names.
 */
export const CATEGORY_ICONS = {
  "audio-lines": AudioLines,
  bot: Bot,
  "brain-circuit": BrainCircuit,
  briefcase: Briefcase,
  bug: Bug,
  calculator: Calculator,
  camera: Camera,
  "chart-column": ChartColumn,
  clapperboard: Clapperboard,
  cloud: Cloud,
  "code-xml": CodeXml,
  database: Database,
  "drafting-compass": DraftingCompass,
  "file-text": FileText,
  film: Film,
  "gamepad-2": Gamepad2,
  globe: Globe,
  "graduation-cap": GraduationCap,
  headset: Headset,
  "heart-pulse": HeartPulse,
  landmark: Landmark,
  languages: Languages,
  leaf: Leaf,
  megaphone: Megaphone,
  mic: Mic,
  network: Network,
  palette: Palette,
  "pen-line": PenLine,
  presentation: Presentation,
  scale: Scale,
  "server-cog": ServerCog,
  "shield-check": ShieldCheck,
  "shopping-cart": ShoppingCart,
  smartphone: Smartphone,
  sparkles: Sparkles,
  "square-kanban": SquareKanban,
  stethoscope: Stethoscope,
  truck: Truck,
  "users-round": UsersRound,
  video: Video,
  wrench: Wrench,
} as const satisfies Record<string, LucideIcon>;

export type CategoryIconName = keyof typeof CATEGORY_ICONS;

export const CATEGORY_ICON_NAMES = Object.keys(CATEGORY_ICONS) as CategoryIconName[];

export const DEFAULT_CATEGORY_ICON: CategoryIconName = "briefcase";

export function isCategoryIconName(value: string): value is CategoryIconName {
  return Object.hasOwn(CATEGORY_ICONS, value);
}

export function categoryIcon(name: string | null | undefined): LucideIcon {
  return name && isCategoryIconName(name) ? CATEGORY_ICONS[name] : CATEGORY_ICONS[DEFAULT_CATEGORY_ICON];
}
