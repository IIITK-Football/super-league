// The full set of preview tags for one share_meta answer: Open Graph (with the image's size, type and alt text, which
// lets WhatsApp and others show the large preview on the first share) and the matching Twitter tags. Every value comes
// from the answer; nothing is written here.

export const escape = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\x22/g, '&quot;').replace(/\x27/g, '&#39;');

// [attribute, key, value] for each tag, in a stable order; empty values are left out.
export function shareTags(meta, origin) {
  const absolute = (value) => (value ? new URL(value, origin).href : null);
  const image = meta.image ?? {};
  const tags = [
    ['name', 'description', meta.description],
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', meta.site_name],
    ['property', 'og:title', meta.title],
    ['property', 'og:description', meta.description],
    ['property', 'og:url', absolute(meta.url)],
    ['property', 'og:image', absolute(image.url)],
    ['property', 'og:image:width', image.width],
    ['property', 'og:image:height', image.height],
    ['property', 'og:image:type', image.type],
    ['property', 'og:image:alt', image.alt],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', meta.title],
    ['name', 'twitter:description', meta.description],
    ['name', 'twitter:image', absolute(image.url)],
    ['name', 'twitter:image:alt', image.alt],
  ];
  return tags.filter(([, , value]) => value !== null && value !== undefined && value !== '');
}

export function renderShareTags(meta, origin) {
  return shareTags(meta, origin).map(([attribute, key, value]) => `<meta ${attribute}="${key}" content="${escape(value)}" />`).join('');
}
