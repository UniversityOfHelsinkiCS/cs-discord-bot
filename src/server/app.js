require("dotenv").config({ quiet: true });
const Sentry = require("@sentry/node");
const express = require("express");
const session = require("express-session");
const passport = require("passport");
const discordAuthRoute = require("./routes/discordAuth");
const discordJoinRoute = require("./routes/join");
const facultyAuthRoute = require("./routes/authenticateFaculty");
const webhookProxyRoute = require("./routes/webhookProxy");
const defaultRouteHandler = require("./routes/defaultRouteHandler");
const defaultRouteErrorHandler = require("./routes/defaultRouteErrorHandler");
const flash = require("connect-flash");
const path = require("path");
require("./strategies/discordstrategy");

const SequelizeStore = require("connect-session-sequelize")(session.Store);

module.exports = (sequelize) => {
  const app = express();
  app.set("trust proxy", 1);
  const store = new SequelizeStore({
    db: sequelize
  });
  require("./encryptSessionStore")(store);

  app.use(
    session({
      secret: process.env.SESSION_SECRET,
      store: store,
      saveUninitialized: false,
      resave: false,
      cookie: { secure: "auto", httpOnly: true, sameSite: "lax" }
    })
  );

  store.sync();

  app.use(passport.initialize());
  app.use(passport.session());

  app.use(express.static(path.join(__dirname, "public")));
  app.use("/", defaultRouteHandler);
  app.use(flash());
  app.use("/discordAuth", discordAuthRoute);
  app.use("/join", discordJoinRoute);
  app.use("/authenticate_faculty", facultyAuthRoute);

  app.use(express.json());
  app.use("/webhooks", webhookProxyRoute);

  app.use(Sentry.expressErrorHandler());

  app.use(defaultRouteErrorHandler);

  return app;
};
