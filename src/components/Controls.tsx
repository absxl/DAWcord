import { useEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";

import { Icon, type IconName } from "./Brand";

/** A panel with a caption strip, like a window in a DAW. */
export function Rack({
  title,
  tools,
  wide,
  children,
}: {
  title: ReactNode;
  tools?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`rack${wide ? " rack--wide" : ""}`}>
      <header className="rack__head">
        <h2 className="rack__title">{title}</h2>
        {tools ? <div className="rack__tools">{tools}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function RackBody({ children }: { children: ReactNode }) {
  return <div className="rack__body">{children}</div>;
}

export function Caps({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <span className="caps" id={id}>
      {children}
    </span>
  );
}

interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: IconName;
  disabled?: boolean;
  describedBy?: string;
  title?: string;
}

/** A segmented control: native radios under styled labels. */
export function Seg<T extends string>({
  name,
  label,
  value,
  onChange,
  options,
}: {
  name: string;
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: SegOption<T>[];
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => {
        const id = `${name}-${option.value}`;
        return (
          <label key={option.value} className="seg__option" htmlFor={id} title={option.title}>
            <input
              type="radio"
              className="visually-hidden"
              id={id}
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              disabled={option.disabled}
              aria-describedby={option.describedBy}
            />
            {option.icon ? <Icon name={option.icon} className="icon--button" /> : null}
            {option.label}
          </label>
        );
      })}
    </div>
  );
}

/** A switch: a native checkbox drawn as a rocker. */
export function Switch({ id, checked, onChange, label, disabled }: { id: string; checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <input type="checkbox" className="switch" id={id} checked={checked} aria-label={label} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
  );
}

/** A settings row: name and hint on the left, the control on the right. */
export function Field({
  id,
  name,
  hint,
  center,
  children,
}: {
  id: string;
  name: ReactNode;
  hint?: ReactNode;
  center?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`field${center ? " field--center" : ""}`}>
      <label className="field__label" htmlFor={id}>
        <span className="field__name">{name}</span>
        {hint ? <span className="field__hint">{hint}</span> : null}
      </label>
      <div className="field__control">{children}</div>
    </div>
  );
}

/** For groups of controls, whose caption names them instead of a single input. */
export function FieldGroup({ labelId, name, hint, children }: { labelId: string; name: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <div className="field__label">
        <span className="field__name" id={labelId}>
          {name}
        </span>
        {hint ? <span className="field__hint">{hint}</span> : null}
      </div>
      <div className="field__control">{children}</div>
    </div>
  );
}

/** A text field that saves once typing pauses. Returns the engine's error, if any. */
export function DebouncedInput({
  value,
  onCommit,
  delay = 300,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onCommit: (value: string) => Promise<string | null>; delay?: number }) {
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  // The engine may normalise what was sent; take its value once the user is not typing.
  useEffect(() => {
    if (!typing.current) setDraft(value);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <input
      {...props}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        typing.current = true;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(async () => {
          await onCommit(event.target.value);
          typing.current = false;
        }, delay);
      }}
    />
  );
}

/** A knob drawn in SVG over a native range input, which keeps keyboard and screen-reader access. */
export function Knob({
  id,
  value,
  min,
  max,
  onChange,
  label,
  describedBy,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  describedBy?: string;
}) {
  const unit = (value - min) / (max - min);
  return (
    <div className="knob" style={{ "--value": unit.toFixed(3) } as CSSProperties}>
      <input
        type="range"
        className="knob__input"
        id={id}
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={label}
        aria-describedby={describedBy}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <svg className="knob__dial" viewBox="0 0 64 64" aria-hidden="true">
        <circle className="knob__track" cx="32" cy="32" r="24" pathLength={100} strokeDasharray="75 100" transform="rotate(135 32 32)" />
        <circle className="knob__fill" cx="32" cy="32" r="24" pathLength={100} transform="rotate(135 32 32)" />
        <circle className="knob__cap" cx="32" cy="32" r="17" />
        <ellipse className="knob__sheen" cx="27" cy="26" rx="9" ry="6" />
        <line
          className="knob__tick"
          x1="32"
          y1="32"
          x2="32"
          y2="18"
          style={{ transformOrigin: "32px 32px", transform: "rotate(calc(-135deg + var(--value, 0) * 270deg))" }}
        />
      </svg>
    </div>
  );
}

const METER_SEGMENTS = 24;

/** The DAW's output level as a row of segments. */
export function Meter({ level, label }: { level: number; label: string }) {
  const lit = Math.round(Math.min(1, Math.max(0, level)) * METER_SEGMENTS);
  return (
    <div className="meter" role="img" aria-label={label}>
      {Array.from({ length: METER_SEGMENTS }, (_, index) => (
        <i key={index} data-lit={index < lit || undefined} />
      ))}
    </div>
  );
}
