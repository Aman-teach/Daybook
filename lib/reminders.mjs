export const defaults = {
  start: "06:00",
  end: "21:30",
  morning: false,
  evening: false,
  idle: false,
  minutes: 60,
};

export function dueReminders(now, prefs, entries) {
  const at = (value) => {
    const [hour, minute] = value.split(":").map(Number);
    return now.set({ hour, minute, second: 0, millisecond: 0 });
  };
  const end = at(prefs.end);
  const overnight = prefs.end < prefs.start;
  let start = at(prefs.start);
  if (overnight && now < start) start = start.minus({ days: 1 });
  const finishes = overnight
    ? start.plus({ days: 1 }).set({
        hour: end.hour,
        minute: end.minute,
      })
    : end;
  const recent = entries.filter(
    (entry) =>
      entry.time >= start.startOf("day").toMillis() &&
      entry.time <= now.toMillis(),
  );
  const latest = recent.reduce(
    (last, entry) => (entry.time > (last?.time ?? -Infinity) ? entry : last),
    null,
  );
  const day = start.toISODate();
  const due = [];
  if (
    prefs.morning &&
    !latest &&
    now >= start &&
    now < finishes &&
    now.diff(start, "minutes").minutes < 30
  )
    due.push({
      id: day + ":morning",
      text: "Start your day with a check-in.",
      action: "Check in",
    });
  if (
    prefs.idle &&
    now >= start &&
    now < finishes &&
    now.toMillis() - Math.max(start.toMillis(), latest?.time ?? 0) >=
      prefs.minutes * 60000
  )
    due.push({
      id: day + ":idle:" + (latest?.id ?? "start"),
      text: "It’s been a while since your last check-in.",
      action: "Check in",
    });
  // Compare against today's end even when the next overnight shift has not started.
  if (prefs.evening && now >= end && now.diff(end, "minutes").minutes < 30)
    due.push({
      id: now.toISODate() + ":evening",
      text: "Take a moment to review your day.",
      action: "Review",
    });
  return due;
}
