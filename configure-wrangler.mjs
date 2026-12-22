import { readFileSync, writeFileSync } from "node:fs";

const path = ".output/server/wrangler.json";
const config = JSON.parse(readFileSync(path, "utf8"));

const utcToday = new Date().toISOString().slice(0, 10);
if (config.compatibility_date && config.compatibility_date > utcToday) {
  config.compatibility_date = utcToday;
}

config.observability = {
  logs: {
    enabled: true,
    invocation_logs: true,
    persist: true,
  },
};

writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
console.log("Cloudflare observability enabled.");
