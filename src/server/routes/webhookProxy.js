require("dotenv").config({ quiet: true });
const axios = require("axios");
const express = require("express");
const { logError } = require("../../discordBot/services/logger");
const { validateWebhookMessage, InvalidMessage } = require("../validateWebhookMessage");
const { webhookRateLimit } = require("../webhookRateLimit");

const MAX_BODY_BYTES = 3000;

const router = express.Router();

const requireWebhookConfig = (req, res, next) => {
  const { DISCORD_WEBHOOK_URL, DISCORD_WEBHOOK_ID, DISCORD_WEBHOOK_TOKEN } = process.env;
  if (!DISCORD_WEBHOOK_URL || !DISCORD_WEBHOOK_ID || !DISCORD_WEBHOOK_TOKEN) {
    logError(
      new Error(
        "Webhook proxy is disabled: DISCORD_WEBHOOK_URL, DISCORD_WEBHOOK_ID and DISCORD_WEBHOOK_TOKEN must all be set"
      )
    );
    res.status(503).send("The Discord webhook is currently not working.");
    return;
  }
  if (req.params.webhookId !== DISCORD_WEBHOOK_ID) {
    res.sendStatus(404);
    return;
  }
  next();
};

const requireJson = (req, res, next) => {
  const hasBody = Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"] !== undefined;
  if (!hasBody) {
    res.status(400).send("The message is empty.");
    return;
  }
  if (!req.is("application/json")) {
    res.status(415).send("The message must be sent as JSON with Content-Type: application/json.");
    return;
  }
  next();
};

const requireValidMessage = (req, res, next) => {
  try {
    validateWebhookMessage(req.body);
    next();
  } catch (error) {
    if (!(error instanceof InvalidMessage)) throw error;
    res.status(400).type("text/plain").send(error.message);
  }
};

const forwardToDiscord = async (req, res) => {
  const { DISCORD_WEBHOOK_URL, DISCORD_WEBHOOK_ID, DISCORD_WEBHOOK_TOKEN } = process.env;
  const webhookUrl = `${DISCORD_WEBHOOK_URL}/${DISCORD_WEBHOOK_ID}/${DISCORD_WEBHOOK_TOKEN}`;
  try {
    await axios.post(
      webhookUrl,
      { ...req.body, allowed_mentions: { parse: [] } },
      { params: req.query, headers: { "Content-Type": "application/json" } }
    );
    res.status(200).send("Webhook sent successfully");
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal server error");
  }
};

const answerBodyErrors = (error, req, res, next) => {
  if (error.type === "entity.too.large") {
    res.status(413).send(`The message is too large. The maximum size is ${MAX_BODY_BYTES} bytes.`);
    return;
  }
  if (error.type === "entity.parse.failed") {
    res.status(400).send("The message is not valid JSON.");
    return;
  }
  if (error.type === "encoding.unsupported") {
    res.status(415).send("Compressed messages are not supported. Send plain JSON.");
    return;
  }
  next(error);
};

router.post(
  "/:webhookId",
  webhookRateLimit,
  requireWebhookConfig,
  requireJson,
  express.json({ limit: MAX_BODY_BYTES, strict: false, inflate: false }),
  requireValidMessage,
  forwardToDiscord
);
router.use(answerBodyErrors);

module.exports = router;
