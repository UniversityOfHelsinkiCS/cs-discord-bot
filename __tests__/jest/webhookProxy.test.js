const express = require("express");
const supertest = require("supertest");
const axios = require("axios");

jest.mock("axios");

process.env.DISCORD_WEBHOOK_URL = "https://discord.com/api/webhooks";
process.env.DISCORD_WEBHOOK_ID = "1111";
process.env.DISCORD_WEBHOOK_TOKEN = "webhook-token";

const app = express();
app.use(express.json());
app.use("/webhooks", require("../../src/server/routes/webhookProxy"));
const api = supertest(app);

const allowedId = "1111";
const message = { content: "hello" };

beforeEach(() => {
  jest.clearAllMocks();
  axios.post.mockResolvedValue({});
});

test("the allowed webhook is forwarded with its body and query", async () => {
  await api.post(`/webhooks/${allowedId}?wait=true`).send(message).expect(200);
  expect(axios.post).toHaveBeenCalledWith(
    `https://discord.com/api/webhooks/${allowedId}/webhook-token`,
    message,
    expect.objectContaining({ params: { wait: "true" } })
  );
});

test.each(["123", "undefined", `${allowedId}0`, `..%2F..%2F${allowedId}`, `${allowedId}%2Fmessages`])(
  "webhook id %s is rejected without a request to Discord",
  async (id) => {
    await api.post(`/webhooks/${id}`).send(message).expect(404);
    expect(axios.post).not.toHaveBeenCalled();
  }
);

test("a failed forward answers 500", async () => {
  const logError = jest.spyOn(console, "error").mockImplementation(jest.fn());
  axios.post.mockRejectedValue(new Error("Discord down"));
  await api.post(`/webhooks/${allowedId}`).send(message).expect(500);
  expect(logError).toHaveBeenCalled();
});
