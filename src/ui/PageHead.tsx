/**
 * The head of a screen: the way back, its name, and at the far end what can be done from it.
 * Every screen under the main menu has the same one, so Back is always in the same place.
 */
import type { ReactNode } from 'react';
import { backInput } from '../input/pads';
import { Hint, type useHints } from './actions';

interface Props {
  title: string;
  hints: ReturnType<typeof useHints>;
  onBack(): void;
  /** What going back does, where it is more than going back. */
  backLabel?: string;
  children?: ReactNode;
  className?: string;
}

export function PageBack({
  hints,
  onBack,
  label = 'Back',
  text,
}: {
  hints: Props['hints'];
  onBack(): void;
  label?: string;
  /** Said beside the key, on a bright scene that has its title in large below. */
  text?: string;
}) {
  return (
    // The controller has a button for it, so its focus passes this by.
    <button
      type="button"
      className={`page-back ${text ? 'plain' : ''}`}
      data-action="back"
      data-sfx="back"
      data-nav-skip
      aria-label={label}
      title={label}
      onClick={onBack}
    >
      <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden>
        <path d="M9 1.5 3.5 7 9 12.5" />
      </svg>
      <Hint kbd="Escape" pad={backInput(hints.style)} {...hints} />
      {text}
    </button>
  );
}

export function PageHead({ title, hints, onBack, backLabel, children, className = '' }: Props) {
  return (
    <header className={`page-head sub-head ${className}`}>
      <PageBack hints={hints} onBack={onBack} label={backLabel} />
      <h1 className="page-title">{title}</h1>
      <div className="head-end">{children}</div>
    </header>
  );
}
