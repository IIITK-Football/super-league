// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PortraitEditor from '../PortraitEditor';
import { removePortraitBackground, renderPortrait } from '../../../lib/portraitImage';

vi.mock('../CardShowcase', () => ({
  default: ({ portrait }) => <img src={portrait.url} alt="Card portrait preview" />,
}));
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react');
  return { default: ({ onCropComplete, rotation }) => {
    useEffect(() => { onCropComplete(null, { x: 20, y: 0, width: 400, height: 400 }); }, [rotation]); // eslint-disable-line react-hooks/exhaustive-deps
    return <div />;
  } };
});
vi.mock('../../../lib/portraitImage', async (original) => ({
  ...(await original()),
  renderPortrait: vi.fn(),
  removePortraitBackground: vi.fn(),
}));

const jpeg = new File(['source'], 'phone.jpg', { type: 'image/jpeg' });
const cropped = new File(['crop'], 'portrait.png', { type: 'image/png' });
const cutout = new File(['cutout'], 'portrait.png', { type: 'image/png' });
const choose = () => fireEvent.change(screen.getByLabelText('Portrait file'), { target: { files: [jpeg] } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name, exact: true }));

beforeEach(() => {
  vi.stubGlobal('Image', class { src = ''; decode = vi.fn().mockResolvedValue(undefined); });
  vi.stubGlobal('URL', { createObjectURL: vi.fn((file) => `blob:${file === cropped ? 'crop' : file === cutout ? 'cutout' : 'source'}`), revokeObjectURL: vi.fn() });
  renderPortrait.mockResolvedValue(cropped);
  removePortraitBackground.mockReset();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('previews the framed photo, rotates it, and only emits the prepared PNG on confirmation', async () => {
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await screen.findByAltText('Card portrait preview');
  expect(onUse).not.toHaveBeenCalled();
  const toggle = screen.getByRole('checkbox', { name: 'Remove background' });
  expect(toggle.checked).toBe(true);
  fireEvent.click(toggle);
  click('Rotate 90°');
  await waitFor(() => expect(renderPortrait).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 90));
  await screen.findByAltText('Card portrait preview');
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
  expect(screen.queryByRole('region', { name: 'Portrait editor' })).toBeNull();
});

it('can keep the background again after previewing a cutout', async () => {
  removePortraitBackground.mockResolvedValue(cutout);
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await screen.findByAltText('Card portrait preview');
  await waitFor(() => expect(screen.getByAltText('Card portrait preview').getAttribute('src')).toBe('blob:cutout'));
  expect(screen.getByAltText('Card portrait preview').getAttribute('src')).toBe('blob:cutout');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Remove background' }));
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
});

it('keeps the prepared crop available when removal fails', async () => {
  removePortraitBackground.mockRejectedValue(new Error('offline'));
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await screen.findByAltText('Card portrait preview');
  expect((await screen.findByRole('alert')).textContent).toMatch(/original background/i);
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
});

it('cancels in-flight automatic removal when switched off and lets the original crop save', async () => {
  removePortraitBackground.mockImplementation(() => new Promise(() => {}));
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await waitFor(() => expect(removePortraitBackground).toHaveBeenCalledTimes(1));
  const [, signal] = removePortraitBackground.mock.calls[0];
  const toggle = screen.getByRole('checkbox', { name: 'Remove background' });
  expect(toggle.checked).toBe(true);
  fireEvent.click(toggle);
  expect(signal.aborted).toBe(true);
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
});
