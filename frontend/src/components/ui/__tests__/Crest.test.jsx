// @vitest-environment jsdom
// Group: frontend-components. A crest shows the club's logo, and its initials when there is none or it fails to load.
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Crest } from '../Crest';

describe('Crest', () => {
  it('shows the logo when there is one', () => {
    const { container } = render(<Crest name="Harbor Rovers" logoUrl="/logo.png" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/logo.png');
  });

  it('shows the initials when there is no logo', () => {
    const { container } = render(<Crest name="Harbor Rovers" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('HR');
  });

  it('falls back to the initials when the logo fails to load, and tries a new logo again', () => {
    const { container, rerender } = render(<Crest name="Harbor Rovers" logoUrl="/missing.png" />);
    fireEvent.error(container.querySelector('img'));
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('HR');
    rerender(<Crest name="Harbor Rovers" logoUrl="/new.png" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/new.png');
  });
});
