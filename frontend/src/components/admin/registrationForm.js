// Registration form helpers for the dictator's settings screen. The database decides what a pattern, a field or a
// question may be (registration_form_valid); these mirror its rules so a mistake shows while typing, and a bad value that
// still gets through is refused by the database with a message.

export const FIELD_KEYS = ['phone', 'residence', 'hostel', 'positions', 'foot', 'jersey'];
export const FIELD_NAMES = {
  phone: 'Mobile number', residence: 'Residence', hostel: 'Hostel',
  positions: 'Preferred positions', foot: 'Preferred foot', jersey: 'Preferred jersey number',
};
// Only a typed answer has a pattern.
export const PATTERN_FIELDS = ['phone'];
export const QUESTION_TYPES = [
  { value: 'text', label: 'Short text' }, { value: 'longtext', label: 'Long text' },
  { value: 'choice', label: 'One choice' }, { value: 'multichoice', label: 'Several choices' },
  { value: 'yesno', label: 'Yes or no' }, { value: 'number', label: 'Number' }, { value: 'date', label: 'Date' },
];
export const PRESETS = [
  { label: 'Indian mobile', pattern: '(\\+91[ -]?)?[6-9][0-9]{9}', message: 'Enter a 10-digit Indian mobile number' },
  { label: 'Roll number', pattern: '[0-9]{4}[a-z]{3}[0-9]{3,4}', message: 'Enter your roll number, for example 2026bcs0001' },
  { label: 'Institute email', pattern: '[a-z0-9._-]+@iiitkottayam\\.ac\\.in', message: 'Use your institute email address' },
];

// What the database refuses, in the order it checks, with the reason a dictator reads.
export function patternProblem(pattern) {
  if (typeof pattern !== 'string' || !pattern) return 'Enter a pattern.';
  if (pattern.length > 200) return 'A pattern is at most 200 characters.';
  if (/\\[1-9]/.test(pattern)) return 'Backreferences are not allowed.';
  if (/\(\?([^:]|$)/.test(pattern)) return 'Only (?:…) groups are allowed: no lookahead, lookbehind, named groups or inline flags.';
  if (/\[\[[:.=]/.test(pattern)) return 'POSIX classes are not allowed. Write the characters out, for example [a-z].';
  if (/\\[AZmMyYpPkKxuU<>]/.test(pattern)) return 'That escape is read differently by the database and the browser. Write the characters out.';
  try { new RegExp(`^(?:${pattern})$`); } catch { return 'This pattern is not valid.'; }
  return null;
}

// A pattern is always matched whole, like the database does.
export function patternMatches(pattern, value) {
  if (patternProblem(pattern)) return null;
  return new RegExp(`^(?:${pattern})$`).test(String(value ?? ''));
}

export const fieldTitle = (key, field) => field?.label || FIELD_NAMES[key];

// Question ids are lower-case words with underscores, made from the label.
export function questionId(label, taken) {
  const base = String(label || 'question').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[^a-z]+/, '').slice(0, 36) || 'question';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}_${n}`;
  return id;
}

export function newQuestion(questions) {
  return { id: questionId('question', questions.map((q) => q.id)), type: 'text', label: 'New question', required: false };
}

// Fields a condition may name: the built-in fields, the roll number, and earlier questions.
export function conditionTargets(fields, questions, upTo) {
  // Everyone lives in a hostel (owner, 2026-12-03): residence is never offered as a condition.
  const keys = FIELD_KEYS.filter((k) => k !== upTo.field && k !== 'residence').map((k) => ({ value: k, label: fieldTitle(k, fields[k]) }));
  const earlier = questions.slice(0, upTo.index ?? questions.length).map((q) => ({ value: q.id, label: q.label }));
  return [{ value: 'roll_number', label: 'Roll number' }, ...keys, ...earlier];
}

// A problem with the form as it stands, or null: the same things the database checks.
// The FUT details are never optional or hidden.
export const FUT_KEYS = ['positions', 'foot', 'jersey'];

export function formProblem(fields, questions) {
  for (const key of FUT_KEYS) if (fields[key]?.mode !== 'required') return `${FIELD_NAMES[key]} is always required.`;
  for (const key of FIELD_KEYS) {
    const field = fields[key];
    if (field?.pattern !== undefined && patternProblem(field.pattern)) return `${FIELD_NAMES[key]}: ${patternProblem(field.pattern)}`;
    if (field?.condition && !String(field.condition.value || '').trim()) return `${FIELD_NAMES[key]}: the condition needs a value.`;
  }
  const seen = new Set();
  for (const [i, q] of questions.entries()) {
    const name = `Question ${i + 1}`;
    if (!String(q.label || '').trim()) return `${name}: add the question text.`;
    if (seen.has(q.id)) return `${name}: two questions share an id.`;
    seen.add(q.id);
    if (q.pattern !== undefined && patternProblem(q.pattern)) return `${name}: ${patternProblem(q.pattern)}`;
    if (['choice', 'multichoice'].includes(q.type) && (q.options?.filter((o) => o.trim()).length ?? 0) < 2) return `${name}: give at least two options.`;
    if (q.condition && !String(q.condition.value || '').trim()) return `${name}: the condition needs a value.`;
    if (q.min != null && q.max != null && q.min > q.max) return `${name}: the minimum is above the maximum.`;
  }
  return null;
}

// Strips what the database would refuse for a type, so a changed type never leaves a stale pattern or options behind.
export function cleanQuestion(q) {
  const out = { id: q.id, type: q.type, label: q.label.trim(), required: !!q.required };
  for (const key of ['help', 'placeholder']) if (q[key]?.trim()) out[key] = q[key].trim();
  if (['text', 'longtext'].includes(q.type) && q.pattern) {
    out.pattern = q.pattern;
    if (q.patternMessage?.trim()) out.patternMessage = q.patternMessage.trim();
  }
  if (['text', 'longtext', 'number'].includes(q.type)) for (const key of ['min', 'max']) if (typeof q[key] === 'number') out[key] = q[key];
  if (['choice', 'multichoice'].includes(q.type)) out.options = (q.options || []).map((o) => o.trim()).filter(Boolean);
  if (q.condition?.value?.trim()) out.condition = { field: q.condition.field, op: q.condition.op, value: q.condition.value.trim() };
  return out;
}

export function cleanField(f) {
  const out = { mode: f.mode };
  for (const key of ['label', 'help', 'patternMessage']) if (f[key]?.trim()) out[key] = f[key].trim();
  if (f.pattern) out.pattern = f.pattern;
  if (f.condition?.value?.trim()) out.condition = { field: f.condition.field, op: f.condition.op, value: f.condition.value.trim() };
  return out;
}

export function cleanForm(fields, questions) {
  return {
    fields: Object.fromEntries(FIELD_KEYS.map((key) => [key, cleanField(fields[key])])),
    questions: questions.map(cleanQuestion),
  };
}

export const sameForm = (a, b) => JSON.stringify(cleanForm(a.fields, a.questions)) === JSON.stringify(cleanForm(b.fields, b.questions));

// <input type="datetime-local"> works in local time; the database stores an instant.
export const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);
