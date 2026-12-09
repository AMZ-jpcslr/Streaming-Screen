"use strict";
const { createApp } = require("./app");

process.on("unhandledRejection", (err) => console.error("[fatal] unhandledRejection", err));

const { app, config, close } = createApp();
const port = Number(process.env.PORT || 3000);
// Railway needs 0.0.0.0; locally stay on loopback unless HOST is set.
const host = process.env.HOST || (config.production ? "0.0.0.0" : "127.0.0.1");
const server = app.listen(port, host, () => {
  console.log(`Streaming-Screen listening on http://${host}:${port}`);
});
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close();
    close();
    process.exit(0);
  });
}
