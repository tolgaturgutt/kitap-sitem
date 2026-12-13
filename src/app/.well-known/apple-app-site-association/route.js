import { NextResponse } from 'next/server';

// iOS Universal Links: kitaplab.com linklerinin iPhone'da uygulamada açılması için.
// Apple Developer hesabındaki Team ID, sunucuda APPLE_TEAM_ID ortam değişkenine yazılınca etkinleşir.
// (Android karşılığı: public/.well-known/assetlinks.json)
export const dynamic = 'force-dynamic';

const PATHS = ['/kitap/*', '/yazar/*', '/kategori*', '/pano/*', '/panolar', '/alintilar*', '/etkinlikler*', '/siralama', '/en-cok-okunanlar', '/sifre-yenile*'];

export function GET() {
  const teamId = (process.env.APPLE_TEAM_ID || '').trim();
  if (!teamId) return new NextResponse('Not found', { status: 404 });

  return NextResponse.json(
    {
      applinks: {
        apps: [],
        details: [
          {
            appIDs: [`${teamId}.com.tolga.kitaplab`],
            components: PATHS.map((path) => ({ '/': path })),
          },
        ],
      },
    },
    { headers: { 'Cache-Control': 'public, max-age=3600' } }
  );
}
