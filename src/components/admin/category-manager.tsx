"use client";

import { useState, useTransition } from "react";
import type * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, TagsIcon } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { SelectField, SwitchField, TextField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { ToneBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CATEGORY_ICONS, CATEGORY_ICON_NAMES, DEFAULT_CATEGORY_ICON, isCategoryIconName } from "@/lib/domain/category-icons";
import { LIMITS } from "@/lib/domain/limits";
import { formatNumber, pluralize } from "@/lib/format";
import { categoryFormSchema, skillFormSchema } from "@/lib/validation/admin";
import { objectIdSchema } from "@/lib/validation/common";
import {
  createCategoryAction,
  createSkillAction,
  moveCategoryAction,
  setCategoryActiveAction,
  setSkillActiveAction,
  updateCategoryAction,
  updateSkillAction,
} from "@/server/actions/admin/taxonomy";
import type { AdminCategoryDTO, AdminSkillDTO } from "@/server/services/taxonomy/admin";

/** A category's icon by name (falls back to the default icon). */
function CategoryGlyph({ name, className }: { name: string | null; className?: string }) {
  const Icon = CATEGORY_ICONS[name && isCategoryIconName(name) ? name : DEFAULT_CATEGORY_ICON];
  return <Icon className={className} aria-hidden />;
}

/**
 * Categories and skills editor on /admin/categories (F8). Deactivating hides
 * an entry from pickers and public lists; existing jobs and profiles keep it.
 */

const ICON_OPTIONS = CATEGORY_ICON_NAMES.map((name) => ({
  value: name,
  label: name.replace(/-/g, " ").replace(/^./, (first) => first.toUpperCase()),
}));

const categoryEditorSchema = categoryFormSchema.extend({ categoryId: objectIdSchema.optional() });
type CategoryEditorInput = z.input<typeof categoryEditorSchema>;
type CategoryEditorValues = z.output<typeof categoryEditorSchema>;

function CategoryDialog({ category, trigger }: { category: AdminCategoryDTO | null; trigger: React.ReactElement }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const defaults: CategoryEditorInput = category
    ? {
        categoryId: category.id,
        name: category.name,
        slug: category.slug,
        description: category.description,
        icon: category.icon,
        isActive: category.isActive,
      }
    : { name: "", slug: "", description: "", icon: DEFAULT_CATEGORY_ICON, isActive: true };
  const form = useForm<CategoryEditorInput, unknown, CategoryEditorValues>({
    resolver: zodResolver(categoryEditorSchema),
    defaultValues: defaults,
  });
  const iconName = useWatch({ control: form.control, name: "icon" });

  const onValid = () =>
    startTransition(async () => {
      const raw = form.getValues();
      const fields = { name: raw.name, slug: raw.slug, description: raw.description, icon: raw.icon, isActive: raw.isActive };
      const result = category
        ? await updateCategoryAction({ ...fields, categoryId: category.id })
        : await createCategoryAction(fields);
      if (handleActionResult(result, { form })) {
        setOpen(false);
        if (!category) form.reset(defaults);
      }
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset(defaults);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{category ? "Edit category" : "New category"}</DialogTitle>
          <DialogDescription>
            {category
              ? "Changing the slug changes the category's public address."
              : "New categories appear in pickers and on the categories page when active."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
          <TextField control={form.control} name="name" label="Name" maxLength={LIMITS.category.nameMax} />
          <TextField
            control={form.control}
            name="slug"
            label="Slug"
            optional
            description="Lowercase letters, numbers and hyphens. Leave empty to use the name."
            maxLength={LIMITS.category.slugMax}
          />
          <TextareaField
            control={form.control}
            name="description"
            label="Description"
            optional
            rows={3}
            maxLength={LIMITS.category.descriptionMax}
          />
          <div className="flex items-end gap-3">
            <SelectField control={form.control} name="icon" label="Icon" options={ICON_OPTIONS} className="flex-1" />
            <span className="mb-1 flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/50">
              <CategoryGlyph name={typeof iconName === "string" ? iconName : null} className="size-4 text-foreground" />
            </span>
          </div>
          <SwitchField control={form.control} name="isActive" label="Active" description="Shown in pickers and public lists." />
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Saving">
              {category ? "Save category" : "Create category"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const skillEditorSchema = skillFormSchema.extend({ skillId: objectIdSchema.optional() });
type SkillEditorInput = z.input<typeof skillEditorSchema>;
type SkillEditorValues = z.output<typeof skillEditorSchema>;

function SkillDialog({
  skill,
  categoryId,
  categories,
  trigger,
}: {
  skill: AdminSkillDTO | null;
  categoryId: string;
  categories: AdminCategoryDTO[];
  trigger: React.ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const defaults: SkillEditorInput = skill
    ? { skillId: skill.id, name: skill.name, slug: skill.slug, categoryId: skill.categoryId, isActive: skill.isActive }
    : { name: "", slug: "", categoryId, isActive: true };
  const form = useForm<SkillEditorInput, unknown, SkillEditorValues>({
    resolver: zodResolver(skillEditorSchema),
    defaultValues: defaults,
  });
  const onValid = () =>
    startTransition(async () => {
      const raw = form.getValues();
      const fields = { name: raw.name, slug: raw.slug, categoryId: raw.categoryId, isActive: raw.isActive };
      const result = skill ? await updateSkillAction({ ...fields, skillId: skill.id }) : await createSkillAction(fields);
      if (handleActionResult(result, { form })) {
        setOpen(false);
        if (!skill) form.reset(defaults);
      }
    });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset(defaults);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{skill ? "Edit skill" : "New skill"}</DialogTitle>
          <DialogDescription>Skill slugs are unique across all categories.</DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
          <TextField control={form.control} name="name" label="Name" maxLength={LIMITS.skill.nameMax} />
          <TextField
            control={form.control}
            name="slug"
            label="Slug"
            optional
            description="Leave empty to use the name."
            maxLength={LIMITS.skill.slugMax}
          />
          <SelectField
            control={form.control}
            name="categoryId"
            label="Category"
            options={categories.map((category) => ({ value: category.id, label: category.name }))}
          />
          <SwitchField control={form.control} name="isActive" label="Active" description="Offered in skill pickers." />
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Saving">
              {skill ? "Save skill" : "Create skill"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveButtons({ category, first, last }: { category: AdminCategoryDTO; first: boolean; last: boolean }) {
  const [isPending, startTransition] = useTransition();
  const move = (direction: "UP" | "DOWN") =>
    startTransition(async () => {
      handleActionResult(await moveCategoryAction({ categoryId: category.id, direction }), { success: false });
    });
  return (
    <div className="flex gap-1">
      <Button variant="ghost" size="icon-sm" disabled={first || isPending} onClick={() => move("UP")} aria-label={`Move ${category.name} up`}>
        <ArrowUpIcon aria-hidden />
      </Button>
      <Button variant="ghost" size="icon-sm" disabled={last || isPending} onClick={() => move("DOWN")} aria-label={`Move ${category.name} down`}>
        <ArrowDownIcon aria-hidden />
      </Button>
    </div>
  );
}

function ActiveToggle({
  kind,
  id,
  name,
  isActive,
}: {
  kind: "category" | "skill";
  id: string;
  name: string;
  isActive: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  if (!isActive) {
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            const result =
              kind === "category"
                ? await setCategoryActiveAction({ categoryId: id, isActive: true })
                : await setSkillActiveAction({ skillId: id, isActive: true });
            handleActionResult(result);
          })
        }
      >
        Activate
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" size="sm">
          Deactivate
        </Button>
      }
      title={`Deactivate ${name}?`}
      description={
        kind === "category"
          ? "It disappears from pickers and public lists. Jobs and profiles that use it keep it, and you can activate it again."
          : "It disappears from skill pickers. Jobs and profiles that list it keep it, and you can activate it again."
      }
      confirmLabel="Deactivate"
      onConfirm={async () => {
        const result =
          kind === "category"
            ? await setCategoryActiveAction({ categoryId: id, isActive: false })
            : await setSkillActiveAction({ skillId: id, isActive: false });
        return handleActionResult(result);
      }}
    />
  );
}

export function CategoryManager({ categories, skills }: { categories: AdminCategoryDTO[]; skills: AdminSkillDTO[] }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {pluralize(categories.length, "category", "categories")} · {pluralize(skills.length, "skill")}. Order here is the
          order on the categories page.
        </p>
        <CategoryDialog
          category={null}
          trigger={
            <Button>
              <PlusIcon data-icon="inline-start" aria-hidden />
              New category
            </Button>
          }
        />
      </div>
      {categories.length === 0 ? (
        <EmptyState
          icon={TagsIcon}
          title="No categories yet"
          description="Create the first category. Jobs and freelancer profiles are organised by category."
        />
      ) : (
        <ul className="space-y-3">
          {categories.map((category, index) => {
            const own = skills.filter((skill) => skill.categoryId === category.id);
            return (
              <li key={category.id} className="rounded-xl border bg-card">
                <div className="flex flex-wrap items-start gap-3 p-4">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <CategoryGlyph name={category.icon} className="size-5 text-foreground" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-foreground">{category.name}</h3>
                      {category.isActive ? null : <ToneBadge tone="neutral">Inactive</ToneBadge>}
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">/{category.slug}</p>
                    {category.description ? <p className="text-sm text-muted-foreground">{category.description}</p> : null}
                    <p className="type-caption text-muted-foreground">
                      {formatNumber(category.activeSkillCount)} of {pluralize(category.skillCount, "skill")} active ·{" "}
                      {pluralize(category.jobCount.genuine, "genuine job")}
                      {category.jobCount.sample > 0 ? ` · ${pluralize(category.jobCount.sample, "sample job")}` : null}
                    </p>
                  </div>
                  {/* Below sm the actions take a row of their own under the text, so the text keeps the card's width. */}
                  <div className="flex w-full flex-wrap items-center gap-1 pl-13 sm:w-auto sm:pl-0">
                    <MoveButtons category={category} first={index === 0} last={index === categories.length - 1} />
                    <CategoryDialog
                      category={category}
                      trigger={
                        <Button variant="ghost" size="sm">
                          <PencilIcon data-icon="inline-start" aria-hidden />
                          Edit
                        </Button>
                      }
                    />
                    <ActiveToggle kind="category" id={category.id} name={category.name} isActive={category.isActive} />
                  </div>
                </div>
                <details className="group border-t">
                  <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-muted-foreground select-none hover:text-foreground">
                    Skills ({own.length})
                  </summary>
                  <div className="space-y-2 px-4 pb-4">
                    {own.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No skills in this category yet.</p>
                    ) : (
                      <ul className="divide-y rounded-lg border">
                        {own.map((skill) => (
                          <li key={skill.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                            <span className="min-w-0 flex-1 text-sm text-foreground">
                              {skill.name} <span className="font-mono text-xs text-muted-foreground">{skill.slug}</span>
                            </span>
                            {skill.isActive ? null : <ToneBadge tone="neutral">Inactive</ToneBadge>}
                            <SkillDialog
                              skill={skill}
                              categoryId={category.id}
                              categories={categories}
                              trigger={
                                <Button variant="ghost" size="sm">
                                  Edit
                                </Button>
                              }
                            />
                            <ActiveToggle kind="skill" id={skill.id} name={skill.name} isActive={skill.isActive} />
                          </li>
                        ))}
                      </ul>
                    )}
                    <SkillDialog
                      skill={null}
                      categoryId={category.id}
                      categories={categories}
                      trigger={
                        <Button variant="outline" size="sm">
                          <PlusIcon data-icon="inline-start" aria-hidden />
                          Add skill
                        </Button>
                      }
                    />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
