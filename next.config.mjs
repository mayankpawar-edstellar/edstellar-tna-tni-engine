import fs from "fs";
import path from "path";

// Onboarding a new organisation runs `prisma migrate deploy` against its new schema at runtime
// (lib/platform/migrate.ts spawns the Prisma CLI). On serverless hosts (Vercel) only traced files
// ship with a function, so the CLI, its dependencies, the schema engine and the migrations must be
// added explicitly to the routes that provision organisations.
function packageClosure(root) {
  const seen = new Set();
  const queue = [root];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    const pj = path.join("node_modules", name, "package.json");
    if (!fs.existsSync(pj)) continue;
    seen.add(name);
    const json = JSON.parse(fs.readFileSync(pj, "utf8"));
    queue.push(...Object.keys(json.dependencies || {}));
    queue.push(...Object.keys(json.optionalDependencies || {}).filter((d) => fs.existsSync(path.join("node_modules", d))));
  }
  return [...seen].map((name) => `./node_modules/${name}/**/*`);
}

const prismaCliFiles = [...packageClosure("prisma"), "./prisma/schema.prisma", "./prisma/migrations/**/*"];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The engine runs long-ish AI/import jobs from route handlers on localhost.
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  outputFileTracingIncludes: {
    "/api/onboard": prismaCliFiles,
    "/api/platform/tenants": prismaCliFiles,
  },
};

export default nextConfig;
