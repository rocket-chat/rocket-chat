"use client";

import React from "react";
import { useShallow } from "zustand/react/shallow";
import { HARNESS_TITLES, planUsageFor, seenAgo, usePlanUsage, WINDOW_LABELS, windowSummary, type HarnessQuota } from "../lib/harness";
import { useMissionStore } from "../lib/store";
import type { HarnessKind } from "../types/mission";

export interface SessionPlan {
  /** The harness running the session ("" when it runs the platform's own loop). */
  kind: string;
  /** The plan's windows: live while a turn reports them, else as last stored; null when never seen. */
  quota: HarnessQuota | null;
}

/** The person's plan behind the open session's harness, live or as last reported. */
export function useSessionPlan(): SessionPlan {
  const { live, agentHarness, isExecuting } = useMissionStore(
    useShallow((state) => ({
      live: state.harnessStatus,
      agentHarness: state.inferenceMode === "agent" ? state.activeAgent?.harness ?? null : null,
      isExecuting: state.isExecuting,
    })),
  );
  const kind = live?.kind || agentHarness?.kind || "";
  // Reloaded when a turn ends: it may have reported newer figures.
  const stored = usePlanUsage(Boolean(kind), isExecuting);
  const liveQuota = live?.quota && Object.keys(live.quota.windows ?? {}).length > 0 ? live.quota : null;
  return { kind, quota: liveQuota ?? planUsageFor(stored, kind, agentHarness?.host)?.quota ?? null };
}

/** The usage panel's view of the plan: each window, and when the CLI last reported it. */
export const PlanUsageSection: React.FC = () => {
  const { kind, quota } = useSessionPlan();
  if (!kind) return null;
  const windows = Object.entries(quota?.windows ?? {});
  const title = HARNESS_TITLES[kind as HarnessKind] ?? kind;
  return (
    <div data-testid="session-usage-plan">
      <h3 className="mb-1 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">Plan usage · {title}</h3>
      {windows.length === 0 ? (
        <p className="text-[11px] text-neutral-500">Not reported yet: {title} reports it during a turn on your plan.</p>
      ) : (
        <>
          <ul className="space-y-0.5 text-[11px]">
            {windows.map(([name, window]) => (
              <li key={name} className="flex items-center justify-between gap-3">
                <span className="text-neutral-600 dark:text-neutral-300">{WINDOW_LABELS[name] ?? name}</span>
                <span className="font-mono text-foreground">{windowSummary(window) || "unknown"}</span>
              </li>
            ))}
          </ul>
          <p data-testid="session-usage-plan-seen" className="mt-1 text-[11px] text-neutral-500">
            Last reported {seenAgo(quota?.as_of) || "at an unknown time"}; use of your plan elsewhere is not counted until then.
          </p>
        </>
      )}
    </div>
  );
};
