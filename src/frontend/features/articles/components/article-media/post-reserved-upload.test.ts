import { afterEach, describe, expect, it, vi } from "vitest";
import { postReservedUpload } from "./post-reserved-upload";

const file = new File(["x"], "a.png", { type: "image/png" });

function respond(status: number, body: unknown = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}
async function run(cleanup = vi.fn(async () => true)) {
  const result = await postReservedUpload({
    articleId: "a1",
    assetId: "s1",
    file,
    cleanup,
  });
  return { result, cleanup };
}

afterEach(() => vi.unstubAllGlobals());

describe("postReservedUpload", () => {
  it.each([
    [429, /Too many upload attempts/, false],
    [400, /Choose a valid JPEG, PNG or WebP/, true],
    [413, /Choose a valid JPEG, PNG or WebP/, true],
    [403, /This upload cannot continue/, true],
    [500, /could not be confirmed/, false],
  ])("maps status %i", async (status, message, cleaned) => {
    respond(status);
    const { result, cleanup } = await run();
    expect(result).toEqual({
      uploaded: false,
      message: expect.stringMatching(message),
    });
    expect(cleanup).toHaveBeenCalledTimes(cleaned ? 1 : 0);
    if (cleaned) expect(cleanup).toHaveBeenCalledWith("s1");
  });

  it("reports a failed cleanup after a 4xx", async () => {
    respond(400);
    const { result } = await run(vi.fn(async () => false));
    expect(result).toEqual({
      uploaded: false,
      message: expect.stringMatching(/Cleanup failed/),
    });
  });

  it("treats a network failure as unconfirmed without cleanup", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    const { result, cleanup } = await run();
    expect(result).toEqual({
      uploaded: false,
      message: expect.stringMatching(/could not be confirmed/),
    });
    expect(cleanup).not.toHaveBeenCalled();
  });

  it("requires an ok body on success", async () => {
    respond(200, {});
    expect((await run()).result.uploaded).toBe(false);
    respond(200, { ok: true });
    expect((await run()).result).toEqual({ uploaded: true });
  });
});
