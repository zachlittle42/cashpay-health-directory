import { pinFor } from '@/lib/find/pins';
import { NotVerified, Verified } from './Verified';

/**
 * Whether the clinic's street address matched a mapped address, which is also
 * whether it has a pin on /find. Server-only: it reads the coordinates file.
 */
export default function LocationCheck({ address, className }: { address?: string; className?: string }) {
  return pinFor(address)
    ? <Verified className={className}>Location verified</Verified>
    : <NotVerified className={className}>Location not verified</NotVerified>;
}
