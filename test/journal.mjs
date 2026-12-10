import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { hash, secret } from "../lib/store.mjs";

test("mobile journal and OAuth MCP client share one private timeline", async (t) => {
  const port = 3417,
    origin = "http://localhost:" + port;
  const server = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      PUBLIC_ORIGIN: origin,
      DATABASE_URL: "",
      JOURNAL_DATA: await mkdtemp(tmpdir() + "/daybook-"),
    },
    stdio: "inherit",
  });
  t.after(() => server.kill());
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Server exited");
    if (
      await fetch(origin)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(250);
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "UTC",
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  assert.equal(
    await page
      .locator(".write")
      .evaluate((form) => getComputedStyle(form).animationName),
    "journal-rise",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await page
      .locator(".write")
      .evaluate((form) => getComputedStyle(form).animationName),
    "none",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page
    .getByLabel("Activity", { exact: true })
    .fill("Walked by the river.");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByText("Walked by the river.", { exact: true }).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByText("Add a mood to a check-in").waitFor();
  const redirect = "http://localhost:49152/callback";
  const clientInfo = await fetch(origin + "/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Journal test client",
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
    }),
  }).then((r) => r.json());
  assert(clientInfo.client_id);
  const verifier = secret(),
    mcp = origin + "/mcp";
  const scopes = [
    "activity:add",
    "activity:read",
    "activity:edit",
    "activity:delete",
  ];
  const query = new URLSearchParams({
    client_id: clientInfo.client_id,
    redirect_uri: redirect,
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: hash(verifier),
    scope: scopes.join(" "),
    resource: mcp,
    state: "journal-test",
  });
  const consent = await page.request.get(origin + "/authorize?" + query);
  const nonce = (await consent.text()).match(/name="id" value="([^"]+)"/)?.[1];
  assert(nonce, "Consent screen loaded");
  const approval = await page.request.post(origin + "/consent", {
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    data: new URLSearchParams([
      ["id", nonce],
      ["choice", "allow"],
      ...scopes.map((scope) => ["scope", scope]),
    ]).toString(),
    maxRedirects: 0,
  });
  const callback = new URL(approval.headers().location);
  assert.equal(callback.searchParams.get("state"), "journal-test");
  const token = await fetch(origin + "/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientInfo.client_id,
      redirect_uri: redirect,
      code_verifier: verifier,
      code: callback.searchParams.get("code"),
      resource: mcp,
    }),
  }).then((r) => r.json());
  assert(token.access_token);
  const client = new Client({ name: "integration", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(mcp), {
      requestInit: {
        headers: { Authorization: "Bearer " + token.access_token },
      },
    }),
  );
  assert.deepEqual(
    (await client.listTools()).tools.map((v) => v.name),
    [
      "log_activity",
      "list_activities",
      "get_activity_stats",
      "update_activity",
      "delete_activity",
    ],
  );
  const input = {
    name: "log_activity",
    arguments: {
      text: "Practiced English",
      occurred_at: "2025-03-01T20:00:00Z",
      mood: "Good",
      request_id: randomUUID(),
    },
  };
  const first = await client.callTool(input);
  assert(!first.isError);
  assert.deepEqual((await client.callTool(input)).content, first.content);
  const call = async (name, args) => {
    const response = await client.callTool({ name, arguments: args });
    assert(!response.isError, JSON.stringify(response.content));
    return JSON.parse(response.content[0].text);
  };
  const listed = await call("list_activities", {
    from: "2025-03-01",
    through: "2025-03-01",
  });
  assert.equal(listed.entries[0].mood, "Good");
  const stats = await call("get_activity_stats", {
    from: "2025-03-01",
    through: "2025-03-01",
  });
  assert.equal(stats.mood_percentages.Good, 100);
  const temporary = await call("log_activity", {
    text: "Temporary test entry",
    request_id: randomUUID(),
  });
  const updated = await call("update_activity", {
    id: temporary.id,
    mood: "Okay",
  });
  assert.equal(updated.mood, "Okay");
  assert.equal(
    (await call("delete_activity", { id: temporary.id, confirm: true }))
      .deleted,
    temporary.id,
  );
  assert.equal(
    (await (await page.request.get(origin + "/manifest.webmanifest")).json())
      .display,
    "standalone",
  );
  await page.reload();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: /Practiced English/ }).click();
  await page.getByRole("button", { name: /Journal test client/ }).click();
  await page.getByLabel("Activity time").fill("2025-02-28T20:00");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "All days" }).click();
  await page.getByText("February 2025").waitFor();
  const other = await browser.newContext();
  await other.request.post(origin + "/api/session", { data: { zone: "UTC" } });
  assert.equal(
    (await (await other.request.get(origin + "/api/journal")).json()).entries
      .length,
    0,
  );
  const id = JSON.parse(first.content[0].text).id;
  assert.equal(
    (
      await other.request.patch(origin + "/api/entries/" + id, {
        data: { text: "Another account", occurred_at: "2025-01-01T00:00:00Z" },
      })
    ).status(),
    404,
  );
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export journal/ }).click();
  assert.equal((await download).suggestedFilename(), "daybook.md");
  await page.getByRole("button", { name: "Revoke" }).click();
  await page
    .getByRole("button", { name: "Revoke" })
    .waitFor({ state: "hidden" });
  await assert.rejects(client.callTool(input));
  await client.close();
  await page.getByRole("button", { name: "Create journal key" }).click();
  const recovery = await page
    .getByLabel("Private journal key", { exact: true })
    .inputValue();
  await other.request.post(origin + "/api/restore", {
    data: { key: recovery },
  });
  assert.equal(
    (await (await other.request.get(origin + "/api/journal")).json()).entries
      .length,
    2,
  );
  await page.getByRole("button", { name: "Today", exact: true }).click();
  const longNote = "Notes from the afternoon. ".repeat(150);
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await page.getByLabel("Activity", { exact: true }).fill(longNote);
  await page.getByRole("button", { name: "Great", exact: true }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByText(longNote.trim(), { exact: true }).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByText("100%", { exact: false }).waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Today", exact: true }).click();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.clock.setFixedTime(new Date("2030-01-01T06:00:00Z"));
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("switch", { name: "Start of day" }).check();
  await page.getByText("Start your day with a check-in.").waitFor();
  await page
    .locator(".reminder-banner")
    .getByRole("button", { name: "Check in" })
    .click();
  await page.getByLabel("Activity", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  assert(await page.getByRole("switch", { name: "Start of day" }).isChecked());
  assert.equal(await page.locator(".reminder-banner").count(), 0);
});
