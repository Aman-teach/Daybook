"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { DateTime } from "luxon";
import { defaults, dueReminders } from "../lib/reminders.mjs";

const key = "daybook-reminders";
const switches = [
  [
    "morning",
    "Start of day",
    "A kick-off when your day begins, unless you’ve already checked in.",
  ],
  ["evening", "End of day", "A look back at what you did when your day ends."],
  [
    "idle",
    "Remind me to check in",
    "A gentle reminder when it’s been a while since your last check-in.",
  ],
];
const intervals = [
  [30, "30 min"],
  [60, "1 h"],
  [90, "1 h 30"],
  [120, "2 h"],
  [180, "3 h"],
];

export default function Reminders({
  settings,
  ready,
  zone,
  entries,
  onAction,
}) {
  const [prefs, setPrefs] = useState(defaults);
  const [pending, setPending] = useState([]);
  const [permission, setPermission] = useState("");
  useEffect(() => {
    setPrefs({ ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") });
    if ("Notification" in window) setPermission(Notification.permission);
  }, []);

  useEffect(() => {
    if (!ready || !(prefs.morning || prefs.evening || prefs.idle)) return;
    function check() {
      const now = DateTime.now().setZone(zone);
      const seen = JSON.parse(localStorage.getItem(key + "-seen") || "{}");
      for (const id of Object.keys(seen)) {
        if (seen[id] < Date.now() - 3 * 86400000) delete seen[id];
      }
      const due = dueReminders(
        now,
        prefs,
        entries.map((e) => ({
          id: e.id,
          time: Date.parse(e.occurred_at),
        })),
      ).filter((item) => !seen[item.id]);
      if (!due.length) return;
      for (const item of due) seen[item.id] = Date.now();
      localStorage.setItem(key + "-seen", JSON.stringify(seen));
      setPending((items) => [...items, ...due]);
      if (
        document.hidden &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        navigator.serviceWorker
          ?.register("/reminders-sw.js")
          .then(() => navigator.serviceWorker.ready)
          .then((registration) => {
            for (const item of due)
              registration
                .showNotification("Daybook", {
                  body: item.text,
                  tag: item.id,
                  data: { action: item.action },
                })
                .catch(() => {});
          })
          .catch(() => {});
      }
    }
    check();
    const timer = setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [ready, zone, prefs, entries]);

  useEffect(() => {
    function open(event) {
      const action = event.data?.reminderAction;
      if (action === "Review" || action === "Check in") onAction(action);
    }
    const worker = navigator.serviceWorker;
    worker?.addEventListener("message", open);
    const url = new URL(window.location.href);
    const action = url.searchParams.get("reminder");
    if (ready && action) {
      url.searchParams.delete("reminder");
      history.replaceState(history.state, "", url);
      open({ data: { reminderAction: action } });
    }
    return () => worker?.removeEventListener("message", open);
  }, [ready, onAction]);

  function change(field, value) {
    const next = { ...prefs, [field]: value };
    localStorage.setItem(key, JSON.stringify(next));
    setPrefs(next);
    setPending([]);
  }

  return (
    <>
      {settings &&
        createPortal(
          <section className="card pad reminder-settings">
            <h2>Reminders</h2>
            <fieldset>
              <legend>Your day</legend>
              <div className="reminder-hours">
                <input
                  type="time"
                  aria-label="Start time"
                  value={prefs.start}
                  onChange={(e) =>
                    e.target.value && change("start", e.target.value)
                  }
                />
                <span>to</span>
                <input
                  type="time"
                  aria-label="End time"
                  value={prefs.end}
                  onChange={(e) =>
                    e.target.value && change("end", e.target.value)
                  }
                />
              </div>
            </fieldset>
            {switches.map(([field, title, description]) => (
              <label className="reminder-toggle" key={field}>
                <span>
                  {title}
                  <small>{description}</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={title}
                  checked={prefs[field]}
                  onChange={(e) => change(field, e.target.checked)}
                />
              </label>
            ))}
            <fieldset>
              <legend>After</legend>
              <div className="moods">
                {intervals.map(([value, title]) => (
                  <button
                    key={value}
                    aria-pressed={value === prefs.minutes}
                    onClick={() => change("minutes", value)}
                  >
                    {title}
                  </button>
                ))}
              </div>
            </fieldset>
            <p className="muted">
              Reminders use your journal time zone and run while Daybook is open
              on this device.
            </p>
            {permission === "default" && (
              <button
                className="subbtn"
                onClick={async () =>
                  setPermission(await Notification.requestPermission())
                }
              >
                Enable browser notifications
              </button>
            )}
          </section>,
          settings,
        )}
      {pending.length > 0 && (
        <div className="reminder-banner">
          <p role="status">{pending[0].text}</p>
          <button
            className="subbtn"
            onClick={() => {
              onAction(pending[0].action);
              setPending((items) => items.slice(1));
            }}
          >
            {pending[0].action}
          </button>
          <button
            className="subbtn"
            onClick={() => setPending((items) => items.slice(1))}
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
