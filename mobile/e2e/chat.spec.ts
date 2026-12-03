import { expect, test, type Page } from "@playwright/test";

const API = "https://pocket-agent-api.vercel.app";
const ndjson = (events: object[]) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";

async function mockHealth(page: Page, byok = true) {
  await page.route(`${API}/health`, (r) =>
    r.fulfill({ json: { ok: true, model: "openrouter-byok:openrouter/free", byok, tools: ["calculator"], clientTools: [] } }),
  );
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("shows the model and the bring-your-own-key hint on a fresh install", async ({ page }) => {
  await mockHealth(page);
  await page.goto("/");
  await expect(page.getByText("Free models · tools on")).toBeVisible();
  await expect(page.getByText("Add your free OpenRouter key to try it")).toBeVisible();
});

test("streams an answer with a tool call and cost", async ({ page }) => {
  await mockHealth(page, false);
  let body: any;
  await page.route(`${API}/chat`, async (r) => {
    body = r.request().postDataJSON();
    await r.fulfill({
      contentType: "application/x-ndjson",
      body: ndjson([
        { type: "tool_call", id: "t1", name: "calculator", input: { expression: "6*7" } },
        { type: "tool_result", id: "t1", ok: true, output: { expression: "6*7", result: 42 }, ms: 3 },
        { type: "text", delta: "The answer is " },
        { type: "text", delta: "**42**." },
        { type: "done", stopReason: "end_turn", usage: { input: 120, output: 12 }, model: "openrouter/free", costUsd: 0 },
      ]),
    });
  });
  await page.goto("/");
  await page.getByPlaceholder("Ask anything…").fill("What is 6*7?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The answer is")).toBeVisible();
  await expect(page.getByText("42", { exact: true })).toBeVisible();
  await expect(page.getByText("calculator")).toBeVisible();
  expect(body.messages.at(-1)).toEqual({ role: "user", content: "What is 6*7?" });
});

test("explains a missing key instead of failing silently", async ({ page }) => {
  await mockHealth(page);
  await page.route(`${API}/chat`, (r) =>
    r.fulfill({ status: 401, json: { error: "needs a key", code: "needs_key" } }),
  );
  await page.goto("/");
  await page.getByPlaceholder("Ask anything…").fill("hi");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/needs a model key/i)).toBeVisible();
});
