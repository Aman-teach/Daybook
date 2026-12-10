"use client";
import { useEffect, useRef, useState } from "react";
import Reminders from "./reminders";
import { DateTime } from "luxon";
import {
  Sun,
  Sunset,
  History,
  SlidersHorizontal,
  Clock3,
  ArrowUpRight,
  ArrowLeft,
  Plus,
  CalendarDays,
  Check,
  Frown,
  Meh,
  Smile,
  Laugh,
  Annoyed,
  X,
  Link2,
} from "lucide-react";

const tabs = {
  Today: Sun,
  Review: Sunset,
  History: CalendarDays,
  Settings: SlidersHorizontal,
};
const moods = {
  Low: Frown,
  Uneasy: Annoyed,
  Okay: Meh,
  Good: Smile,
  Great: Laugh,
};
const colors = {
  Low: "#b99eb5",
  Uneasy: "#d0a88b",
  Okay: "#876db8",
  Good: "#377cb2",
  Great: "#398767",
};
async function api(path, method = "GET", data = {}) {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(data),
    cache: "no-store",
  });
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error ||
        "Could not reach your journal. Try again.",
    );
  return r.json();
}
let opening;
export default function Journal() {
  const [tab, setTab] = useState("Today"),
    [day, setDay] = useState(""),
    [data, setData] = useState({
      entries: [],
      prefs: { zone: "UTC", theme: "System" },
      connections: [],
    }),
    [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [reminderSettings, setReminderSettings] = useState(null);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState(""),
    [mood, setMood] = useState(""),
    [when, setWhen] = useState(""),
    [timeOpen, setTimeOpen] = useState(false),
    [edit, setEdit] = useState(null),
    [key, setKey] = useState(""),
    [restore, setRestore] = useState(""),
    [tick, setTick] = useState(0);
  const draftId = useRef(null);
  const { prefs, entries, connections } = data;
  const now = (ready ? DateTime.now() : DateTime.fromMillis(0)).setZone(
      prefs.zone,
    ),
    today = now.toISODate();
  const local = (e) => DateTime.fromISO(e.occurred_at).setZone(prefs.zone);
  const group = Object.groupBy(entries, (e) => local(e).toISODate());
  const current = group[today] || [],
    shown = day ? group[day] || [] : current;
  async function load() {
    setData(await api("journal"));
    setReady(true);
  }
  useEffect(() => {
    opening ??= api("session", "POST", {
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }).catch((e) => {
      opening = null;
      throw e;
    });
    opening.then(load).catch((e) => setError(e.message));
    const refresh = () => {
      if (document.visibilityState === "visible")
        load().catch((e) => setError(e.message));
      setTick((v) => v + 1);
    };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
  }, [prefs.theme]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const navigate = (t) => {
    setTab(t);
    setDay("");
    setEdit(null);
    setError("");
    setKey("");
  };
  async function act(fn) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function commit(e) {
    e.preventDefault();
    await act(async () => {
      const at = when ? DateTime.fromISO(when, { zone: prefs.zone }) : now;
      if (!at.isValid) throw Error("Choose a valid date and time.");
      draftId.current ??= crypto.randomUUID();
      await api("entries", "POST", {
        text,
        mood: mood || undefined,
        occurred_at: at.toISO(),
        request_id: draftId.current,
      });
      setText("");
      setMood("");
      setWhen("");
      setTimeOpen(false);
      draftId.current = null;
      setWriting(false);
      await load();
      setNotice("Check-in saved");
    });
  }
  function exportAll() {
    const content = [
      "# Daybook",
      ...Object.entries(group).flatMap(([d, items]) => [
        "",
        "## " + d,
        ...items
          .slice()
          .reverse()
          .map(
            (e) =>
              "- " +
              local(e).toFormat("HH:mm ZZZZ") +
              " · " +
              e.source +
              (e.mood ? " · " + e.mood : "") +
              "\n  " +
              e.text.replaceAll("\n", "\n  "),
          ),
      ]),
    ].join("\n");
    const u = URL.createObjectURL(
      new Blob([content], { type: "text/markdown" }),
    );
    const a = document.createElement("a");
    a.href = u;
    a.download = "daybook.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  function rows(items) {
    return (
      <div className="rows">
        {items.map((e) => (
          <button
            className="entry"
            key={e.id}
            onClick={() =>
              setEdit({ ...e, when: local(e).toFormat("yyyy-MM-dd'T'HH:mm") })
            }
          >
            <i style={{ background: colors[e.mood] || "var(--olive)" }} />
            <span>
              <small>
                {local(e).toFormat("h:mm a")}
                {e.mood ? " · " + e.mood : ""}
                {e.client !== "manual" ? " · " + e.source : ""}
              </small>
              <span>{e.text}</span>
            </span>
            <ArrowUpRight size={15} />
          </button>
        ))}
      </div>
    );
  }
  function moodStrip(items) {
    const rated = items.filter((e) => e.mood);
    if (!rated.length) return null;
    return (
      <span aria-hidden="true" className="strip">
        {Object.keys(moods).map((m) => {
          const count = rated.filter((e) => e.mood === m).length;
          return count ? (
            <i key={m} style={{ flex: count, background: colors[m] }} />
          ) : null;
        })}
      </span>
    );
  }
  function review(items = current) {
    const rated = items.filter((e) => e.mood);
    const hours = Object.groupBy(rated, (e) =>
      local(e).startOf("hour").toMillis(),
    );
    return (
      <section className="summary">
        <h2>Mood overview</h2>
        {rated.length ? (
          <>
            <div className="hours">
              {Object.entries(hours)
                .sort(([a], [b]) => Number(a) - Number(b))
                .map(([h, items]) => (
                  <div key={h}>
                    <small>
                      {DateTime.fromMillis(Number(h))
                        .setZone(prefs.zone)
                        .toFormat("h a")}
                    </small>
                    <span>
                      {items.map((e) => (
                        <i
                          key={e.id}
                          title={local(e).toFormat("h:mm a") + " · " + e.mood}
                          style={{
                            left:
                              Math.min(98, (local(e).minute / 60) * 100) + "%",
                            background: colors[e.mood],
                          }}
                        />
                      ))}
                    </span>
                  </div>
                ))}
            </div>
            {moodStrip(items)}
            {Object.entries(moods).map(([m, Face]) => {
              const count = rated.filter((e) => e.mood === m).length;
              return count ? (
                <div className="legend" key={m}>
                  <Face color={colors[m]} size={18} />
                  {m}
                  <small>{Math.round((100 * count) / rated.length)}%</small>
                </div>
              ) : null;
            })}
          </>
        ) : (
          <p className="muted">
            Add a mood to a check-in to see your daily mood mix.
          </p>
        )}
      </section>
    );
  }
  const [palette, setPalette] = useState("Linen");
  useEffect(() => {
    setPalette(localStorage.getItem("daybook-palette") || "Linen");
  }, []);
  const palettes = {
    Linen: "#69645c",
    Fern: "#4e7059",
    Iris: "#79648b",
    Tide: "#446e89",
    Rose: "#95677a",
  };
  function prefsChange(p) {
    return act(async () => {
      await api("prefs", "POST", { ...prefs, ...p });
      await load();
    });
  }

  return (
    <div className="shell" style={{ "--accent": palettes[palette] }}>
      {!writing && (
        <aside>
          <nav>
            {Object.entries(tabs).map(([t, Icon]) => (
              <button
                key={t}
                className={tab === t ? "active" : ""}
                onClick={() => navigate(t)}
              >
                <Icon size={19} />
                {t}
              </button>
            ))}
          </nav>
        </aside>
      )}
      <main className={tab === "Today" ? "home" : undefined}>
        <div className="content" key={writing ? "check-in" : day || tab}>
          {tab !== "Today" && (
            <div className="head">
              {day && (
                <button aria-label="All days" onClick={() => setDay("")}>
                  <ArrowLeft size={20} />
                </button>
              )}
              <h1>
                {day
                  ? DateTime.fromISO(day).toFormat("cccc, d LLLL yyyy")
                  : tab}
              </h1>
            </div>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          {tab === "Today" &&
            (writing ? (
              <form className="write" onSubmit={commit}>
                <div className="write-tools">
                  <button
                    type="button"
                    className="quiet"
                    aria-label="Change activity time"
                    onClick={() => setTimeOpen(!timeOpen)}
                  >
                    <Clock3 size={15} />
                    {when
                      ? DateTime.fromISO(when).toFormat("LLL d, h:mm a")
                      : now.toFormat("h:mm a")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="Back to Today"
                    onClick={() => setWriting(false)}
                  >
                    <X size={19} />
                  </button>
                </div>
                {timeOpen && (
                  <label>
                    Activity time · {prefs.zone}
                    <input
                      type="datetime-local"
                      value={when || now.toFormat("yyyy-MM-dd'T'HH:mm")}
                      onChange={(e) => setWhen(e.target.value)}
                    />
                  </label>
                )}
                <h1>
                  What have you been up to?
                  <br />
                  <span>What comes next?</span>
                </h1>
                <textarea
                  autoFocus
                  aria-label="Activity"
                  placeholder="Finished a long walk. Next up, lunch with a friend."
                  maxLength={20000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <fieldset>
                  <legend>How are you feeling?</legend>
                  <div className="faces">
                    {Object.entries(moods).map(([m, Face]) => (
                      <button
                        type="button"
                        key={m}
                        title={m}
                        aria-label={m}
                        aria-pressed={m === mood}
                        style={{ "--face": colors[m] }}
                        onClick={() => setMood(m === mood ? "" : m)}
                      >
                        <Face size={27} />
                      </button>
                    ))}
                  </div>
                </fieldset>
                <button
                  className="finish"
                  disabled={!ready || busy || !text.trim()}
                >
                  {busy ? "Saving…" : "Done"}
                </button>
              </form>
            ) : (
              <section className="today-view">
                <small className="today-date">
                  {ready && now.toFormat("cccc, LLL d")}
                </small>
                <div className="today-list">
                  <h1>Today</h1>
                  {current.length ? (
                    rows(current.slice().reverse())
                  ) : (
                    <p className="muted">
                      {ready
                        ? "Your first check-in will appear here."
                        : "Opening your journal…"}
                    </p>
                  )}
                </div>
                <div className="check-action">
                  <button
                    disabled={!ready}
                    onClick={() => {
                      setWriting(true);
                      setNotice("");
                    }}
                  >
                    <Plus size={18} /> Check in
                  </button>
                </div>
              </section>
            ))}
          {tab === "History" &&
            (day ? (
              <>
                {shown.some((e) => e.mood) && review(shown)}
                {shown.length ? (
                  rows(shown.slice().reverse())
                ) : (
                  <p className="empty">No check-ins on this day.</p>
                )}
              </>
            ) : Object.keys(group).length ? (
              Object.entries(
                Object.groupBy(Object.keys(group), (d) => d.slice(0, 7)),
              ).map(([month, dates]) => (
                <section className="month" key={month}>
                  <h2>
                    {DateTime.fromISO(month + "-01").toFormat("LLLL yyyy")}
                  </h2>
                  {dates.map((d) => (
                    <button
                      className="historyrow card"
                      key={d}
                      onClick={() => setDay(d)}
                    >
                      <div>
                        <b>{DateTime.fromISO(d).toFormat("cccc d")}</b>
                        <p>{group[d].at(-1).text}</p>
                      </div>
                      <span className="historycount">
                        <small>{group[d].length} check-ins</small>
                        {moodStrip(group[d])}
                      </span>
                    </button>
                  ))}
                </section>
              ))
            ) : (
              <div className="empty">
                <History />
                <h3>Your activity history</h3>
                <p>Days appear here as you add check-ins.</p>
              </div>
            ))}
          {tab === "Review" && (
            <div className="stack">
              <section className="card pad">
                <p className="eyebrow">TODAY'S CHECK-INS</p>
                <strong className="number">{current.length}</strong>
              </section>
              {review()}
              {rows(current.filter((e) => e.mood).reverse())}
            </div>
          )}
          {tab === "Settings" && (
            <div className="stack">
              <section className="card pad">
                <h2>Appearance</h2>
                <label>Light or dark</label>
                <div className="moods">
                  {["System", "Light", "Dark"].map((t) => (
                    <button
                      key={t}
                      aria-pressed={prefs.theme === t}
                      onClick={() => prefsChange({ theme: t })}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <label>Theme</label>
                <div className="swatches">
                  {Object.entries(palettes).map(([name, color]) => (
                    <button
                      key={name}
                      aria-pressed={name === palette}
                      onClick={() => {
                        setPalette(name);
                        localStorage.setItem("daybook-palette", name);
                      }}
                    >
                      <span style={{ "--tone": color }}>Aa</span>
                      {name}
                    </button>
                  ))}
                </div>
                <label>
                  Journal time zone
                  <select
                    value={prefs.zone}
                    onChange={(e) => prefsChange({ zone: e.target.value })}
                  >
                    {[
                      ...new Set([
                        prefs.zone,
                        "UTC",
                        ...Intl.supportedValuesOf("timeZone"),
                      ]),
                    ].map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </label>
              </section>
              <div ref={setReminderSettings} />
              <section className="card pad">
                <div className="section-title">
                  <Link2 />
                  <h2>AI connections</h2>
                </div>
                <p>
                  Use this MCP address in your AI client, then choose what it
                  can access or change when Daybook asks for permission.
                </p>
                <input
                  readOnly
                  value={
                    typeof window === "undefined"
                      ? ""
                      : window.location.origin + "/mcp"
                  }
                  aria-label="MCP server URL"
                />
                <button
                  className="subbtn"
                  onClick={() =>
                    act(async () => {
                      await navigator.clipboard.writeText(
                        location.origin + "/mcp",
                      );
                      setNotice("MCP address copied");
                    })
                  }
                >
                  Copy address
                </button>
                {connections.map((c) => (
                  <div className="formfoot" key={c.id}>
                    {c.name || "AI client"}
                    <button
                      onClick={() =>
                        act(async () => {
                          await api("connections/" + c.id, "DELETE");
                          await load();
                        })
                      }
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </section>
              <section className="card pad">
                <h2>Your data</h2>
                <button className="subbtn" onClick={exportAll}>
                  Export journal as Markdown
                </button>
                <p>
                  Keep a private journal key to open this journal in another
                  browser. Creating a key replaces your previous one.
                </p>
                <button
                  className="subbtn"
                  onClick={() =>
                    act(async () => setKey((await api("key", "POST")).key))
                  }
                >
                  Create journal key
                </button>
                {key && (
                  <input
                    readOnly
                    aria-label="Private journal key"
                    value={key}
                  />
                )}
                <label>
                  Open an existing journal
                  <input
                    type="password"
                    placeholder="Private journal key"
                    value={restore}
                    onChange={(e) => setRestore(e.target.value)}
                  />
                </label>
                <button
                  className="subbtn"
                  disabled={!restore}
                  onClick={() =>
                    act(async () => {
                      await api("restore", "POST", { key: restore });
                      setRestore("");
                      setKey("");
                      await load();
                      navigate("Today");
                    })
                  }
                >
                  Open journal
                </button>
              </section>
            </div>
          )}
        </div>
      </main>
      <Reminders
        settings={reminderSettings}
        ready={ready}
        zone={prefs.zone}
        entries={entries}
        onAction={(action) => {
          navigate(action === "Review" ? "Review" : "Today");
          setWriting(action === "Check in");
        }}
      />
      {notice && (
        <div role="status" className="toast">
          <Check size={16} />
          {notice}
        </div>
      )}
      {edit && (
        <dialog open aria-label="Edit check-in">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              act(async () => {
                await api("entries/" + edit.id, "PATCH", {
                  text: edit.text,
                  mood: edit.mood || undefined,
                  occurred_at: DateTime.fromISO(edit.when, {
                    zone: prefs.zone,
                  }).toISO(),
                });
                await load();
                setEdit(null);
              });
            }}
          >
            <div className="section-title">
              <h2>Edit check-in</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEdit(null)}
              >
                <X size={17} />
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <textarea
              required
              aria-label="Activity text"
              value={edit.text}
              onChange={(e) => setEdit({ ...edit, text: e.target.value })}
            />
            <label>
              Activity time
              <input
                required
                type="datetime-local"
                value={edit.when}
                onChange={(e) => setEdit({ ...edit, when: e.target.value })}
              />
            </label>
            <label>
              Mood
              <select
                value={edit.mood || ""}
                onChange={(e) => setEdit({ ...edit, mood: e.target.value })}
              >
                <option value="">No mood</option>
                {Object.keys(moods).map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <div className="formfoot">
              <button
                type="button"
                onClick={() => {
                  if (confirm("Delete this check-in?"))
                    act(async () => {
                      await api("entries/" + edit.id, "DELETE");
                      await load();
                      setEdit(null);
                    });
                }}
              >
                Delete
              </button>
              <button className="primary" disabled={busy}>
                Save changes
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
