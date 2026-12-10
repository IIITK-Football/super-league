import { useCallback, useState } from 'react';

// When a form's problems show. A field's error first appears once the visitor leaves it (or tries to save); from then
// on it follows every keystroke and clears the moment the value is right. Typing never raises an error in a field not
// yet left. `problems` maps a field's key to its message.
// check(root): call on submit; returns true when there is nothing to fix, else shows every problem and brings the
// first invalid field into view with focus.
export function useFieldErrors(problems) {
  const [left, setLeft] = useState(() => new Set());
  const [submitted, setSubmitted] = useState(false);
  const shown = (key) => (submitted || left.has(key) ? problems[key] : undefined);
  const leave = (key) => () => setLeft((was) => (was.has(key) ? was : new Set(was).add(key)));
  const check = (root) => {
    if (!Object.keys(problems).length) return true;
    setSubmitted(true);
    requestAnimationFrame(() => {
      const first = (root ?? document).querySelector('[aria-invalid="true"]');
      first?.focus({ preventScroll: true });
      first?.scrollIntoView?.({ block: 'center' });
    });
    return false;
  };
  const reset = useCallback(() => { setLeft(new Set()); setSubmitted(false); }, []);
  return { shown, leave, check, reset };
}
