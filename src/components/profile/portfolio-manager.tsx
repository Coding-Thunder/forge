"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FolderOpenIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { PortfolioProjectCard } from "@/components/profile/portfolio-project-card";
import { PortfolioProjectForm } from "@/components/profile/portfolio-project-form";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deletePortfolioProjectAction } from "@/server/actions/portfolio";
import type { OwnPortfolioDTO, PortfolioProjectDTO } from "@/server/services/portfolio/types";
import type { TaxonomyOptionsDTO } from "@/server/services/profile/types";

/** Deletes one project after confirmation (soft delete: proposals that showed it stop showing it). */
export function DeleteProjectButton({ project, onDeleted }: { project: PortfolioProjectDTO; onDeleted: () => void }) {
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="ghost" size="sm">
          <Trash2Icon data-icon="inline-start" aria-hidden />
          Delete
          <span className="sr-only"> {project.title}</span>
        </Button>
      }
      title="Delete this project?"
      description={`"${project.title}" will be removed from your portfolio and from any proposals that show it. This can't be undone.`}
      confirmLabel="Delete project"
      destructive
      onConfirm={async () => {
        const result = await deletePortfolioProjectAction({ projectId: project.id });
        if (!handleActionResult(result)) return false;
        onDeleted();
        return true;
      }}
    />
  );
}

/** The portfolio page: project cards with edit and delete, and an "Add project" dialog (at most `limit` projects). */
export function PortfolioManager({ portfolio, taxonomy }: { portfolio: OwnPortfolioDTO; taxonomy: TaxonomyOptionsDTO }) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [editing, setEditing] = useState<PortfolioProjectDTO | "new" | null>(null);
  const full = portfolio.total >= portfolio.limit;
  const refresh = () => router.refresh();

  const addButton = (
    <Button type="button" onClick={() => setEditing("new")} disabled={full || readOnly}>
      <PlusIcon data-icon="inline-start" aria-hidden />
      Add project
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          <span className="type-figure font-medium text-foreground">{portfolio.total}</span> of {portfolio.limit} projects
          {full ? ". Delete a project to add another." : ""}
        </p>
        {portfolio.total > 0 ? addButton : null}
      </div>

      {portfolio.items.length === 0 ? (
        <EmptyState
          icon={FolderOpenIcon}
          title="No projects yet"
          description="Add work you are proud of: clients look at past projects before they invite or hire, and you can attach projects to proposals."
          action={addButton}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {portfolio.items.map((project) => (
            <li key={project.id} className="min-w-0">
              <PortfolioProjectCard
                project={project}
                className="h-full"
                actions={
                  readOnly ? null : (
                    <>
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(project)}>
                        <PencilIcon data-icon="inline-start" aria-hidden />
                        Edit
                        <span className="sr-only"> {project.title}</span>
                      </Button>
                      <DeleteProjectButton project={project} onDeleted={refresh} />
                    </>
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add a project" : "Edit project"}</DialogTitle>
            <DialogDescription>Show the work, your part in it and the result. Images are optional.</DialogDescription>
          </DialogHeader>
          {editing !== null ? (
            <PortfolioProjectForm
              key={editing === "new" ? "new" : editing.id}
              project={editing === "new" ? null : editing}
              taxonomy={taxonomy}
              onCancel={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                refresh();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
