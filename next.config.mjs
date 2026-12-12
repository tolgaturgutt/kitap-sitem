import os from 'node:os';

// Geliştirme sunucusuna aynı Wi-Fi'deki telefondan girebilmek için
// bilgisayarın yerel ağ adreslerine izin ver (sadece "npm run dev" için geçerli).
const localNetworkAddresses = Object.values(os.networkInterfaces())
  .flat()
  .filter((net) => net && net.family === 'IPv4' && !net.internal)
  .map((net) => net.address);

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Tünel adresleri: telefondan farklı ağdan test etmek için (cloudflared / ngrok)
  allowedDevOrigins: [...localNetworkAddresses, '*.trycloudflare.com', '*.ngrok-free.app'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
  images: {
    // Daha küçük görseller: önce AVIF, olmazsa WebP. Optimize edilen kapaklar 1 gün
    // önbellekte kalır (kapak dosya adları her yüklemede değiştiği için güvenli).
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 86400,
    dangerouslyAllowSVG: true, // 👈 KRİTİK AYAR: SVG formatına izin ver
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
      {
        protocol: 'https',
        hostname: 'supabase.kitaplab.com',
      },
      {
        protocol: 'https',
        hostname: 'api.dicebear.com',
      },
    ],
  },
};

export default nextConfig;
