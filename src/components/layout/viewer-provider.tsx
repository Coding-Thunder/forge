"use client";

import { createContext, useContext, useMemo } from "react";
import type * as React from "react";
import type { ClientViewer } from "@/components/layout/client-viewer";

export type { ClientViewer, ClientSupportView } from "@/components/layout/client-viewer";

export interface ViewerContextValue {
  /** The signed-in user (the target user during support view), or null for visitors. */
  viewer: ClientViewer | null;
  /** True during an administrative support view: hide or disable every mutation control. */
  readOnly: boolean;
}

const ViewerContext = createContext<ViewerContextValue>({ viewer: null, readOnly: false });

/**
 * Makes the viewer available to client components. Layouts render it with
 * `toClientViewer(viewer)`; pages outside a provider see `{ viewer: null, readOnly: false }`.
 */
export function ViewerProvider({ viewer, children }: { viewer: ClientViewer | null; children: React.ReactNode }) {
  const value = useMemo<ViewerContextValue>(() => ({ viewer, readOnly: Boolean(viewer?.supportView) }), [viewer]);
  return <ViewerContext.Provider value={value}>{children}</ViewerContext.Provider>;
}

export function useViewer(): ViewerContextValue {
  return useContext(ViewerContext);
}
