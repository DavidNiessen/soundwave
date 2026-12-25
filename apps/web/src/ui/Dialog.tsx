import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getInputMode, usesFocus } from '../input/inputMode';
import { focusables } from '../input/menuNav';
import { useActions, type Action, type useHints } from './actions';
import { ICON_STROKE } from './icons';
import { PageBack, PageHead } from './PageHead';

/** How long a dialog takes to leave, ms (matches the CSS). */
const EXIT_MS = 180;

/**
 * Runs `done` after the leave animation. Returns whether the dialog is leaving and the function
 * that starts it.
 */
export function useExit(done: () => void): [boolean, () => void] {
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(done);
  doneRef.current = done;
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const leave = useCallback(() => {
    setLeaving((was) => {
      if (!was) timer.current = window.setTimeout(() => doneRef.current(), EXIT_MS);
      return true;
    });
  }, []);
  return [leaving, leave];
}

interface Props {
  title: string;
  /**
   * `sheet` slides up from the bottom on narrow screens and sits at the side on wide ones; `card` is
   * centred; `page` fills the screen, with the head every screen has.
   */
  variant?: 'sheet' | 'card' | 'page';
  /** For a page: the input in use, for the hint on its way back, and what stands at the end of its head. */
  hints?: ReturnType<typeof useHints>;
  headEnd?: ReactNode;
  /** A page with its title in large in its own content: the head only says where back leads. */
  backText?: string;
  /** Extra classes for the overlay (`see-through` leaves the screen behind in view, `wide-card` widens a card). */
  className?: string;
  onClose(): void;
  /** Actions for the bar while the dialog is open (Close is added). */
  actions?: Action[];
  closeLabel?: string;
  /** What is in it declares the actions itself, Close among them (useActions). */
  passive?: boolean;
  /** Asked before it closes: false keeps it open (it asks something first). */
  mayClose?(): boolean;
  /** A press outside closes it (true); false for a question a stray click must not answer. */
  outsideCloses?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}

/**
 * A modal dialog: it takes focus and directional navigation while open, keeps Tab inside, closes
 * on Esc, the controller's back button or a press outside, and hands focus back where it was.
 */
export function Dialog({
  title,
  variant = 'sheet',
  className = '',
  onClose,
  actions = [],
  closeLabel = 'Close',
  passive = false,
  outsideCloses = true,
  mayClose,
  hints,
  headEnd,
  backText,
  children,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [leaving, leave] = useExit(onClose);
  const ownEnter = useRef(false);
  ownEnter.current = actions.some((a) => a.kbd === 'Enter');
  const may = useRef(mayClose);
  may.current = mayClose;
  const close = useCallback(() => {
    if (may.current?.() !== false) leave();
  }, [leave]);

  useActions([...actions, { id: 'close', label: closeLabel, icon: X, kbd: 'Escape', sfx: 'back', bar: !backText, run: close }], {
    passive,
  });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    const list = focusables(box);
    const first = usesFocus(getInputMode()) ? (list.find((el) => el.hasAttribute('data-autofocus')) ?? list[0]) : undefined;
    (first ?? box.querySelector<HTMLElement>('.dialog')!).focus({ preventScroll: true });
    const trap = (e: KeyboardEvent) => {
      // With a pointer in use no button has the focus, but Enter still presses the one that shows it.
      if (e.key === 'Enter' && !e.repeat && (e.target as HTMLElement).classList.contains('dialog') && !ownEnter.current) {
        const main = box.querySelector<HTMLButtonElement>('button[data-autofocus]:not([disabled]), a[data-autofocus]');
        if (main) {
          e.preventDefault();
          main.click();
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const all = Array.from(
        box.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => el.offsetParent !== null);
      if (!all.length) return e.preventDefault();
      const i = all.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : i === all.length - 1 ? 0 : i + 1;
      e.preventDefault();
      all[next].focus();
    };
    box.addEventListener('keydown', trap);
    return () => {
      box.removeEventListener('keydown', trap);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`overlay ${variant} ${className} ${leaving ? 'leaving' : ''}`}
      data-modal
      onPointerDown={(e) => outsideCloses && e.target === e.currentTarget && close()}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-ring="none">
        {variant === 'page' && hints ? (
          backText ? (
            <header className="page-head sub-head">
              <PageBack hints={hints} onBack={close} label={backText} text={backText} />
              <div className="head-end">{headEnd}</div>
            </header>
          ) : (
            <PageHead title={title} hints={hints} onBack={close} backLabel={closeLabel}>
              {headEnd}
            </PageHead>
          )
        ) : (
          <button type="button" className="icon-btn dialog-close" data-sfx="back" data-nav-skip aria-label={closeLabel} onClick={close}>
            <X strokeWidth={ICON_STROKE} aria-hidden />
          </button>
        )}
        {typeof children === 'function' ? children(close) : children}
      </div>
    </div>
  );
}
