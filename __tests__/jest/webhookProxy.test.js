const express = require("express");
const supertest = require("supertest");
const axios = require("axios");
const { logError } = require("../../src/discordBot/services/logger");

jest.mock("axios");
jest.mock("../../src/discordBot/services/logger");

const webhookEnv = {
  DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks",
  DISCORD_WEBHOOK_ID: "1111",
  DISCORD_WEBHOOK_TOKEN: "webhook-token"
};

const app = express();
app.use(express.json());
app.use("/webhooks", require("../../src/server/routes/webhookProxy"));
const api = supertest(app);

const allowedId = webhookEnv.DISCORD_WEBHOOK_ID;
const message = { content: "hello" };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(process.env, webhookEnv);
  axios.post.mockResolvedValue({});
});

test("the allowed webhook is forwarded with its body and query", async () => {
  await api.post(`/webhooks/${allowedId}?wait=true`).send(message).expect(200);
  expect(axios.post).toHaveBeenCalledWith(
    `https://discord.com/api/webhooks/${allowedId}/webhook-token`,
    message,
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
