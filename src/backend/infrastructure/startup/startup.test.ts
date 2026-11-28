import { afterEach, expect, it, vi } from "vitest";
import { register } from "./startup";
afterEach(() => vi.unstubAllEnvs());
it("rejects missing startup configuration without echoing secrets", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "private-test-marker");
  vi.stubEnv("SITE_URL", undefined);
  expect(() => register()).toThrow(/SITE_URL/);
  expect(() => register()).not.toThrow(/private-test-marker/);
});
it("allows a configured server to start", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-test-key");
  vi.stubEnv("SITE_URL", "http://localhost:3000");
  expect(() => register()).not.toThrow();
});

it.each([
  ["NEXT_PUBLIC_SUPABASE_URL", "ftp://service.example.test"],
  ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "   "],
  ["SITE_URL", "mailto:editor@example.test"],
  ["SITE_URL", "https://user:password@example.test"],
  ["SITE_URL", "https://example.test/unintended-path"],
])("rejects unusable startup %s safely", (name, value) => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "synthetic-key");
  vi.stubEnv("SITE_URL", "http://localhost:3000");
  vi.stubEnv(name, value);
  expect(() => register()).toThrow(new RegExp(name));
  expect(() => register()).not.toThrow(value);
});

it("warns, but still starts, when production has no usable CRON_SECRET", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-test-key");
    vi.stubEnv("SITE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CRON_SECRET", "too-short");
    expect(() => register()).not.toThrow();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "CRON_SECRET is missing or shorter than 32 characters; scheduled jobs will be refused.",
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("too-short");
    log.mockClear();
    vi.stubEnv("CRON_SECRET", "s".repeat(32));
    register();
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
