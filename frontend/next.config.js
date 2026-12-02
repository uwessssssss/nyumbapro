/** @type {import('next').NextConfig} */
const nextConfig = {
  // Proxy /api/* to the backend container. In docker-compose the backend is
  // reachable at http://api:8080; locally it's http://localhost:8080. The env
  // var lets both work. This is THE wiring: the browser calls /api/... on the
  // frontend origin, Next forwards it to the real backend (no CORS headaches).
  async rewrites() {
    const target = process.env.BACKEND_URL || "http://localhost:8080";
    return [{ source: "/api/:path*", destination: `${target}/api/:path*` }];
  },
};
module.exports = nextConfig;
