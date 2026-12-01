import type { HarnessKind } from "../types/mission";

/** A model a harness CLI can run (`/v1/harness`). */
export interface HarnessModel {
  id: string;
  aliases: string[];
  title: string;
  small: boolean;
}

export interface HarnessKindInfo {
  kind: HarnessKind;
  title: string;
  provider: string;
  enabled: boolean;
  problem: string | null;
  models: HarnessModel[];
}

export interface HarnessOverview {
  kinds: HarnessKindInfo[];
  hosts: string[];
  subscriptions_allowed: boolean;
  subscriptions_in_sandboxes: boolean;
  org_keys: boolean;
  terms_version: string;
  terms_text: string;
}

export interface QuotaWindow {
  utilization?: number;
  resets_at?: number;
  status?: string;
}

export interface HarnessQuota {
  plan?: string;
  windows?: Record<string, QuotaWindow>;
  overage?: string;
  expires_at?: string;
  as_of?: number;
}

export interface Subscription {
  id: string;
  provider: string;
  label: string;
  fingerprint: string;
  created_at: number;
  terms_accepted: boolean;
  quota: HarnessQuota | null;
}

export interface Runner {
  id: string;
  name: string;
  version: string;
  isolation: string;
  online: boolean;
  capabilities: Record<string, unknown>;
  last_seen_at: number;
  created_at: number;
}

export interface RunnerCreated {
  runner: Runner;
  token: string;
  install_command: string;
  connect_command: string;
}

async function detailOf(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { detail?: unknown };
  return typeof body.detail === "string" ? body.detail : fallback;
}

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await detailOf(res, "The request failed."));
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export async function fetchHarnessOverview(): Promise<HarnessOverview | null> {
  const res = await fetch("/v1/harness");
  return res.ok ? ((await res.json()) as HarnessOverview) : null;
}

export const listSubscriptions = () => send<Subscription[]>("/v1/harness/subscriptions", "GET");
export const connectSubscription = (token: string, label: string, acceptTerms: boolean) =>
  send<Subscription>("/v1/harness/subscriptions", "POST", { provider: "anthropic", token, label, accept_terms: acceptTerms });
export const acceptSubscriptionTerms = (id: string) => send<Subscription>(`/v1/harness/subscriptions/${id}/accept-terms`, "POST");
export const disconnectSubscription = (id: string) => send<void>(`/v1/harness/subscriptions/${id}`, "DELETE");

export const listRunners = () => send<Runner[]>("/v1/harness/runners", "GET");
export const createRunner = (name: string) => send<RunnerCreated>("/v1/harness/runners", "POST", { name });
export const removeRunner = (id: string) => send<void>(`/v1/harness/runners/${id}`, "DELETE");

export const HARNESS_TITLES: Record<HarnessKind, string> = { claude_code: "Claude Code", codex: "Codex" };

/** "36% · resets 14:00" for a quota window, or "" when unknown. */
export function windowSummary(window: QuotaWindow | undefined): string {
  if (!window || window.utilization === undefined) return "";
  const reset = window.resets_at ? ` · resets ${new Date(window.resets_at * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  return `${Math.round(window.utilization)}%${reset}`;
}

export const WINDOW_LABELS: Record<string, string> = {
  five_hour: "5 hours",
  seven_day: "7 days",
  primary: "Short window",
  secondary: "Weekly",
};
