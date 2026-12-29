import { directory, markets } from '@/lib/find/international-records';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return markets.filter(a => a.region).map(a => ({ area: a.key }));
}

export function GET(_request: Request, { params }: { params: { area: string } }) {
  const rows = directory(params.area);
  if (!rows) return new Response(null, { status: 404 });
  return Response.json(rows, { headers: { 'X-Robots-Tag': 'noindex' } });
}
