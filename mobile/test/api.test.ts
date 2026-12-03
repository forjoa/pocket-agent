import { describeHttpError, streamChat } from "../src/api";

jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
const { fetch } = jest.requireMock("expo/fetch") as { fetch: jest.Mock };

const res = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
  status,
  ok: status < 400,
  body: null,
  headers: { get: (k: string) => headers[k] ?? null },
  json: async () => body,
});

describe("describeHttpError", () => {
  it("tells the user to add a key when the server needs one", async () => {
    expect(await describeHttpError(res(401, { code: "needs_key" }))).toMatch(/OpenRouter key/);
    expect(await describeHttpError(res(401, {}))).toMatch(/access token/);
  });

  it("shows the server's rate-limit message with the retry time", async () => {
    expect(await describeHttpError(res(429, { error: "Daily demo limit reached" }, { "retry-after": "30" }))).toBe(
      "Daily demo limit reached (retry in 30 s)",
    );
  });
});

describe("streamChat", () => {
  it("sends the visitor's key and the access token as headers", async () => {
    fetch.mockResolvedValueOnce(res(401, { code: "needs_key" }));
    await expect(
      streamChat({ url: "https://api.example/", token: "t", modelKey: "sk-or-v1-x" }, [{ role: "user", content: "hi" }], [], () => {}),
    ).rejects.toThrow(/OpenRouter key/);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.example/chat");
    expect(init.headers).toMatchObject({ authorization: "Bearer t", "x-openrouter-key": "sk-or-v1-x" });
  });
});
