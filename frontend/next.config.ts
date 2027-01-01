import type { NextConfig } from 'next';

const isDesktopExport = process.env.DESKTOP_STATIC_EXPORT === '1';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(isDesktopExport ? { output: 'export', images: { unoptimized: true } } : {}),
  webpack: (config) => {
    config.externals = [...(config.externals ?? []), { canvas: 'canvas' }];
    return config;
  },
};

export default nextConfig;
