/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';

// A club's logo, or its initials on its colour. Decorative: the club's name is always written beside it.
export function Crest({ name, logoUrl, color, size = 40, className }) {
  const box = { width: size, height: size };
  if (logoUrl) return <img src={logoUrl} alt="" width={size} height={size} loading="lazy" decoding="async" style={box} className={cn('shrink-0 rounded-full object-contain', className)} />;
  const initials = String(name || '?').split(/\s+/).map((word) => word[0]).join('').slice(0, 3);
  return (
    <span aria-hidden="true" style={{ ...box, backgroundColor: color || undefined, fontSize: size * 0.32 }}
      className={cn('display grid shrink-0 place-items-center rounded-full bg-surface-input text-fg', className)}>{initials}</span>
  );
}
