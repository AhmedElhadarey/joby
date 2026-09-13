import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next generates its own CLAUDE.md on dev start. This project maintains one
  // by hand — it carries the domain vocabulary and the truthfulness rules —
  // so the generator is off.
  agentRules: false,
};

export default nextConfig;
