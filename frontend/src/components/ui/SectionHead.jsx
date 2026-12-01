/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';

// `inline` keeps an action on the title's row; `title-block` puts it under the title until laptop width.
export function SectionHead({ title, as: Heading = 'h2', action, placement = 'inline', className }) {
  return (
    <div className={cn('font-body mb-4 flex gap-x-4 gap-y-6 border-b border-outline pb-4',
      placement === 'inline' ? 'flex-wrap items-center justify-between' : 'flex-col items-start laptop:flex-row laptop:items-center laptop:justify-between', className)}>
      <Heading className="display-italic m-0 max-w-full text-balance text-h1 leading-[0.95] text-fg [overflow-wrap:anywhere] laptop:text-h1-lg">{title}</Heading>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
