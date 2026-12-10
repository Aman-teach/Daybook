import { installActivityTools } from "./activity-tools.mjs";
import express from "express";
import { z } from "zod";
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import {
  InvalidGrantError,
  InvalidScopeError,
  InvalidTokenError,
  InvalidTargetError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { fields, secret, hash } from "./store.mjs";

export function installMcp(app, { query, save }, origin, getOwner) {
  const resource = new URL("/mcp", origin);
  const add = "activity:add";
  const permissions = {
    [add]: "Add activities",
    "activity:read": "Read entries, moods, and statistics",
    "activity:edit": "Edit entries and moods",
    "activity:delete": "Permanently delete entries",
  };
  const supported = Object.keys(permissions);
  const pending = new Map();
  const ensureTarget = (value) => {
    if (value && value.href !== resource.href)
      throw new InvalidTargetError("Unknown journal resource");
  };
  const provider = {
    clientsStore: {
      async getClient(id) {
        return (
          await query("SELECT metadata FROM clients WHERE id=$1", [id])
        )[0]?.metadata;
      },
      async registerClient(info) {
        await query("INSERT INTO clients VALUES($1,$2)", [
          info.client_id,
          JSON.stringify(info),
        ]);
        return info;
      },
    },
    async authorize(client, p, res) {
      ensureTarget(p.resource);
      if (p.scopes?.some((s) => !supported.includes(s)))
        throw new InvalidScopeError();
      const owner = await getOwner(res.req);
      if (!owner)
        return res
          .status(401)
          .send(
            "Open your journal in this browser, then reconnect from your AI client.",
          );
      const id = secret();
      const requested = p.scopes?.length ? p.scopes : supported;
      pending.set(id, { owner, client, p, requested });
      setTimeout(() => pending.delete(id), 300000).unref();
      const name = String(client.client_name || "AI client").replace(
        /[&<>"']/g,
        (c) => "&#" + c.charCodeAt(0) + ";",
      );
      res
        .set({
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'",
        })
        .send(
          '<meta name="viewport" content="width=device-width"><title>Connect to Daybook</title><main style="max-width:30em;margin:15vh auto;padding:2rem;font:18px system-ui"><h1>Connect to Daybook</h1><p>Give ' +
            name +
            ' access to the journal open in this browser?</p><form method="post" action="/consent"><input type="hidden" name="id" value="' +
            id +
            '">' +
            requested
              .map(
                (scope) =>
                  '<label style="display:block;margin:12px 0"><input type="checkbox" name="scope" value="' +
                  scope +
                  '"' +
                  (scope === add ? " checked" : "") +
                  "> " +
                  permissions[scope] +
                  "</label>",
              )
              .join("") +
            '<button name="choice" value="allow">Allow selected permissions</button> <button>Cancel</button></form></main>',
        );
    },
    async challengeForAuthorizationCode(client, code) {
      const [row] = await query(
        "SELECT challenge FROM codes WHERE token=$1 AND client=$2 AND expires>now()",
        [hash(code), client.client_id],
      );
      if (!row) throw new InvalidGrantError();
      return row.challenge;
    },
    async exchangeAuthorizationCode(client, code, verifier, redirect, target) {
      ensureTarget(target);
      const [row] = await query(
        "DELETE FROM codes WHERE token=$1 AND client=$2 AND redirect=$3 AND expires>now() RETURNING owner,scopes",
        [hash(code), client.client_id, redirect],
      );
      if (!row) throw new InvalidGrantError();
      const token = secret();
      await query(
        "INSERT INTO grants(token,owner,client,expires,scopes) VALUES($1,$2,$3,now()+interval '30 days',$4)",
        [hash(token), row.owner, client.client_id, row.scopes],
      );
      return {
        access_token: token,
        token_type: "Bearer",
        expires_in: 2592000,
        scope: row.scopes,
      };
    },
    async exchangeRefreshToken() {
      throw new InvalidGrantError("Reconnect your journal");
    },
    async verifyAccessToken(token) {
      const [row] = await query(
        "SELECT g.*,c.metadata,o.zone FROM grants g JOIN clients c ON c.id=g.client JOIN owners o ON o.id=g.owner WHERE token=$1 AND g.expires>now()",
        [hash(token)],
      );
      if (!row) throw new InvalidTokenError();
      return {
        token,
        expiresAt: Math.floor(new Date(row.expires).getTime() / 1000),
        clientId: row.client,
        scopes: row.scopes.split(" "),
        resource,
        extra: {
          owner: row.owner,
          zone: row.zone,
          name: row.metadata.client_name || "AI client",
        },
      };
    },
    async revokeToken(client, r) {
      await query("DELETE FROM grants WHERE token=$1 AND client=$2", [
        hash(r.token),
        client.client_id,
      ]);
    },
  };
  app.use(
    mcpAuthRouter({
      provider,
      issuerUrl: new URL(origin),
      resourceServerUrl: resource,
      scopesSupported: supported,
    }),
  );
  app.post(
    "/consent",
    express.urlencoded({ extended: false }),
    async (req, res) => {
      const item = pending.get(req.body.id);
      if (!item || item.owner !== (await getOwner(req)))
        return res.sendStatus(403);
      pending.delete(req.body.id);
      const { p, client, owner, requested } = item;
      const chosen = [req.body.scope].flat();
      // Older forms without scope fields may only authorize the original add-only grant.
      const approved = requested.filter((scope) => chosen.includes(scope));
      if (
        !approved.length &&
        requested.length === 1 &&
        requested[0] === add &&
        req.body.scope === undefined
      )
        approved.push(add);
      const url = new URL(p.redirectUri);
      if (p.state) url.searchParams.set("state", p.state);
      if (req.body.choice === "allow" && approved.length) {
        const code = secret();
        await query(
          "INSERT INTO codes(token,owner,client,redirect,challenge,expires,scopes) VALUES($1,$2,$3,$4,$5,now()+interval '5 minutes',$6)",
          [
            hash(code),
            owner,
            client.client_id,
            p.redirectUri,
            p.codeChallenge,
            approved.join(" "),
          ],
        );
        url.searchParams.set("code", code);
      } else url.searchParams.set("error", "access_denied");
      res.redirect(303, url.href);
    },
  );
  app.all(
    "/mcp",
    requireBearerAuth({
      verifier: provider,
      resourceMetadataUrl: origin + "/.well-known/oauth-protected-resource/mcp",
    }),
    async (req, res) => {
      if (req.method !== "POST")
        return res.set("Allow", "POST").sendStatus(405);
      const auth = req.auth;
      const server = new McpServer({ name: "daybook", version: "1.0.0" });
      if (auth.scopes.includes(add))
        server.registerTool(
          "log_activity",
          {
            description:
              "Log an activity. Journal timezone: " +
              auth.extra.zone +
              ". Supply a mood only when explicitly provided. Reuse request_id when retrying.",
            inputSchema: { ...fields, request_id: z.string().min(1).max(128) },
          },
          async (input) => {
            const result = await save(
              auth.extra.owner,
              input,
              auth.extra.name,
              auth.clientId,
              input.request_id,
            );
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
            };
          },
        );
      installActivityTools(server, query, auth);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => server.close());
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );
}
