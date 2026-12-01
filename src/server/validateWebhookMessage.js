const MAX_EMBEDS = 10;
const MAX_FIELDS = 25;
const LINK_DELIMITERS = /[\s<>()[\]]+/;
const SCHEME_CHARACTER = /[a-z0-9+.-]/i;

const ONLY_TEXT_ALLOWED = "Only text, embeds and links to GitHub can be sent.";

class InvalidMessage extends Error {}

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const isGithubLink = (link) => {
  try {
    const { protocol, hostname } = new URL(link);
    return ["https:", "http:"].includes(protocol) && (hostname === "github.com" || hostname.endsWith(".github.com"));
  } catch {
    return false;
  }
};

const findLinks = (text) =>
  text.split(LINK_DELIMITERS).flatMap((token) => {
    const separatorIndex = token.indexOf("://");
    if (separatorIndex === -1) return [];
    let schemeStart = separatorIndex;
    while (schemeStart > 0 && SCHEME_CHARACTER.test(token[schemeStart - 1])) schemeStart--;
    return [token.slice(schemeStart)];
  });

const checkObject = (value, path, allowedKeys) => {
  if (!isPlainObject(value)) {
    throw new InvalidMessage(`${path} must be an object.`);
  }
  const unknownKey = Object.keys(value).find((key) => !allowedKeys.includes(key));
  if (unknownKey) {
    throw new InvalidMessage(`${path}.${unknownKey} is not allowed. ${ONLY_TEXT_ALLOWED}`);
  }
};

const checkArray = (value, path, maxLength) => {
  if (!Array.isArray(value)) {
    throw new InvalidMessage(`${path} must be an array.`);
  }
  if (value.length > maxLength) {
    throw new InvalidMessage(`${path} can have at most ${maxLength} items.`);
  }
};

const collectText = (texts, value, path) => {
  if (value === undefined) return;
  if (typeof value !== "string") {
    throw new InvalidMessage(`${path} must be text.`);
  }
  const outsideLink = findLinks(value).find((link) => !isGithubLink(link));
  if (outsideLink) {
    throw new InvalidMessage(`${path} links to ${outsideLink}. Only links to GitHub are allowed.`);
  }
  texts.push(value);
};

const checkGithubUrl = (value, path) => {
  if (value === undefined) return;
  if (typeof value !== "string" || !isGithubLink(value)) {
    throw new InvalidMessage(`${path} must be a link to GitHub.`);
  }
};

const checkField = (texts, field, path) => {
  checkObject(field, path, ["name", "value", "inline"]);
  collectText(texts, field.name, `${path}.name`);
  collectText(texts, field.value, `${path}.value`);
  if (field.inline !== undefined && typeof field.inline !== "boolean") {
    throw new InvalidMessage(`${path}.inline must be true or false.`);
  }
};

const checkEmbed = (texts, embed, path) => {
  checkObject(embed, path, ["title", "description", "url", "color", "timestamp", "fields", "footer", "author"]);
  collectText(texts, embed.title, `${path}.title`);
  collectText(texts, embed.description, `${path}.description`);
  checkGithubUrl(embed.url, `${path}.url`);
  if (embed.color !== undefined && !Number.isInteger(embed.color)) {
    throw new InvalidMessage(`${path}.color must be a whole number.`);
  }
  if (embed.timestamp !== undefined && Number.isNaN(Date.parse(embed.timestamp))) {
    throw new InvalidMessage(`${path}.timestamp must be an ISO 8601 date.`);
  }
  if (embed.fields !== undefined) {
    checkArray(embed.fields, `${path}.fields`, MAX_FIELDS);
    embed.fields.forEach((field, index) => checkField(texts, field, `${path}.fields[${index}]`));
  }
  if (embed.footer !== undefined) {
    checkObject(embed.footer, `${path}.footer`, ["text"]);
    collectText(texts, embed.footer.text, `${path}.footer.text`);
  }
  if (embed.author !== undefined) {
    checkObject(embed.author, `${path}.author`, ["name", "url"]);
    collectText(texts, embed.author.name, `${path}.author.name`);
    checkGithubUrl(embed.author.url, `${path}.author.url`);
  }
};

const validateWebhookMessage = (message) => {
  const texts = [];
  checkObject(message, "message", ["content", "username", "embeds"]);
  collectText(texts, message.content, "content");
  collectText(texts, message.username, "username");
  if (message.embeds !== undefined) {
    checkArray(message.embeds, "embeds", MAX_EMBEDS);
    message.embeds.forEach((embed, index) => checkEmbed(texts, embed, `embeds[${index}]`));
  }
  if (texts.every((text) => text.trim() === "")) {
    throw new InvalidMessage("The message is empty.");
  }
};

module.exports = { validateWebhookMessage, InvalidMessage };
