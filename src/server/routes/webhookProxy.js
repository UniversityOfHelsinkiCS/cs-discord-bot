require("dotenv").config({ quiet: true });
const axios = require("axios");
const router = require("express").Router();
const { logError } = require("../../discordBot/services/logger");

router.post("/:webhookId", async (req, res) => {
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
  const webhookUrl = `${DISCORD_WEBHOOK_URL}/${DISCORD_WEBHOOK_ID}/${DISCORD_WEBHOOK_TOKEN}`;
  const webhookData = req.body;
  try {
    await axios.post(webhookUrl, webhookData, {
      params: req.query,
      headers: {
        "Content-Type": req.headers["Content-Type"]
      }
    });
    res.status(200).send("Webhook sent successfully");
    return;
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal server error");
    return;
  }
});

module.exports = router;
