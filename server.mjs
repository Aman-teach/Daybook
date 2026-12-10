import express from "express";
import next from "next";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { DateTime } from "luxon";
import { openStore, hash, secret, fields } from "./lib/store.mjs";
import { installMcp } from "./lib/mcp.mjs";

const port = Number(process.env.PORT || 3000);
const origin = new URL(process.env.PUBLIC_ORIGIN || "http://localhost:" + port)
  .origin;
const web = next({ dev: process.env.NODE_ENV !== "production", port });
await web.prepare();
const store = await openStore();
const { query, save } = store;
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "128kb" }));
async function getOwner(req) {
  const token = req.headers.cookie?.match(
    /(?:^|; *)daybook=([A-Za-z0-9_-]+)/,
  )?.[1];
  if (token)
    return (
      await query(
        "SELECT owner FROM sessions WHERE token=$1 AND expires>now()",
        [hash(token)],
      )
    )[0]?.owner;
}
async function session(res, owner) {
  const token = secret();
  await query("INSERT INTO sessions VALUES($1,$2,now()+interval '365 days')", [
    hash(token),
    owner,
  ]);
  res.cookie("daybook", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    maxAge: 31536000000,
    path: "/",
  });
}
installMcp(app, store, origin, getOwner);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET" && !req.is("application/json"))
    return res.sendStatus(415);
  if (req.headers.origin && req.headers.origin !== origin)
    return res.sendStatus(403);
  next();
});
app.post("/api/session", async (req, res) => {
  if (await getOwner(req)) return res.json({});
  const owner = randomUUID();
  const zone = DateTime.now().setZone(req.body.zone).isValid
    ? req.body.zone
    : "UTC";
  await query("INSERT INTO owners(id,zone) VALUES($1,$2)", [
    owner,
    zone || "UTC",
  ]);
  await session(res, owner);
  res.json({});
});
app.post("/api/restore", async (req, res) => {
  const [row] = await query("SELECT id FROM owners WHERE recovery=$1", [
    hash(String(req.body.key)),
  ]);
  if (!row)
    return res.status(401).json({ error: "Journal key was not recognized." });
  await session(res, row.id);
  res.json({});
});
app.use("/api", async (req, res, next) => {
  req.owner = await getOwner(req);
  if (!req.owner) return res.sendStatus(401);
  next();
});
app.get("/api/journal", async (req, res) => {
  const [prefs] = await query("SELECT zone,theme FROM owners WHERE id=$1", [
    req.owner,
  ]);
  const entries = await query(
    "SELECT id,text,mood,occurred_at,source,client FROM entries WHERE owner=$1 ORDER BY occurred_at DESC,created_at DESC",
    [req.owner],
  );
  const connections = await query(
    "SELECT DISTINCT c.id,c.metadata->>'client_name' AS name FROM grants g JOIN clients c ON c.id=g.client WHERE owner=$1 AND expires>now()",
    [req.owner],
  );
  res.json({ prefs, entries, connections });
});
app.post("/api/entries", async (req, res) =>
  res.json(
    await save(
      req.owner,
      req.body,
      "You",
      "manual",
      z.string().uuid().parse(req.body.request_id),
    ),
  ),
);
app.patch("/api/entries/:id", async (req, res) => {
  const v = z
    .object(fields)
    .extend({ occurred_at: fields.occurred_at.unwrap() })
    .parse(req.body);
  const rows = await query(
    "UPDATE entries SET text=$1,mood=$2,occurred_at=$3 WHERE owner=$4 AND id=$5 RETURNING id",
    [v.text, v.mood || null, v.occurred_at, req.owner, req.params.id],
  );
  res.status(rows.length ? 200 : 404).json({});
});
app.delete("/api/entries/:id", async (req, res) => {
  await query("DELETE FROM entries WHERE owner=$1 AND id=$2", [
    req.owner,
    req.params.id,
  ]);
  res.json({});
});
app.post("/api/prefs", async (req, res) => {
  const { zone, theme } = z
    .object({ zone: z.string(), theme: z.enum(["Light", "Dark", "System"]) })
    .parse(req.body);
  if (!DateTime.now().setZone(zone).isValid)
    return res.status(400).json({ error: "Choose a valid time zone." });
  await query("UPDATE owners SET zone=$1,theme=$2 WHERE id=$3", [
    zone,
    theme,
    req.owner,
  ]);
  res.json({});
});
app.post("/api/key", async (req, res) => {
  const key = secret();
  await query("UPDATE owners SET recovery=$1 WHERE id=$2", [
    hash(key),
    req.owner,
  ]);
  res.json({ key });
});
app.delete("/api/connections/:id", async (req, res) => {
  await query("DELETE FROM grants WHERE owner=$1 AND client=$2", [
    req.owner,
    req.params.id,
  ]);
  res.json({});
});
app.use("/api", (req, res) => res.sendStatus(404));
app.use((err, req, res, next) => {
  console.error(err.name);
  res.status(err instanceof z.ZodError ? 400 : 500).json({
    error:
      err instanceof z.ZodError
        ? "Check the entry details."
        : "Could not complete the request.",
  });
});
app.use((req, res) => web.getRequestHandler()(req, res));
const server = app.listen(port, "0.0.0.0", () =>
  console.log("Daybook listening on " + port),
);
process.once("SIGTERM", () => {
  server.close(async () => {
    await store.close();
    process.exit(0);
  });
});
