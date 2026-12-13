// Template geometry, independent of any canvas: which slots a layout draws and in what order, where an image sits in
// its box, and how a line of text is fitted (shrink first, then wrap, never overflow).

export const POSTER_WIDTH = 2400;
export const POSTER_HEIGHT = 1260;

// The layer each kind of slot belongs to. Whatever z a template gives, the layers are drawn in this order:
// the background plate, the logos, type set behind the players, the players, the light and overlay, then the text.
const LAYER = { plate: 0, logo: 1, backtext: 1.5, player: 2, light: 3, overlay: 3, text: 4 };

/** The slots of one layout ('players' or 'logos'), in drawing order (layer, then z, then the template's order). */
export function layoutSlots(template, layout) {
  const slots = template?.layouts?.[layout];
  if (!Array.isArray(slots)) throw new Error(`The template has no "${layout}" layout.`);
  for (const slot of slots) {
    if (!(slot.kind in LAYER)) throw new Error(`Unknown slot kind "${slot.kind}" in ${slot.name ?? 'a slot'}.`);
  }
  return slots
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => LAYER[a.slot.kind] - LAYER[b.slot.kind] || (a.slot.z ?? 0) - (b.slot.z ?? 0) || a.index - b.index)
    .map(({ slot }) => slot);
}

/** The box an anchor point names: x/y is the anchor's position, w/h the box size. */
export function boxOf({ x, y, w, h, anchor = 'top-left' }) {
  const [v, hz] = anchor === 'center' ? ['center', 'center'] : anchor.split('-');
  const left = hz === 'left' ? x : hz === 'right' ? x - w : x - w / 2;
  const top = v === 'top' ? y : v === 'bottom' ? y - h : y - h / 2;
  return { left, top, w, h };
}

/**
 * Where an image of natural size nw×nh is drawn in a box: 'contain' fits it whole, 'cover' fills the box (cropped by the
 * caller's clip). maxScale caps enlargement of raster images so a 500 px portrait is never blown up past it.
 */
export function placeImage(box, nw, nh, { fit = 'contain', anchor = 'bottom-center', maxScale = Infinity } = {}) {
  const scale = Math.min(fit === 'cover' ? Math.max(box.w / nw, box.h / nh) : Math.min(box.w / nw, box.h / nh), maxScale);
  const w = nw * scale;
  const h = nh * scale;
  const [v, hz] = anchor === 'center' ? ['center', 'center'] : anchor.split('-');
  const x = hz === 'left' ? box.left : hz === 'right' ? box.left + box.w - w : box.left + (box.w - w) / 2;
  const y = v === 'top' ? box.top : v === 'bottom' ? box.top + box.h - h : box.top + (box.h - h) / 2;
  return { x, y, w, h };
}

function wrap(words, size, width, measure) {
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next, size) <= width) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Fit text in a box. rule: { size, minSize, wrapMinSize = minSize, maxLines = 1, lineHeight = 1 }. measure(text, size)
 * returns the width. One line is shrunk from size to minSize first; only then is it wrapped (up to maxLines, from size
 * down to wrapMinSize, so a long name may go smaller than a single line would rather than lose words). At that floor any
 * line still too wide, and the last line when words are left over, is cut with an ellipsis, so text never leaves its
 * box; the result then says `cut`.
 */
export function fitText(text, rule, box, measure) {
  const { size, minSize = size, wrapMinSize = minSize, maxLines = 1, lineHeight = 1 } = rule;
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { size, lines: [] };
  const step = Math.max(1, Math.round(size * 0.02));
  for (let lines = 1; lines <= maxLines; lines += 1) {
    for (let s = size; s >= (lines === 1 ? minSize : wrapMinSize); s -= step) {
      const wrapped = lines === 1 ? [words.join(' ')] : wrap(words, s, box.w, measure);
      if (wrapped.length <= lines && wrapped.every((l) => measure(l, s) <= box.w) && wrapped.length * s * lineHeight <= box.h + 0.5) {
        return { size: s, lines: wrapped };
      }
    }
  }
  // Nothing fits: the smallest size, maxLines lines, whatever is too long cut short.
  const s = maxLines > 1 ? wrapMinSize : minSize;
  const wrapped = wrap(words, s, box.w, measure);
  const kept = wrapped.slice(0, Math.max(1, Math.min(maxLines, Math.floor(box.h / (s * lineHeight)) || 1)));
  const shorten = (line, more) => {
    if (!more && measure(line, s) <= box.w) return line;
    let rest = line;
    while (rest.length > 1 && measure(`${rest}…`, s) > box.w) rest = rest.slice(0, -1).trimEnd();
    return `${rest}…`;
  };
  const lines = kept.map((line, i) => shorten(line, i === kept.length - 1 && wrapped.length > kept.length));
  return { size: s, lines, cut: lines.some((line, i) => line !== kept[i]) };
}

/** Read a slot's source path ('home.name', 'when') from the poster's slots. */
export const valueAt = (slots, path) => String(path ?? '').split('.').reduce((value, key) => (value == null ? value : value[key]), slots);
