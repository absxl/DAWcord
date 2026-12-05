import type { CSSProperties } from "react";

import icons from "../../design/icons.json";
import { MARK_D } from "../assets/brand/markPath";

interface Glyph {
  d: string[];
  fill?: boolean;
  width?: number;
}

const GLYPHS = icons as unknown as Record<string, Glyph | string>;
const glyph = (name: string) => GLYPHS[name] as Glyph;

export type IconName = Exclude<keyof typeof icons, "_comment">;

/** A monoline glyph on a 24 grid, drawn from the shared icon set. Always decorative. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const { d, fill, width } = glyph(name);
  return (
    <svg
      className={`icon${fill ? " icon--fill" : ""}${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      strokeWidth={width}
    >
      {d.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

/** The DAWcord badge, traced from the author's artwork. Decorative: the wordmark carries the name. */
export function BrandMark({ className, style }: { className: string; style?: CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 180 208" aria-hidden="true">
      <path fillRule="evenodd" d={MARK_D} />
    </svg>
  );
}

/** A lamp. Whatever it indicates is always also written in text next to it. */
export function Led({ kind, on }: { kind?: "live" | "idle" | "accent" | "warn" | "danger"; on: boolean }) {
  return <span className={`led${kind ? ` led--${kind}` : ""}`} data-on={on || undefined} />;
}
