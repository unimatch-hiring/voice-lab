import { useState } from "react";
import type { KidLanguage, KidProfile, KidView } from "../../server/contract";
import { GuardianApiError, type GuardianApi } from "./guardianApi";

export const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export const LANGUAGES: Array<{ value: "" | KidLanguage; label: string }> = [
  { value: "", label: "Follow the kid" },
  { value: "en", label: "English" },
  { value: "ru", label: "Русский" },
];
export const languageLabel = (l?: KidLanguage) => LANGUAGES.find((x) => x.value === (l ?? ""))?.label ?? l;

export function LanguageSelect({ value, onChange }: { value: string; onChange: (v: "" | KidLanguage) => void }) {
  return (
    <label>
      Language
      <select value={value} onChange={(e) => onChange(e.target.value as "" | KidLanguage)}>
        {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
      </select>
    </label>
  );
}

const formOf = (p: KidProfile) => ({
  name: p.name,
  age: String(p.age),
  language: (p.language ?? "") as "" | KidLanguage,
  notes: p.notes ?? "",
  likes: p.sentiment.likes.join(", "),
  dislikes: p.sentiment.dislikes.join(", "),
  sensitive: p.sentiment.sensitiveTopics.join(", "),
  mood: p.sentiment.moodNotes ?? "",
});
type Form = ReturnType<typeof formOf>;

function Chips({ items, tone }: { items: string[]; tone: "like" | "dislike" | "sensitive" }) {
  if (items.length === 0) return <span className="hint">none yet</span>;
  return <ul className="about-chips">{items.map((t) => <li key={t} className="conv-chip" data-tone={tone}>{t}</li>)}</ul>;
}

export function AboutKid({ kid, api, onChange }: { kid: KidView; api: GuardianApi; onChange: (k: KidView) => void }) {
  const p = kid.profile;
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => f && { ...f, [k]: e.target.value });

  async function save() {
    if (!form) return;
    const age = Number(form.age);
    if (!form.name.trim()) return setError("Name is required");
    if (!Number.isInteger(age) || age < 6 || age > 12) return setError("Age must be between 6 and 12");
    setError(null);
    setBusy(true);
    try {
      const r = await api.updateProfile(kid.id, {
        name: form.name.trim(),
        age,
        ...(form.language ? { language: form.language } : {}),
        notes: form.notes.trim() || undefined,
        sentiment: {
          likes: list(form.likes),
          dislikes: list(form.dislikes),
          sensitiveTopics: list(form.sensitive),
          moodNotes: form.mood.trim() || undefined,
        },
      });
      onChange(r.kid);
      setForm(null);
    } catch (e) {
      setError(
        e instanceof GuardianApiError && e.code === "bad-age"
          ? "The server only accepts an age between 6 and 12"
          : e instanceof Error ? e.message : "Could not save",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="kid-sub about" aria-label={`About ${p.name}`}>
      <div className="kid-sub-head">
        <h4 className="guardian-sub">About {p.name}</h4>
        <button
          type="button"
          className="guardian-chip"
          aria-expanded={form !== null}
          aria-label={form ? "Cancel editing" : `Edit about ${p.name}`}
          onClick={() => {
            setError(null);
            setForm(form ? null : formOf(p));
          }}
        >
          {form ? "Cancel" : "Edit"}
        </button>
      </div>
      {form ? (
        <div className="guardian-form about-form">
          <label>Name<input value={form.name} onChange={set("name")} /></label>
          <label>Age (6-12)<input type="number" min={6} max={12} value={form.age} onChange={set("age")} /></label>
          <LanguageSelect value={form.language} onChange={(v) => setForm((f) => f && { ...f, language: v })} />
          <label>Likes (comma separated)<input value={form.likes} onChange={set("likes")} /></label>
          <label>Dislikes (comma separated)<input value={form.dislikes} onChange={set("dislikes")} /></label>
          <label>Sensitive topics (comma separated)<input value={form.sensitive} onChange={set("sensitive")} /></label>
          <label>Notes<textarea value={form.notes} onChange={set("notes")} /></label>
          <label>Mood notes<input value={form.mood} onChange={set("mood")} /></label>
          {error && <p role="alert" className="guardian-error">{error}</p>}
          <div className="guardian-actions">
            <button type="button" className="talk" disabled={busy} onClick={() => void save()}>Save profile</button>
          </div>
        </div>
      ) : (
        <dl className="about-list">
          <div><dt>Age</dt><dd>{p.age}</dd></div>
          <div><dt>Language</dt><dd>{languageLabel(p.language)}</dd></div>
          <div><dt>Likes</dt><dd><Chips items={p.sentiment.likes} tone="like" /></dd></div>
          <div><dt>Dislikes</dt><dd><Chips items={p.sentiment.dislikes} tone="dislike" /></dd></div>
          <div><dt>Sensitive topics</dt><dd><Chips items={p.sentiment.sensitiveTopics} tone="sensitive" /></dd></div>
          <div><dt>Notes</dt><dd>{p.notes || <span className="hint">none yet</span>}</dd></div>
          <div><dt>Mood notes</dt><dd>{p.sentiment.moodNotes || <span className="hint">none yet</span>}</dd></div>
        </dl>
      )}
    </section>
  );
}
