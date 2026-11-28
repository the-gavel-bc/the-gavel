import "server-only";

import { getServerEnv } from "@/backend/infrastructure/env/server/server";
export function register() {
  getServerEnv();
  // Scheduled cleanup silently does nothing without this secret. Warn rather
  // than fail startup: the public site must stay up while it is fixed.
  const secret = process.env.CRON_SECRET;
  if (
    process.env.VERCEL_ENV === "production" &&
    (!secret || secret.length < 32)
  )
    console.error(
      "CRON_SECRET is missing or shorter than 32 characters; scheduled jobs will be refused.",
    );
}
