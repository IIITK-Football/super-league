// The applicant's side of registration. The database decides (registration_check_answers); these mirror it so a problem
// shows while the person types and the form only offers what the form version asks. A value that gets through anyway is
// refused by the server with a message.
import { patternMatches } from '../components/admin/registrationForm';
import { cardStats, statValue } from './playerCard';

export const FIELD_KEYS = ['phone', 'residence', 'hostel', 'positions', 'foot', 'jersey'];
export const CONTACT_KEYS = ['phone', 'residence', 'hostel'];
export const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST']; // the EA FC positions
// The positions by line, each left to right as on the pitch, attack first.
export const POSITION_LINES = [
  { label: 'Attack', values: ['LW', 'CF', 'ST', 'RW'] },
  { label: 'Midfield', values: ['LM', 'CAM', 'CM', 'CDM', 'RM'] },
  { label: 'Defence', values: ['LWB', 'LB', 'CB', 'RB', 'RWB'] },
  { label: 'Goal', values: ['GK'] },
];
export const FOOT_CHOICES = [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }, { value: 'both', label: 'Both' }];
export const RESIDENCE_CHOICES = [{ value: 'hostel', label: 'Hostel' }];
const TITLES = { phone: 'Mobile number', residence: 'Residence', hostel: 'Hostel', positions: 'Preferred positions', foot: 'Preferred foot', jersey: 'Preferred jersey number' };

export const labelOf = (key, field) => field?.label || TITLES[key] || key;

const blank = (value) => value == null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);
const asText = (value, key, custom) => (custom ? value?.custom?.[key] : value?.[key]);

function holds(condition, answers, roll, visible) {
  if (condition.field === 'roll_number') return String(roll || '').toLowerCase().startsWith(String(condition.value).toLowerCase());
  if (!visible[condition.field]) return false;
  const have = asText(answers, condition.field, !FIELD_KEYS.includes(condition.field));
  if (blank(have)) return false;
  const text = String(have);
  return condition.op === 'prefix' ? text.toLowerCase().startsWith(String(condition.value).toLowerCase()) : text === condition.value;
}

// What the form shows for these answers: a field is shown unless it is hidden or its condition is not met. Conditions can
// depend on each other, so this settles in three passes like the database.
export function visibility(form, answers, roll) {
  const visible = {};
  for (const key of FIELD_KEYS) visible[key] = form.fields[key].mode !== 'hidden';
  for (const q of form.questions) visible[q.id] = true;
  for (let pass = 0; pass < 3; pass += 1) {
    for (const key of FIELD_KEYS) {
      const { condition, mode } = form.fields[key];
      if (condition) visible[key] = mode !== 'hidden' && holds(condition, answers, roll, visible);
    }
    for (const q of form.questions) if (q.condition) visible[q.id] = holds(q.condition, answers, roll, visible);
  }
  return visible;
}

// Problems by field or question id (`{ phone: 'Enter a 10-digit…' }`). `strict` also reports what is required but empty.
export function problems(form, answers, roll, hostels, strict = true) {
  const visible = visibility(form, answers, roll);
  const found = {};
  const check = (id, label, value, rule, required, pattern, message) => {
    if (!visible[id]) return;
    if (blank(value)) { if (strict && required) found[id] = `${label} is required.`; return; }
    if (pattern && !patternMatches(pattern, String(value).trim())) { found[id] = message || `Check ${label.toLowerCase()}.`; return; }
    const bad = rule?.(value);
    if (bad) found[id] = bad;
  };
  for (const key of FIELD_KEYS) {
    const field = form.fields[key];
    const rules = {
      phone: (v) => (/^\+?[0-9 -]{8,20}$/.test(String(v)) ? null : 'Enter a valid mobile number.'),
      hostel: (v) => (hostels.some((h) => h.id === v) ? null : 'Choose a hostel from the list.'),
      positions: (v) => (Array.isArray(v) && v.length === 1 && POSITIONS.includes(v[0]) ? null : 'Choose your position.'),
      jersey: (v) => (/^[0-9]{1,2}$/.test(String(v).trim()) ? null : 'Jersey number is 0 to 99.'),
    };
    check(key, labelOf(key, field), answers[key], rules[key], field.mode === 'required', field.pattern, field.patternMessage);
  }
  for (const q of form.questions) {
    const value = answers.custom?.[q.id];
    const rule = (v) => {
      if (['text', 'longtext'].includes(q.type)) {
        const n = String(v).trim().length;
        if (q.min != null && n < q.min) return `${q.label} is too short.`;
        if (q.max != null && n > q.max) return `${q.label} is too long.`;
      }
      if (q.type === 'number') {
        if (Number.isNaN(Number(v))) return `${q.label} needs a number.`;
        if (q.min != null && Number(v) < q.min) return `${q.label} is below ${q.min}.`;
        if (q.max != null && Number(v) > q.max) return `${q.label} is above ${q.max}.`;
      }
      if (q.type === 'choice' && !q.options.includes(v)) return `Choose one of the options for ${q.label}.`;
      return null;
    };
    check(q.id, q.label, value, rule, q.required, ['text', 'longtext'].includes(q.type) ? q.pattern : null, q.patternMessage);
  }
  return found;
}

