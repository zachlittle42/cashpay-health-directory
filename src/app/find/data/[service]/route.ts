import { finderData } from '@/lib/find/listings';
import { SERVICES, type ServiceKey } from '@/lib/find/types';

// One static JSON file per service, built with the site.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return SERVICES.map(({ key }) => ({ service: key }));
}

export function GET(_request: Request, { params }: { params: { service: string } }) {
  return Response.json(finderData(params.service as ServiceKey), { headers: { 'X-Robots-Tag': 'noindex' } });
}
