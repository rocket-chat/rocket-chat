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
    await harnessSettings(request, { enabled_kinds: ["claude_code"] });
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
