import { readFileSync } from 'fs';
import path from 'path';

// The map library draws its tiles in a web worker, which it ships as a separate file.
// Serving that file from here keeps it the same version as the library and out of the
// bundler, whose minifier cannot parse it. Built once, then served as a static file.
export const dynamic = 'force-static';

export function GET() {
  const file = path.join(process.cwd(), 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
  const code = readFileSync(file, 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
  return new Response(code, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'X-Robots-Tag': 'noindex' } });
}
