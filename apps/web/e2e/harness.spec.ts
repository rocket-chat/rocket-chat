import { test, expect, type APIRequestContext } from "@playwright/test";

const API = "http://localhost:8000";

async function harnessSettings(request: APIRequestContext, config: Record<string, unknown>): Promise<void> {
  const saved = await request.put(`${API}/v1/admin/settings/harness`, { data: { config } });
  expect(saved.ok()).toBeTruthy();
}

test.describe("External harnesses", () => {
  test.afterEach(async ({ request }) => {
    await harnessSettings(request, {});
    for (const item of await (await request.get(`${API}/v1/harness/subscriptions`)).json()) {
      await request.delete(`${API}/v1/harness/subscriptions/${item.id}`);
    }
    for (const runner of await (await request.get(`${API}/v1/harness/runners`)).json()) {
      await request.delete(`${API}/v1/harness/runners/${runner.id}`);
    }
  });

  test("an agent's runtime is chosen in the editor and saved", async ({ page, request }) => {
    await harnessSettings(request, { blocked_kinds: ["codex"] });
    const agentName = `Claude engineer ${Date.now()}`;
    try {
      await page.goto("/settings/agents");
      await page.getByTestId("agent-new").click();
      await page.getByTestId("agent-name").fill(agentName);
      await page.getByTestId("agent-section-runtime").click();
      await expect(page.getByTestId("runtime-codex")).toBeDisabled();
      await page.getByTestId("runtime-claude_code").check();
      await expect(page.getByTestId("runtime-subscription-notice")).toBeVisible();
      await page.getByTestId("runtime-auth").selectOption("api_key");
      await expect(page.getByTestId("runtime-subscription-notice")).toHaveCount(0);
      await page.getByTestId("runtime-model").selectOption("opus");
      await page.getByTestId("runtime-fallback").selectOption("native");
      await page.getByTestId("agent-save").click();
      await expect(page.getByTestId("agent-save")).toHaveText(/Saved/);

      const agents = await (await page.request.get("/v1/agents")).json();
      const saved = agents.find((a: { name: string }) => a.name === agentName);
      expect(saved.harness).toMatchObject({ kind: "claude_code", auth: "api_key", model: "opus", fallback: "native" });
    } finally {
      for (const agent of await (await request.get(`${API}/v1/agents`)).json()) {
        if (agent.name === agentName) await request.delete(`${API}/v1/agents/${agent.id}`);
      }
    }
  });

  test("choosing Claude Code says what is left to set up before it can run", async ({ page, request }) => {
    await harnessSettings(request, { allow_subscriptions: true });
    await page.goto("/settings/agents");
    await page.getByTestId("agent-new").click();
    await page.getByTestId("agent-section-runtime").click();
    await page.getByTestId("runtime-claude_code").check();

    // Subscriptions stay out of this deployment's sandboxes: the agent starts on a runner.
    const readiness = page.getByTestId("runtime-readiness");
    await expect(page.getByTestId("runtime-host")).toHaveValue("runner");
    await expect(readiness).toHaveAttribute("data-ready", "false");
    await expect(page.getByTestId("readiness-runner")).toHaveAttribute("data-state", "todo");
    await expect(page.getByTestId("readiness-runner").getByRole("link")).toHaveAttribute("href", "/settings/user/harness");

    await page.getByTestId("runtime-host").selectOption("sandbox");
    await expect(page.getByTestId("readiness-subscription")).toContainText("only on runners");

    await page.getByTestId("runtime-auth").selectOption("api_key");
    await expect(page.getByTestId("readiness-api-key")).toHaveAttribute("data-state", "info");
    await expect(readiness).toHaveAttribute("data-ready", "true");

    const created = await request.post(`${API}/v1/harness/runners`, { data: { name: "Laptop" } });
    expect(created.ok()).toBeTruthy();
    await page.getByTestId("runtime-host").selectOption("runner");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("readiness-runner")).toContainText("Laptop is offline");
  });

  test("a subscription is connected only with the notice accepted, and shown by its fingerprint", async ({ page, request }) => {
    await harnessSettings(request, { allow_subscriptions: true });
    const token = "sk-ant-oat01-e2e-subscription-token-0123456789";
    await page.goto("/settings/user/harness");
    const panel = page.getByTestId("subscriptions-panel");
    await panel.getByTestId("subscription-token").fill(token);
    await expect(panel.getByTestId("subscription-connect")).toBeDisabled();
    await panel.getByTestId("subscription-accept").check();
    await panel.getByTestId("subscription-connect").click();
    await expect(panel.getByTestId("subscription-row")).toHaveCount(1);
    await expect(panel).not.toContainText(token);
  });

  test("plan usage says when the CLI last reported it, in settings and in the session header", async ({ page, request }) => {
    await harnessSettings(request, { allow_subscriptions: true });
    const asOf = Math.floor(Date.now() / 1000) - 12 * 60;
    const quota = { as_of: asOf, windows: { five_hour: { utilization: 24, status: "allowed" }, seven_day: { utilization: 54, status: "allowed" } } };
    await page.route("**/v1/harness/subscriptions", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: [{ id: "c1", provider: "anthropic", label: "Claude subscription", fingerprint: "sk-ant-…6789", created_at: asOf, terms_accepted: true, quota }] })
        : route.fallback(),
    );
    await page.route("**/v1/harness/quota", (route) =>
      route.fulfill({ json: [{ kind: "claude_code", title: "Claude Code", source: "subscription", name: "Claude subscription", quota }] }),
    );

    await page.goto("/settings/user/harness");
    await expect(page.getByTestId("subscription-quota")).toContainText("5 hours: 24%");
    await expect(page.getByTestId("subscription-quota-seen")).toContainText("12 min ago");

    const agentName = `Plan usage ${Date.now()}`;
    const created = await request.post(`${API}/v1/agents`, {
      data: { id: `plan-usage-${Date.now()}`, name: agentName, role_title: "Engineer", system_prompt: "x", sandbox_enabled: true, harness: { kind: "claude_code", auth: "api_key", host: "sandbox", model: "", fallback: "refuse" } },
    });
    expect(created.ok()).toBeTruthy();
    try {
      await page.goto("/");
      await page.getByTestId("agent-model-picker").click();
      await page.getByRole("button", { name: new RegExp(agentName) }).first().click();
      const chip = page.getByTestId("harness-chip");
      await expect(chip).toContainText("5 hours 24%");
      await expect(page.getByTestId("harness-chip-seen")).toHaveText("· 12 min ago");
      await expect(chip).toHaveAttribute("title", /Your plan, as of .* · 12 min ago/);
    } finally {
      for (const agent of await (await request.get(`${API}/v1/agents`)).json()) {
        if (agent.name === agentName) await request.delete(`${API}/v1/agents/${agent.id}`);
      }
    }
  });

  test("a runner's token and commands are shown once", async ({ page }) => {
    await page.goto("/settings/user/harness");
    const panel = page.getByTestId("runners-panel");
    await panel.getByTestId("runner-name").fill("Build box");
    await panel.getByTestId("runner-add").click();
    const created = panel.getByTestId("runner-created");
    await expect(created).toContainText("rocket-runner connect");
    await expect(created).toContainText("rcrun_");
    await expect(panel.getByTestId("runner-row")).toContainText("Build box");
    await page.reload();
    await expect(page.getByTestId("runner-created")).toHaveCount(0);
    await expect(page.getByTestId("runner-row")).toContainText("offline");
  });
});
