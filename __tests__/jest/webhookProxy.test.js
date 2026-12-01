const express = require("express");
const supertest = require("supertest");
const axios = require("axios");
const zlib = require("zlib");
const { logError } = require("../../src/discordBot/services/logger");
const { webhookRateLimitStore, MAX_REQUESTS_PER_WINDOW } = require("../../src/server/webhookRateLimit");

jest.mock("axios");
jest.mock("../../src/discordBot/services/logger");

const webhookEnv = {
  DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks",
  DISCORD_WEBHOOK_ID: "1111",
  DISCORD_WEBHOOK_TOKEN: "webhook-token"
};

const app = express();
app.use("/webhooks", require("../../src/server/routes/webhookProxy"));
const api = supertest(app);

const allowedId = webhookEnv.DISCORD_WEBHOOK_ID;
const message = { content: "hello" };

beforeEach(() => {
  jest.clearAllMocks();
  webhookRateLimitStore.resetAll();
  Object.assign(process.env, webhookEnv);
  axios.post.mockResolvedValue({});
});

test("the allowed webhook is forwarded with its body and query", async () => {
  await api.post(`/webhooks/${allowedId}?wait=true`).send(message).expect(200);
  expect(axios.post).toHaveBeenCalledWith(
    `https://discord.com/api/webhooks/${allowedId}/webhook-token`,
    { ...message, allowed_mentions: { parse: [] } },
    expect.objectContaining({ params: { wait: "true" } })
  );
  expect(logError).not.toHaveBeenCalled();
});

test.each(["123", "undefined", `${allowedId}0`, `..%2F..%2F${allowedId}`, `${allowedId}%2Fmessages`])(
  "webhook id %s is rejected without a request to Discord",
  async (id) => {
    await api.post(`/webhooks/${id}`).send(message).expect(404);
    expect(axios.post).not.toHaveBeenCalled();
  }
);

test.each(Object.keys(webhookEnv))("a missing %s answers 503 and reports the missing env var", async (name) => {
  delete process.env[name];
  const response = await api.post(`/webhooks/${allowedId}`).send(message).expect(503);
  expect(response.text).toBe("The Discord webhook is currently not working.");
  expect(axios.post).not.toHaveBeenCalled();
  expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(name) }));
});

test("a failed forward answers 500", async () => {
  const logConsoleError = jest.spyOn(console, "error").mockImplementation(jest.fn());
  axios.post.mockRejectedValue(new Error("Discord down"));
  await api.post(`/webhooks/${allowedId}`).send(message).expect(500);
  expect(logConsoleError).toHaveBeenCalled();
});

const failureEmbed = {
  embeds: [
    {
      title: "Failure Details",
      color: 15158332,
      description: [
        "**Repository:** example-org/example-app",
        "**Branch:** main",
        "**Commit:** 0123456789abcdef0123456789abcdef01234567",
        "**Message:** Fix the failing test",
        "**Author:** Example Author",
        "**Workflow:** Build and deploy",
        "**Job:** deployment_pipeline",
        "",
        "[View Commit](https://github.com/example-org/example-app/commit/0123456789abcdef0123456789abcdef01234567)",
        "[View Workflow Run](https://github.com/example-org/example-app/actions/runs/1000000001)"
      ].join("\n")
    }
  ]
};

test("a GitHub Actions failure embed is forwarded", async () => {
  await api.post(`/webhooks/${allowedId}`).send(failureEmbed).expect(200);
  expect(axios.post).toHaveBeenCalledWith(
    expect.any(String),
    { ...failureEmbed, allowed_mentions: { parse: [] } },
    expect.anything()
  );
});

