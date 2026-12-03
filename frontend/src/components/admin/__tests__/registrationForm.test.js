import { expect, it } from 'vitest';
import { PRESETS, cleanForm, cleanQuestion, formProblem, newQuestion, patternMatches, patternProblem, questionId, sameForm } from '../registrationForm';

const fields = () => Object.fromEntries(['phone', 'residence', 'hostel', 'positions', 'foot', 'jersey'].map((k) => [k, { mode: ['positions', 'foot', 'jersey'].includes(k) ? 'required' : 'optional' }]));


it('refuses the patterns the database refuses, and says why', () => {
  expect(patternProblem('')).toMatch(/Enter a pattern/);
  expect(patternProblem('a'.repeat(201))).toMatch(/200/);
  expect(patternProblem('(a)\\1')).toMatch(/Backreferences/);
  expect(patternProblem('(?<=a)b')).toMatch(/lookbehind/);
  expect(patternProblem('(?i)abc')).toMatch(/inline flags/);
  expect(patternProblem('[[:alpha:]]')).toMatch(/POSIX/);
  expect(patternProblem('\\mword')).toMatch(/escape/);
  expect(patternProblem('([a-z')).toMatch(/not valid/);
  expect(patternProblem('(?:\\+91)?[6-9][0-9]{9}')).toBeNull();
});

it('matches the whole value, never a part', () => {
  const phone = PRESETS[0].pattern;
  expect(patternMatches(phone, '9876543210')).toBe(true);
  expect(patternMatches(phone, '+91 9876543210')).toBe(true);
  expect(patternMatches(phone, 'x9876543210')).toBe(false);
  expect(patternMatches(phone, '12345')).toBe(false);
  expect(patternMatches('(a)\\1', 'aa')).toBeNull();
});

it('makes unique lower-case ids from labels', () => {
  expect(questionId('Entrance rank!', [])).toBe('entrance_rank');
  expect(questionId('Entrance rank', ['entrance_rank'])).toBe('entrance_rank_2');
  expect(questionId('2026 batch', [])).toBe('batch');
  expect(newQuestion([{ id: 'question' }]).id).toBe('question_2');
});

it('finds the first problem with a form', () => {
  expect(formProblem(fields(), [])).toBeNull();
  expect(formProblem({ ...fields(), phone: { mode: 'required', pattern: '(a)\\1' } }, [])).toMatch(/Mobile number: Backreferences/);
  expect(formProblem(fields(), [{ id: 'a', type: 'choice', label: 'Kit', required: true, options: ['S', ' '] }])).toMatch(/at least two options/);
  expect(formProblem(fields(), [{ id: 'a', type: 'text', label: ' ', required: false }])).toMatch(/question text/);
  expect(formProblem(fields(), [{ id: 'a', type: 'number', label: 'N', required: false, min: 5, max: 1 }])).toMatch(/minimum is above/);
  expect(formProblem({ ...fields(), hostel: { mode: 'optional', condition: { field: 'residence', op: 'equals', value: '' } } }, [])).toMatch(/needs a value/);
});

it('drops what a changed question type cannot carry', () => {
  const q = { id: 'a', type: 'yesno', label: ' Allergy? ', required: true, pattern: '[a-z]+', options: ['x', 'y'], min: 1, condition: { field: 'foot', op: 'equals', value: ' ' } };
  expect(cleanQuestion(q)).toEqual({ id: 'a', type: 'yesno', label: 'Allergy?', required: true });
  expect(cleanQuestion({ ...q, type: 'text', condition: { field: 'foot', op: 'equals', value: 'left' } }))
    .toEqual({ id: 'a', type: 'text', label: 'Allergy?', required: true, pattern: '[a-z]+', min: 1, condition: { field: 'foot', op: 'equals', value: 'left' } });
});

it('compares forms by what would be saved', () => {
  const a = { fields: fields(), questions: [] };
  expect(sameForm(a, { fields: { ...fields(), phone: { mode: 'optional', label: '  ' } }, questions: [] })).toBe(true);
  expect(sameForm(a, { fields: { ...fields(), phone: { mode: 'required' } }, questions: [] })).toBe(false);
  expect(Object.keys(cleanForm(a.fields, []).fields)).toHaveLength(6);
});
