import type { ReactNode } from 'react';
import { BadgeCheck, CircleDashed } from 'lucide-react';

// The site's one vocabulary for what it has checked about a clinic, on the map and
// on city pages. A price is verified when we read it on the clinic's own site; a
// location is verified when the street address matched a mapped address. Anything
// else says "not verified". /find#verified spells both out for readers.
// A dashed mark means not verified, the same as the dashed pins on the map.

export function Verified({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap font-semibold text-emerald-700 ${className}`}>
      <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

export function NotVerified({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-gray-600 ${className}`}>
      <CircleDashed className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

/** The line under a verified price on a clinic card: where we read it, and when. */
export function PriceVerified({ month, className = '' }: { month: string; className?: string }) {
  return (
    <div className={`text-xs ${className}`}>
      <Verified>
        Price verified
        <span className="font-normal text-gray-500">&middot; clinic site, {month}</span>
      </Verified>
    </div>
  );
}

/** The line under the directory's own figure (or its note, when it has no figure), where no price has been verified. */
export function PriceNotVerified({ estimate, className = '' }: { estimate: string; className?: string }) {
  return (
    <div className={`text-xs ${className}`}>
      <NotVerified>{/\d/.test(estimate) ? 'Estimate \u00b7 price not verified' : 'Price not verified'}</NotVerified>
    </div>
  );
}
