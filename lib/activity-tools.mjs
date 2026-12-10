import { DateTime } from "luxon";
import { z } from "zod";
import { fields } from "./store.mjs";

const result = (value) => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});
const missing = () => ({
  ...result({ error: "Entry not found" }),
  isError: true,
});
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = { from: date.optional(), through: date.optional() };
const entryId = z.string().uuid();

export function installActivityTools(server, query, auth) {
  const { owner, zone } = auth.extra;
  const can = (name) => auth.scopes.includes("activity:" + name);
  function bounds({ from, through }) {
    const first = from ? DateTime.fromISO(from, { zone }) : null;
    const last = through ? DateTime.fromISO(through, { zone }) : null;
    if (
      first?.isValid === false ||
      last?.isValid === false ||
      (first && last && first > last)
    )
      throw new Error("Use a valid date range with from on or before through.");
    return [
      owner,
      first?.toISO() ?? null,
      last?.plus({ days: 1 }).toISO() ?? null,
    ];
  }
  const where =
    "owner=$1 AND ($2::timestamptz IS NULL OR occurred_at >= $2) AND ($3::timestamptz IS NULL OR occurred_at < $3)";
  if (can("read")) {
    server.registerTool(
      "list_activities",
      {
        description:
          "Read entries, timestamps, and moods. Inclusive dates use journal timezone " +
          zone +
          ". Results are newest first.",
        inputSchema: {
          ...range,
          limit: z.number().int().min(1).max(100).default(30),
          offset: z.number().int().min(0).max(1000000).default(0),
        },
        annotations: { readOnlyHint: true },
      },
      async (input) => {
        const rows = await query(
          "SELECT id,text,occurred_at,mood,source FROM entries WHERE " +
            where +
            " ORDER BY occurred_at DESC,id DESC LIMIT $4 OFFSET $5",
          [...bounds(input), input.limit + 1, input.offset],
        );
        return result({
          timezone: zone,
          entries: rows.slice(0, input.limit),
          next_offset:
            rows.length > input.limit ? input.offset + input.limit : null,
        });
      },
    );
    server.registerTool(
      "get_activity_stats",
      {
        description:
          "Count check-ins and moods by day. Dates are inclusive and use journal timezone " +
          zone +
          ". Omit dates for all history.",
        inputSchema: range,
        annotations: { readOnlyHint: true },
      },
      async (input) => {
        const rows = await query(
          "SELECT to_char(occurred_at AT TIME ZONE $4,'YYYY-MM-DD') AS day,mood,count(*)::int AS count FROM entries WHERE " +
            where +
            " GROUP BY 1,2 ORDER BY 1 DESC,2",
          [...bounds(input), zone],
        );
        const totals = { check_ins: 0, rated: 0, moods: {} };
        const days = new Map();
        for (const { day, mood, count } of rows) {
          if (!days.has(day))
            days.set(day, { day, check_ins: 0, rated: 0, moods: {} });
          for (const bucket of [totals, days.get(day)]) {
            bucket.check_ins += count;
            if (mood) {
              bucket.rated += count;
              bucket.moods[mood] = (bucket.moods[mood] ?? 0) + count;
            }
          }
        }
        const mood_percentages = Object.fromEntries(
          Object.entries(totals.moods).map(([mood, count]) => [
            mood,
            Math.round((100 * count) / totals.rated),
          ]),
        );
        return result({
          timezone: zone,
          ...totals,
          mood_percentages,
          active_days: days.size,
          days: [...days.values()],
        });
      },
    );
  }
  if (can("edit"))
    server.registerTool(
      "update_activity",
      {
        description:
          "Change only the supplied fields. Pass null for mood to clear it.",
        inputSchema: {
          id: entryId,
          text: fields.text.optional(),
          occurred_at: fields.occurred_at,
          mood: fields.mood.nullable(),
        },
      },
      async (input) => {
        if (
          input.text === undefined &&
          input.occurred_at === undefined &&
          input.mood === undefined
        )
          return {
            ...result({ error: "Supply at least one field to change" }),
            isError: true,
          };
        const [row] = await query(
          "UPDATE entries SET text=coalesce($3,text),occurred_at=coalesce($4,occurred_at),mood=CASE WHEN $5 THEN $6 ELSE mood END WHERE owner=$1 AND id=$2 RETURNING id,text,occurred_at,mood",
          [
            owner,
            input.id,
            input.text ?? null,
            input.occurred_at ?? null,
            input.mood !== undefined,
            input.mood ?? null,
          ],
        );
        return row ? result(row) : missing();
      },
    );
  if (can("delete"))
    server.registerTool(
      "delete_activity",
      {
        description:
          "Permanently delete one entry by ID. Ask the user to confirm the specific entry before calling.",
        inputSchema: { id: entryId, confirm: z.literal(true) },
        annotations: { destructiveHint: true },
      },
      async ({ id }) => {
        const [row] = await query(
          "DELETE FROM entries WHERE owner=$1 AND id=$2 RETURNING id",
          [owner, id],
        );
        return row ? result({ deleted: id }) : missing();
      },
    );
}
