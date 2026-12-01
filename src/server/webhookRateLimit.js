const { rateLimit, MemoryStore } = require("express-rate-limit");

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 10;

const webhookRateLimitStore = new MemoryStore();

const webhookRateLimit = rateLimit({
  windowMs: WINDOW_MS,
  limit: MAX_REQUESTS_PER_WINDOW,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: webhookRateLimitStore,
  message: `Too many messages. At most ${MAX_REQUESTS_PER_WINDOW} messages per minute can be sent.`
});

module.exports = { webhookRateLimit, webhookRateLimitStore, MAX_REQUESTS_PER_WINDOW };
