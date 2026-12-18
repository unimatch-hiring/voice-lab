import { useEffect, useRef, useState } from "react";

export const FIXTURES = [
  { id: "ru-long", label: "Sentence with pauses" },
  { id: "ru-plosives", label: "Labials (p / b / m)" },
  { id: "ru-vowels", label: "Held vowels" },
];

interface Props {
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}

export function FixturePicker({ value, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div className="bench-field" ref={root}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}>
      <label htmlFor="fixture">Recording</label>
      <button id="fixture" ref={trigger} aria-expanded={open} disabled={disabled}
        onClick={() => setOpen(!open)}>
        {FIXTURES.find((f) => f.id === value)?.label}
      </button>
      {open && (
        <div className="bench-options" role="group" aria-label="Recordings">
          {FIXTURES.map(({ id, label }) => (
            <button key={id} aria-pressed={id === value} onClick={() => {
              onChange(id);
              setOpen(false);
              trigger.current?.focus();
            }}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
