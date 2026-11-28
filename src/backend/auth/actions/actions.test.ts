import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  signIn: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/backend/infrastructure/env/server/server", () => ({
  getServerEnv: () => ({ SITE_URL: "https://gavel.example" }),
}));
vi.mock("@/backend/infrastructure/supabase/server/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { signInWithOAuth: m.signIn },
  }),
}));
import { signInWithGoogle } from "./actions";

beforeEach(() => vi.clearAllMocks());

it("starts Google sign-in restricted to bc.edu with the site callback", async () => {
  m.signIn.mockResolvedValue({
    data: { url: "https://accounts.example/auth" },
    error: null,
  });
  await expect(signInWithGoogle()).rejects.toThrow(
    "redirect:https://accounts.example/auth",
  );
  expect(m.signIn).toHaveBeenCalledExactlyOnceWith({
    provider: "google",
    options: {
      redirectTo: "https://gavel.example/auth/callback",
      queryParams: { hd: "bc.edu", prompt: "select_account" },
    },
  });
});

it.each([
  { data: { url: null }, error: new Error("private") },
  { data: { url: null }, error: null },
])(
  "sends the reader to a safe error when sign-in is unavailable",
  async (r) => {
    m.signIn.mockResolvedValue(r);
    await expect(signInWithGoogle()).rejects.toThrow(
      "redirect:/sign-in?error=unavailable",
    );
  },
);
