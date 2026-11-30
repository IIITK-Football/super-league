// The choices on the review page. Names stay plain; the values live in palettes.css and tokens.css.
const list = (entries) => entries.map(([key, name]) => ({ key, name }));

export const PALETTES = list([
  ['emerald', 'Emerald'], ['pitch', 'Pitch'], ['lime', 'Lime'], ['plum', 'Plum'],
  ['magenta', 'Magenta'], ['crimson', 'Crimson'], ['lemon', 'Lemon'], ['trophy', 'Trophy'],
]);
export const FONTS = list([['anek', 'Extra wide'], ['anybody', 'Wide italic'], ['mona', 'Heavy italic'], ['shoulders', 'Condensed']]);
export const SHAPES = list([['soft', 'Soft'], ['sharp', 'Sharp'], ['round', 'Round']]);

export const FONT_HREF = 'https://fonts.googleapis.com/css2'
  + '?family=Anek+Latin:wdth,wght@75..125,400..800'
  + '&family=Anybody:ital,wdth,wght@0,50..150,400..900;1,50..150,400..900'
  + '&family=Archivo:wght@400..800'
  + '&family=Big+Shoulders:wght@400..900'
  + '&family=Hanken+Grotesk:wght@400..800'
  + '&family=Mona+Sans:ital,wdth,wght@0,75..125,400..900;1,75..125,400..900'
  + '&display=swap';
