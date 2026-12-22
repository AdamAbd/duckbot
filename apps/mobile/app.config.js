const { existsSync } = require("node:fs");
const { join } = require("node:path");

module.exports = ({ config }) => {
  if (!existsSync(join(__dirname, "google-services.json"))) return config;
  return { ...config, android: { ...config.android, googleServicesFile: "./google-services.json" } };
};
