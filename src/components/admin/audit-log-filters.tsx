"use client";

import { useId, useState } from "react";
import type * as React from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { useUrlParams } from "@/components/shared/use-url-params";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Filters for /admin/audit-logs: actor, action prefix, target user and an India-date range. */

const FIELDS = ["actor", "action", "target", "from", "to"] as const;
type FilterKey = (typeof FIELDS)[number];

export function AuditLogFilters({ initial }: { initial: Partial<Record<FilterKey, string>> }) {
  const { setParams, isPending } = useUrlParams();
  const id = useId();
  const [values, setValues] = useState<Record<FilterKey, string>>({
    actor: initial.actor ?? "",
    action: initial.action ?? "",
    target: initial.target ?? "",
    from: initial.from ?? "",
    to: initial.to ?? "",
  });
  const hasAny = FIELDS.some((key) => Boolean(initial[key]));
  const set = (key: FilterKey) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  return (
    <form
      role="search"
      aria-label="Filter audit log"
      className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto_auto_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        setParams(Object.fromEntries(FIELDS.map((key) => [key, values[key].trim() || null])));
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-actor`}>Actor</Label>
        <Input id={`${id}-actor`} value={values.actor} onChange={set("actor")} placeholder="Email or user id" autoComplete="off" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-action`}>Action starts with</Label>
        <Input id={`${id}-action`} value={values.action} onChange={set("action")} placeholder="user. or payments.refund" autoComplete="off" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-target`}>Target user</Label>
        <Input id={`${id}-target`} value={values.target} onChange={set("target")} placeholder="Email or user id" autoComplete="off" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-from`}>From</Label>
        <Input id={`${id}-from`} type="date" value={values.from} onChange={set("from")} className="lg:w-40" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-to`}>To</Label>
        <Input id={`${id}-to`} type="date" value={values.to} onChange={set("to")} className="lg:w-40" />
      </div>
      <div className="flex items-end gap-2">
        <Button type="submit" disabled={isPending}>
          <SearchIcon data-icon="inline-start" aria-hidden />
          Apply
        </Button>
        {hasAny ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setValues({ actor: "", action: "", target: "", from: "", to: "" });
              setParams(Object.fromEntries(FIELDS.map((key) => [key, null])));
            }}
          >
            <XIcon data-icon="inline-start" aria-hidden />
            Clear
          </Button>
        ) : null}
      </div>
    </form>
  );
}
