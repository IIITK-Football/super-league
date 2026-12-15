// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PortraitEditor from '../PortraitEditor';
import { loadSavedPortrait, removePortraitBackground, renderPortrait } from '../../../lib/portraitImage';

vi.mock('../FutCard', () => ({
  default: ({ portrait }) => <img src={portrait.url} alt="Card portrait preview" />,
}));
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react');
  return { default: ({ onCropComplete, rotation }) => {
    useEffect(() => { onCropComplete({ x: 20, y: 0, width: 80, height: 80 }); }, [rotation]); // eslint-disable-line react-hooks/exhaustive-deps
    return <div />;
  } };
});
vi.mock('../../../lib/portraitImage', async (original) => ({
  ...(await original()),
  loadSavedPortrait: vi.fn(),
  renderPortrait: vi.fn(),
  removePortraitBackground: vi.fn(),
}));

const jpeg = new File(['source'], 'phone.jpg', { type: 'image/jpeg' });
const cropped = new File(['crop'], 'portrait.png', { type: 'image/png' });
const cutout = new File(['cutout'], 'portrait.png', { type: 'image/png' });
const choose = () => fireEvent.change(screen.getByLabelText('Portrait file'), { target: { files: [jpeg] } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name, exact: true }));
const preview = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Preview photo' }).getAttribute('aria-disabled')).toBeNull());
  click('Preview photo');
  await screen.findByAltText('Card portrait preview');
};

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
  await screen.findByRole('heading', { name: 'Crop portrait' });
  expect(screen.queryByRole('checkbox', { name: 'Remove background' })).toBeNull();
  expect(removePortraitBackground).not.toHaveBeenCalled();
  expect(onUse).not.toHaveBeenCalled();
  click('Rotate 90°');
  await waitFor(() => expect(renderPortrait).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 90));
  await preview();
  expect(screen.getByRole('switch', { name: 'Remove background' }).checked).toBe(true);
  click('Back to crop');
  expect(screen.queryByRole('checkbox', { name: 'Remove background' })).toBeNull();
  await preview();
  fireEvent.click(screen.getByRole('switch', { name: 'Remove background' }));
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
  expect(screen.queryByRole('region', { name: 'Portrait editor' })).toBeNull();
});

it('can keep the background again after previewing a cutout', async () => {
  removePortraitBackground.mockResolvedValue(cutout);
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await preview();
  await waitFor(() => expect(screen.getByAltText('Card portrait preview').getAttribute('src')).toBe('blob:cutout'));
  expect(screen.getByAltText('Card portrait preview').getAttribute('src')).toBe('blob:cutout');
  fireEvent.click(screen.getByRole('switch', { name: 'Remove background' }));
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
});

it('keeps the prepared crop available when removal fails', async () => {
  removePortraitBackground.mockRejectedValue(new Error('offline'));
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await preview();
  expect((await screen.findByRole('alert')).textContent).toMatch(/original background/i);
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
});

it('cancels in-flight automatic removal when switched off and lets the original crop save', async () => {
  removePortraitBackground.mockImplementation(() => new Promise(() => {}));
  const onUse = vi.fn();
  render(<PortraitEditor onUse={onUse} />);
  choose();
  await preview();
  await waitFor(() => expect(removePortraitBackground).toHaveBeenCalledTimes(1));
  const [, signal] = removePortraitBackground.mock.calls[0];
  const toggle = screen.getByRole('switch', { name: 'Remove background' });
  expect(toggle.checked).toBe(true);
  fireEvent.click(toggle);
  expect(signal.aborted).toBe(true);
  click('Use photo');
  expect(onUse).toHaveBeenCalledExactlyOnceWith(cropped);
});

it('reopens a saved portrait in the same crop and preview steps without uploading it', async () => {
  const onUse = vi.fn();
  const saved = 'https://media.example/players/saved.png';
  loadSavedPortrait.mockResolvedValueOnce(jpeg);
  render(<PortraitEditor card={{ player: { id: 'player', image_url: saved } }} onUse={onUse} />);
  click('Edit photo');
  await screen.findByRole('heading', { name: 'Crop portrait' });
  expect(loadSavedPortrait).toHaveBeenCalledWith(saved, 'player', expect.any(AbortSignal));
  await preview();
  expect(screen.getByRole('switch', { name: 'Remove background' }).checked).toBe(true);
  click('Cancel');
  expect(onUse).not.toHaveBeenCalled();
});

it('offers one way in: add with no photo, edit with one, and choose another from inside the editor', async () => {
  const none = render(<PortraitEditor text="Add portrait" onUse={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Add portrait' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit photo' })).toBeNull();
  none.unmount();

  loadSavedPortrait.mockResolvedValueOnce(jpeg);
  render(<PortraitEditor text="Add portrait" card={{ player: { id: 'player', image_url: 'https://media.example/players/saved.png' } }} onUse={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Add portrait' })).toBeNull();
  click('Edit photo');
  await screen.findByRole('heading', { name: 'Crop portrait' });
  // While editing, the entry button is gone and replacing the photo is a step inside the editor.
  expect(screen.queryByRole('button', { name: 'Edit photo' })).toBeNull();
  const picker = screen.getByLabelText('Portrait file');
  const open = vi.spyOn(picker, 'click');
  click('Choose another photo');
  expect(open).toHaveBeenCalledOnce();
});
