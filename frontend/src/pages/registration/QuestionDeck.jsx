/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, CornerDownLeft } from 'lucide-react';
import { Button } from '../../components/ui';
import { DURATION, EASE_OUT, SPRING } from '../../components/ui/motion';

// How far along the questions are: one segment per question, filled up to this one.
function Rail({ total, at }) {
  return (
    <div aria-hidden="true" className="flex gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="relative h-0.5 flex-1 overflow-hidden rounded-pill bg-rule">
          <motion.span className="absolute inset-0 origin-left rounded-pill bg-accent" initial={false}
            animate={{ scaleX: i <= at ? 1 : 0 }} transition={{ ...SPRING, delay: i === at ? 0.1 : 0 }} />
        </span>
      ))}
    </div>
  );
}

// The prompt assembles itself word by word, each word sharpening out of a blur as it rises into place.
function Prompt({ text }) {
  const words = String(text).split(' ');
  return (
    <h2 className="display-italic m-0 text-prompt leading-[0.95] text-fg [text-wrap:balance] laptop:text-h1">
      <span className="sr-only">{text}</span>
      {words.map((word, i) => (
        <motion.span key={`${i}-${word}`} aria-hidden="true" className="inline-block whitespace-pre"
          variants={{ enter: { opacity: 0, y: '0.5em', filter: 'blur(12px)' }, center: { opacity: 1, y: 0, filter: 'blur(0px)' } }}
          transition={{ duration: DURATION.slow, ease: EASE_OUT, delay: 0.05 + i * 0.07 }}>
          {word}{i < words.length - 1 ? ' ' : ''}
        </motion.span>
      ))}
    </h2>
  );
}

// One question: its prompt over its answer. Arriving after the first, it hands focus to its first control.
function Pane({ prompt, focus, children }) {
  const box = useRef(null);
  useEffect(() => {
    // With a mouse the first answer is ready for typing at once; on a phone the keyboard waits for a tap.
    const fine = typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
    if (!focus && !fine) return;
    const first = box.current?.querySelector('input:not([type=checkbox]), select, textarea, button[aria-pressed], [role=radio][tabindex="0"]');
    first?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <div ref={box} data-question className="grid gap-8">
      {prompt && <Prompt text={prompt} />}
      <motion.div variants={{ enter: { opacity: 0, y: 12 }, center: { opacity: 1, y: 0 } }} transition={{ duration: DURATION.slow, ease: EASE_OUT, delay: 0.25 }}>
        {children}
      </motion.div>
    </div>
  );
}

// The questions one at a time. The current one assembles after the last has dissolved, so two never overlap; Enter
// moves on. The way forward appears only once there is an answer to send. `footer` (the rules) sits over the action.
export function QuestionDeck({ id, prompt, at, total, direction = 1, moved, ready = true, onBack, onNext, nextLabel, busy, disabled, reason, footer, children, editingPortrait = false }) {
  const onKeyDown = (event) => {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT' || event.target.type === 'checkbox') return;
    event.preventDefault();
    onNext();
  };
  const typed = nextLabel === 'Continue';
  return (
    <section aria-label="Your registration" className="grid gap-10" onKeyDown={onKeyDown}>
      <div className="flex items-center gap-4">
        <AnimatePresence initial={false}>
          {at > 0 && !editingPortrait && (
            <motion.button key="back" type="button" onClick={onBack} aria-label="Back"
              initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }}
              className="press grid size-11 shrink-0 place-items-center rounded-full border border-rule text-fg-secondary hover:text-fg">
              <ArrowLeft aria-hidden="true" className="size-4" />
            </motion.button>
          )}
        </AnimatePresence>
        {total > 1 && <div className="flex-1"><Rail total={total} at={at} /></div>}
        <p aria-live="polite" className="sr-only">Question {at + 1} of {total}</p>
      </div>
      <AnimatePresence mode="wait" initial={false} custom={direction}>
        <motion.div key={id} custom={direction}
          variants={{
            enter: { opacity: 1 },
            center: { opacity: 1 },
            exit: (d) => ({ opacity: 0, y: d * -24, filter: 'blur(10px)', transition: { duration: 0.22, ease: 'easeIn' } }),
          }}
          initial="enter" animate="center" exit="exit">
          <Pane prompt={prompt} focus={moved}>{children}</Pane>
        </motion.div>
      </AnimatePresence>
      {footer}
      <div className="flex min-h-target flex-wrap items-center gap-5">
        <AnimatePresence>
          {!editingPortrait && (ready || !typed) && (
            <motion.span key="go" initial={{ opacity: 0, y: 10, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={SPRING} className="inline-flex flex-wrap items-center gap-5">
              <Button variant="primary" onClick={onNext} loading={busy} disabled={disabled} reason={reason} arrow={typed}>{nextLabel}</Button>
              {typed && <span aria-hidden="true" className="hidden items-center gap-1.5 text-note text-fg-muted laptop:inline-flex"><CornerDownLeft className="size-3.5" />Enter</span>}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
