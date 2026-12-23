/** A few choices side by side, one of them on: the switch used in panes and on bright scenes. */
interface Props<T extends string> {
  /** What is chosen here, for a screen reader (the words beside it say it to everyone else). */
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  onPick(value: NoInfer<T>): void;
  className?: string;
}

export function Seg<T extends string>({ label, value, options, onPick, className = '' }: Props<T>) {
  return (
    <div className={`segbar ${className}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          className={o.value === value ? 'on' : ''}
          aria-checked={o.value === value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
