/**
 * Something of the player's own (their look, the stickers they wear) that is changed at once, kept
 * on this device, and sent to the server they are signed in to a moment later.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isUnsent, keepOwn, setUnsent, settle, type Own } from '../storage/worn';

/** Turning a sticker or trying colours takes several presses: they are sent as one change. */
const SEND_MS = 500;

export function useOwn<T>(
  own: Own,
  kept: () => T,
  /** What the server has: undefined while signed out or before it has said. */
  theirs: T | null | undefined,
  /** The account it is, so that what is worn here is offered to a new one once. */
  account: string | undefined,
  send: (value: T) => Promise<unknown>,
): [T, (now: T) => void] {
  const [value, setValue] = useState(kept);
  const now = useRef({ value, theirs, send });
  now.current.theirs = theirs;
  now.current.send = send;
  const timer = useRef(0);
  const sending = useRef(false);
  const offered = useRef<string>(undefined);

  const push = useCallback(async () => {
    if (sending.current || now.current.theirs === undefined) return;
    sending.current = true;
    const sent = now.current.value;
    const ok = await now.current.send(sent).then(
      () => true,
      () => false,
    );
    sending.current = false;
    // Without a connection it waits for the next one (the server says then what it has).
    if (!ok) return;
    if (now.current.value === sent) setUnsent(own, false);
    else void push();
  }, [own]);

  useEffect(() => {
    // The answer to a change on its way: what was chosen here since must not jump back.
    if (sending.current) return;
    const what = settle(theirs, now.current.value, isUnsent(own));
    if (what === 'take') {
      now.current.value = theirs as T;
      setValue(theirs as T);
      keepOwn(own, theirs);
    } else if (what === 'send' && (theirs || offered.current !== account)) {
      offered.current = account;
      void push();
    }
  }, [theirs, account, own, push]);

  const change = useCallback(
    (next: T) => {
      now.current.value = next;
      setValue(next);
      keepOwn(own, next);
      setUnsent(own, true);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void push(), SEND_MS);
    },
    [own, push],
  );
  return [value, change];
}