// The body the server takes: only what is shown, empty text as nothing, numbers as numbers.
export function answerBody(form, answers, roll) {
  const visible = visibility(form, answers, roll);
  const body = {};
  for (const key of FIELD_KEYS) if (visible[key] && !blank(answers[key])) body[key] = key === 'jersey' ? Number(answers[key]) : answers[key];
  const custom = {};
  for (const q of form.questions) {
    const value = answers.custom?.[q.id];
    if (visible[q.id] && !blank(value)) custom[q.id] = q.type === 'number' ? Number(value) : value;
  }
  return { ...body, custom };
}

// The form's answers as they were stored on an application, ready to edit.
export function answersFromApplication(app) {
  return {
    phone: app.phone || '', residence: 'hostel', hostel: app.hostel_id || '',
    positions: (app.positions || []).filter((p) => POSITIONS.includes(p)).slice(0, 1), foot: app.foot || '', jersey: app.jersey == null ? '' : String(app.jersey), custom: { ...(app.custom || {}) },
  };
}
// Everyone who plays lives in a hostel (owner, 2026-12-03): residence is never asked and always reads as a hostel.
export const emptyAnswers = () => ({ phone: '', residence: 'hostel', hostel: '', positions: [], foot: '', jersey: '', custom: {} });

// "2d 04:11:09" to the close; null once it has passed.
export function countdown(to, now = Date.now()) {
  const left = new Date(to).getTime() - now;
  if (!(left > 0)) return null;
  const s = Math.floor(left / 1000);
  const days = Math.floor(s / 86400);
  const pad = (n) => String(n).padStart(2, '0');
  return { days, clock: `${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` };
}

// What the player's card does not hold yet: only those fields are asked, so a card that is complete asks nothing here.
// Every part is required (owner, 2026-12-13): someone without a player yet is asked the whole card (the form asks the foot).
export const missingCard = (player, position) => {
  if (!player) return { foot: false, rating: true, style: true, portrait: true, stats: cardStats(position), any: true };
  const foot = !player.attributes?.bio?.preferredFoot;
  const rating = player.overall_rating == null;
  const stats = cardStats(position).filter(({ key }) => statValue(player.attributes, key) == null);
  const style = !player.attributes?.playStyle;
  const portrait = !player.image_url;
  return { foot, rating, style, portrait, stats, any: foot || rating || style || portrait || stats.length > 0 };
};

export const blankFill = () => ({ foot: '', rating: '', style: '', portrait: '', portraitPreview: '', stats: {} });
const whole = (text) => /^[0-9]{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 99;
// The card sent with the submission: only what the card lacks, as the database expects it.
export const cardBody = (fill, missing) => {
  const body = {};
  if (missing.foot && fill.foot) body.foot = fill.foot;
  if (missing.style && fill.style) body.style = fill.style;
  if (missing.rating && whole(fill.rating)) body.rating = Number(fill.rating);
  if (missing.portrait && fill.portrait) body.portrait = fill.portrait;
  const stats = Object.fromEntries(missing.stats.filter(({ key }) => whole(fill.stats[key] || '')).map(({ key }) => [key, Number(fill.stats[key])]));
  if (Object.keys(stats).length) body.stats = stats;
  return body;
};
export const fillProblems = (fill, missing) => {
  const found = {};
  if (missing.foot && !fill.foot) found.foot = 'Choose your preferred foot.';
  if (missing.style && !fill.style) found.style = 'Choose your play style.';
  if (missing.portrait && !fill.portrait) found.portrait = 'Add your portrait.';
  if (missing.rating && !whole(fill.rating)) found.rating = 'Enter your overall rating, 1 to 99.';
  for (const { key } of missing.stats) if (!whole(fill.stats[key] || '')) found[key] = 'Enter 1 to 99.';
  return found;
};

