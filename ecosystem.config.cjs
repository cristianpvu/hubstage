// pm2 pe serverul DineDroid. HubStage rulează pe un Node separat (~/.local/node-hubstage, v26), ca să nu atingă
// Node 20 de sistem, pe care rulează aplicațiile DineDroid. Caddy: hubstage.dinedroid.com → localhost:4200.
const path = require("node:path");
const NODE_BIN = path.join(process.env.HOME, ".local/node-hubstage/bin");

module.exports = {
  apps: [
    {
      name: "hubstage",
      cwd: "/var/www/hubstage",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 4200 -H 127.0.0.1",
      interpreter: path.join(NODE_BIN, "node"),
      env: { NODE_ENV: "production", HUBSTAGE_URL: "https://hubstage.dinedroid.com", PATH: `${NODE_BIN}:${process.env.PATH}` },
      max_memory_restart: "800M",
    },
  ],
};
