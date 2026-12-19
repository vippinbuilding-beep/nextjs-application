/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@vippin/core", "@vippin/ui", "@vippin/supabase"],
  // `sharp` is a native module (image transcoding in our upload routes); keep it
  // external so it is required at runtime instead of being bundled.
  serverExternalPackages: ["sharp"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        // Covers both public objects and short-lived signed URLs, which our
        // thumbnail route redirects to.
        pathname: "/storage/v1/object/**",
      },
    ],
  },
  // "Gravações" was renamed to "Vídeos": old links (notifications, shares) keep working.
  async redirects() {
    return [
      { source: "/painel/membros/gravacoes/:path*", destination: "/painel/membros/videos/:path*", permanent: true },
      { source: "/:creator/membros/gravacoes/:path*", destination: "/:creator/membros/videos/:path*", permanent: true },
      { source: "/:creator/gravacoes/:path*", destination: "/:creator/videos/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
