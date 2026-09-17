/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The engine runs long-ish AI/import jobs from route handlers on localhost.
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
