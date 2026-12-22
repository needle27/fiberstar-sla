import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

/** @type {import('next').NextConfig} */
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

function commitShort() {
  const fromVercel = process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromVercel) return fromVercel.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

const buildDate = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" });

const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_APP_VERSION: `v${pkg.version}`,
    NEXT_PUBLIC_APP_COMMIT: commitShort(),
    NEXT_PUBLIC_APP_BUILD_DATE: buildDate,
  },
};
export default nextConfig;
