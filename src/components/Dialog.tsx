import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  type ReactNode,
  type Ref,
} from "react";

import { Rack } from "./Controls";

export interface DialogHandle {
  /** Plays the leaving animation, then closes and runs `after`. */
  dismiss: (after?: () => void) => void;
}

/** A modal panel over a dimmed page. Focus moves to the first control of its footer, and Escape
 *  and the backdrop dismiss it. Without `onClose` it stays until its content changes. */
export function Dialog({
  title,
  footer,
  onClose,
  wide,
  scroll,
  ref,
  children,
}: {
  title: ReactNode;
  footer?: ReactNode;
  onClose?: () => void;
  wide?: boolean;
  /** The body scrolls on its own, under a fixed caption and footer. */
  scroll?: boolean;
  ref?: Ref<DialogHandle>;
  children: ReactNode;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Read through a ref so the listeners are set up once, whatever the caller re-renders.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  const dismiss = (after?: () => void) => {
    const node = overlay.current;
    const then = close.current;
    if (!node || !then) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      then();
      after?.();
    };
    // A dialog leaves with a short fade, and is removed even when motion is reduced.
    node.classList.add("is-closing");
    node.addEventListener("animationend", finish, { once: true });
    setTimeout(finish, 400);
  };

  useImperativeHandle(ref, () => ({ dismiss }));

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = overlay.current;
    // The control marked as the safe answer, else the first control of the footer.
    (panel?.querySelector<HTMLElement>("[data-autofocus]") ?? panel?.querySelector<HTMLElement>(".modal__actions button, .modal__actions a"))?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      // Focus goes back to whatever opened the dialog.
      previous?.focus();
    };
  }, []);

  return (
    <div
      className="overlay"
      ref={overlay}
      onMouseDown={(event) => {
        if (onClose && event.target === event.currentTarget) dismiss();
      }}
    >
      <div
        className={`modal${wide ? " modal--wide" : ""}${scroll ? " modal--scroll" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <Rack
          title={
            <span id={titleId} className="caps">
              {title}
            </span>
          }
        >
          <div className="modal__body">{children}</div>
        </Rack>
        {footer ? <div className="modal__actions">{footer}</div> : null}
      </div>
    </div>
  );
}