test("an actions-status-discord style embed with a long commit message is forwarded", async () => {
  const repository = "example-org/example-app";
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const runUrl = `https://github.com/${repository}/actions/runs/1000000002`;
  const commitMessage = "Add the deployment workflow. ".repeat(17);
  const body = {
    embeds: [
      {
        title: "Success: Build failed! Example app pipeline encountered an error",
        color: 5763719,
        url: runUrl,
        description: [
          "**Deployment Details**",
          `**Commit:** ${commit}`,
          `**Message:** ${commitMessage}`,
          "**Author:** Example Author",
          "**Workflow:** Build and deploy",
          "**Job:** notify"
        ].join("\n"),
        timestamp: "2026-01-01T12:00:00.000Z",
        fields: [
          { name: "Repository", value: `[${repository}](https://github.com/${repository})`, inline: true },
          { name: "Ref", value: "refs/heads/main", inline: true },
          {
            name: "Event - push",
            value: `[\`0123456\`](https://github.com/${repository}/commit/${commit}) ${commitMessage}`,
            inline: false
          },
          { name: "Triggered by", value: "Example Author", inline: true },
          { name: "Workflow", value: `[Build and deploy](${runUrl})`, inline: true }
        ]
      }
    ]
  };
  expect(Buffer.byteLength(JSON.stringify(body))).toBeGreaterThan(1900);
  await api.post(`/webhooks/${allowedId}`).send(body).expect(200);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

test("an embed with fields, footer, author and GitHub urls is forwarded", async () => {
  const embed = {
    title: "Build",
    url: "https://github.com/org/repo",
    timestamp: "2026-11-30T12:00:00Z",
    fields: [{ name: "Status", value: "failed", inline: true }],
    footer: { text: "CI" },
    author: { name: "bot", url: "https://github.com/bot" }
  };
  await api
    .post(`/webhooks/${allowedId}`)
    .send({ username: "CI", embeds: [embed] })
    .expect(200);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

test("a body over 3000 bytes answers 413", async () => {
  const response = await api
    .post(`/webhooks/${allowedId}`)
    .send({ content: "a".repeat(3000) })
    .expect(413);
  expect(response.text).toContain("3000");
  expect(axios.post).not.toHaveBeenCalled();
});

test("a request without a body answers 400", async () => {
  const response = await api.post(`/webhooks/${allowedId}`).expect(400);
  expect(response.text).toBe("The message is empty.");
});

test("malformed JSON answers 400", async () => {
  const response = await api
    .post(`/webhooks/${allowedId}`)
    .set("Content-Type", "application/json")
    .send('{"content": ')
    .expect(400);
  expect(response.text).toBe("The message is not valid JSON.");
});

test.each(["gzip", "deflate", "br"])(
  "a %s compressed body answers 415 without a request to Discord",
  async (encoding) => {
    const compress = { gzip: zlib.gzipSync, deflate: zlib.deflateSync, br: zlib.brotliCompressSync }[encoding];
    const response = await api
      .post(`/webhooks/${allowedId}`)
      .set("Content-Type", "application/json")
      .set("Content-Encoding", encoding)
      .send(compress(JSON.stringify(message)))
      .expect(415);
    expect(response.text).toBe("Compressed messages are not supported. Send plain JSON.");
    expect(axios.post).not.toHaveBeenCalled();
  }
);

test("a non-JSON body answers 415", async () => {
  await api.post(`/webhooks/${allowedId}`).set("Content-Type", "text/plain").send("hello").expect(415);
  await api.post(`/webhooks/${allowedId}`).attach("file", Buffer.from("image"), "cat.png").expect(415);
  expect(axios.post).not.toHaveBeenCalled();
});

test.each([
  ["an empty object", {}, "The message is empty."],
  ["blank content", { content: "   " }, "The message is empty."],
  ["an embed without text", { embeds: [{ color: 1 }] }, "The message is empty."],
  ["an array", [message], "message must be an object."],
  ["a string", "hello", "message must be an object."],
  ["non-text content", { content: 5 }, "content must be text."],
  ["an avatar image", { content: "hi", avatar_url: "https://github.com/a.png" }, "message.avatar_url is not allowed"],
  ["attachments", { content: "hi", attachments: [] }, "message.attachments is not allowed"],
  ["components", { content: "hi", components: [] }, "message.components is not allowed"],
  ["an embed image", { embeds: [{ title: "a", image: { url: "https://github.com/a.png" } }] }, "embeds[0].image"],
  ["an embed thumbnail", { embeds: [{ title: "a", thumbnail: { url: "https://github.com/a" } }] }, "thumbnail"],
  ["a footer icon", { embeds: [{ footer: { text: "a", icon_url: "https://github.com/a" } }] }, "icon_url"],
  ["an author icon", { embeds: [{ author: { name: "a", icon_url: "https://github.com/a" } }] }, "icon_url"],
  ["a non-GitHub link", { content: "see https://example.com" }, "https://example.com"],
  ["a masked non-GitHub link", { content: "[GitHub](https://evil.com/github.com)" }, "https://evil.com"],
  ["a GitHub-lookalike host", { content: "https://github.com.evil.com/x" }, "github.com.evil.com"],
  ["userinfo spoofing", { content: "https://github.com@evil.com/x" }, "evil.com"],
  ["a non-http link", { content: "ftp://github.com/x" }, "ftp://github.com/x"],
  ["a link glued to markdown", { content: "**Build:**https://evil.com/x" }, "https://evil.com/x"],
  ["an angle-bracketed link", { content: "<https://evil.com>" }, "https://evil.com"],
  ["a long run of scheme characters", { content: `${"a".repeat(2900)}://evil.com` }, "evil.com"],
  ["a non-GitHub embed url", { embeds: [{ title: "a", url: "https://example.com" }] }, "embeds[0].url"],
  ["a non-GitHub field link", { embeds: [{ fields: [{ name: "a", value: "http://x.io" }] }] }, "fields[0].value"],
  ["too many embeds", { embeds: Array(11).fill({ title: "a" }) }, "at most 10"],
  ["a non-integer color", { embeds: [{ title: "a", color: "red" }] }, "color"],
  ["a bad timestamp", { embeds: [{ title: "a", timestamp: "yesterday" }] }, "timestamp"],
  ["a non-boolean inline", { embeds: [{ fields: [{ name: "a", value: "b", inline: "yes" }] }] }, "inline"]
])("%s answers 400", async (_, body, expectedText) => {
  const response = await api
    .post(`/webhooks/${allowedId}`)
    .set("Content-Type", "application/json")
    .send(JSON.stringify(body))
    .expect(400);
  expect(response.text).toContain(expectedText);
  expect(response.headers["content-type"]).toMatch(/^text\/plain/);
  expect(axios.post).not.toHaveBeenCalled();
});

test("a field name containing HTML is answered as plain text", async () => {
  const response = await api
    .post(`/webhooks/${allowedId}`)
    .send({ content: "hi", "<img src=x onerror=alert(1)>": "x" })
    .expect(400);
  expect(response.headers["content-type"]).toMatch(/^text\/plain/);
  expect(response.text).toContain("<img src=x onerror=alert(1)>");
});

test.each(["**Build:**https://github.com/org/repo", "<https://github.com/org/repo>", "https://gist.github.com/org/1"])(
  "GitHub link %s is accepted",
  async (content) => {
    await api.post(`/webhooks/${allowedId}`).send({ content }).expect(200);
    expect(axios.post).toHaveBeenCalledTimes(1);
  }
);

test("requests over the per-minute limit answer 429 without a request to Discord", async () => {
  for (let i = 0; i < MAX_REQUESTS_PER_WINDOW; i++) {
    await api.post(`/webhooks/${allowedId}`).send(message).expect(200);
  }
  const response = await api.post(`/webhooks/${allowedId}`).send(message).expect(429);
  expect(response.text).toContain(`At most ${MAX_REQUESTS_PER_WINDOW} messages per minute`);
  expect(response.headers).toHaveProperty("retry-after");
  expect(axios.post).toHaveBeenCalledTimes(MAX_REQUESTS_PER_WINDOW);
});

test("requests to a wrong webhook id count towards the limit", async () => {
  for (let i = 0; i < MAX_REQUESTS_PER_WINDOW; i++) {
    await api.post("/webhooks/123").send(message).expect(404);
  }
  await api.post(`/webhooks/${allowedId}`).send(message).expect(429);
  expect(axios.post).not.toHaveBeenCalled();
});
