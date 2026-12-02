// Icons load from the public base of the play-styles bucket, set per environment as VITE_MEDIA_BASE_PLAYSTYLES (the
// base is public, so it is safe in the bundle). Without a valid base there is no icon (`imageUrl` is null) and the
// card and profile show the style's name alone; nothing is hard-coded and nothing points at a broken image.
export function playStylesBase(value = import.meta.env.VITE_MEDIA_BASE_PLAYSTYLES) {
  try {
    const url = new URL(String(value ?? '').trim());
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    return url.protocol === 'https:' || local ? url.href.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

export const playStyleImageUrl = (image, base = playStylesBase()) => (base ? `${base}/${encodeURIComponent(image)}` : null);

export const PLAY_STYLES = [
  { id: 'acrobatic', name: 'Acrobatic', image: 'acrobatic.png', description: 'Improves volley accuracy and unlocks acrobatic volley animations.' },
  { id: 'aerial-fortress', name: 'Aerial Fortress', image: 'aerial fortress.png', description: 'Boosts jumping and physical presence in defensive aerial duels.' },
  { id: 'anticipate', name: 'Anticipate', image: 'anticipate.png', description: 'Improves standing tackles and helps keep the ball at your feet.' },
  { id: 'block', name: 'Block', image: 'block.png', description: 'Adds reach and improves the chance of making successful blocks.' },
  { id: 'chip-shot', name: 'Chip Shot', image: 'chipshot.png', description: 'Makes chip shots faster and more accurate.' },
  { id: 'cross-claimer', name: 'Cross Claimer', image: 'crossclaimer.png', description: 'Helps goalkeepers claim crosses with better reach, speed, and handling.' },
  { id: 'dead-ball', name: 'Dead Ball', image: 'deadball.png', description: 'Improves the speed, curve, and accuracy of set pieces.' },
  { id: 'deflector', name: 'Deflector', image: 'deflector-gk.png', description: 'Helps goalkeepers parry shots toward safer areas.' },
  { id: 'enforcer', name: 'Enforcer', image: 'enforcer.png', description: 'Improves shielding and shoulder challenges while dribbling.' },
  { id: 'far-reach', name: 'Far Reach', image: 'farreach.png', description: 'Extends goalkeeper diving reach and improves saves against long-range shots.' },
  { id: 'far-throw', name: 'Far Throw', image: 'farthrowgk.png', description: 'Lets goalkeepers launch longer throws to start counterattacks.' },
  { id: 'finesse-shot', name: 'Finesse Shot', image: 'finesseshot.png', description: 'Makes finesse shots quicker, more accurate, and more curved.' },
  { id: 'first-touch', name: 'First Touch', image: 'firsttouch.png', description: 'Reduces trapping errors and speeds up the transition into dribbling.' },
  { id: 'footwork', name: 'Footwork', image: 'footwork.png', description: 'Improves goalkeeper saves made with the feet, especially against low shots.' },
  { id: 'gamechanger', name: 'Gamechanger', image: 'gamechanger.png', description: 'Improves the accuracy of creative Fancy and Trivela shots.' },
  { id: 'incisive-pass', name: 'Incisive Pass', image: 'incisivepass.png', description: 'Improves through balls, swerve passes, and precision pass speed.' },
  { id: 'intercept', name: 'Intercept', image: 'intercept.png', description: 'Increases interception reach and the chance of keeping possession.' },
  { id: 'inventive', name: 'Inventive', image: 'inventice.png', description: 'Improves the accuracy of creative Fancy and Trivela passes.' },
  { id: 'jockey', name: 'Jockey', image: 'jockey.png', description: 'Improves sprint jockey speed and the transition from jockeying to sprinting.' },
  { id: 'long-ball-pass', name: 'Long Ball Pass', image: 'longpass.png', description: 'Makes lobbed and lofted through passes faster, more accurate, and harder to intercept.' },
  { id: 'long-throw', name: 'Long Throw', image: 'longthrow.png', description: 'Adds power to throw-ins so the ball can travel farther.' },
  { id: 'low-driven-shot', name: 'Low Driven Shot', image: 'lowdrivenshot.png', description: 'Improves the accuracy, speed, and execution time of low driven shots.' },
  { id: 'pinged-pass', name: 'Pinged Pass', image: 'pingedpass.png', description: 'Speeds up ground passes without making them harder for the receiver to control.' },
  { id: 'power-shot', name: 'Power Shot', image: 'powershot.png', description: 'Increases ball speed on power shots.' },
  { id: 'precision-header', name: 'Precision Header', image: 'precisionheader.png', description: 'Improves the accuracy and power of controlled attacking headers.' },
  { id: 'press-proven', name: 'Press Proven', image: 'pressproven.png', description: 'Improves close control and shielding while carrying the ball under pressure.' },
  { id: 'quick-step', name: 'Quick Step', image: 'quickstep.png', description: 'Improves acceleration during explosive sprints.' },
  { id: 'rapid', name: 'Rapid', image: 'rapid.png', description: 'Raises sprint speed while dribbling and reduces errors on knock-ons.' },
  { id: 'relentless', name: 'Relentless', image: 'relentless.png', description: 'Reduces fatigue during play and improves recovery at half-time.' },
  { id: 'rush-out', name: 'Rush Out', image: 'rushout.png', description: 'Helps goalkeepers rush out faster and react to close-range and through-ball situations.' },
  { id: 'slide-tackle', name: 'Slide Tackle', image: 'slidetackle.png', description: 'Improves slide tackle coverage and can help bring the ball under control.' },
  { id: 'technical', name: 'Technical', image: 'technical.png', description: 'Improves controlled sprint speed and precision on wide dribbling turns.' },
  { id: 'tiki-taka', name: 'Tiki Taka', image: 'tikitaka.png', description: 'Improves short ground passes and difficult first-time passes.' },
  { id: 'trickster', name: 'Trickster', image: 'trickster.png', description: 'Unlocks unique flick skill moves and increases agility while strafe dribbling.' },
].map((style) => ({ ...style, get imageUrl() { return playStyleImageUrl(style.image); } }));

export const getPlayStyle = (id) => PLAY_STYLES.find((style) => style.id === id) || null;
