import test from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { defaults, dueReminders } from "../lib/reminders.mjs";

const prefs = { ...defaults, morning: true, evening: true, idle: true };
const at = (time) => DateTime.fromISO("2026-12-10T" + time, { zone: "Asia/Kolkata" });
const actions = (time, entries = [], options = prefs) =>
  dueReminders(at(time), options, entries).map((item) => item.id.split(":")[1]);

test("reminders follow the schedule and reset after a check-in", () => {
  const entries = [{ id: "check-in", time: at("06:10").toMillis() }];
  assert.deepEqual(actions("05:59"), []);
  assert.deepEqual(actions("06:00"), ["morning"]);
  assert.deepEqual(actions("06:11", entries), []);
  assert.deepEqual(actions("07:09", entries), []);
  assert.deepEqual(actions("07:10", entries), ["idle"]);
  assert.deepEqual(actions("21:30", entries), ["evening"]);
  assert.deepEqual(actions("23:00", entries), []);
});

test("an overnight schedule stays active past midnight and ends on time", () => {
  const overnight = { ...prefs, start: "22:00", end: "06:00" };
  assert.deepEqual(actions("03:00", [], overnight), ["idle"]);
  assert.deepEqual(actions("06:00", [], overnight), ["evening"]);
  assert.deepEqual(actions("12:00", [], overnight), []);
});
