// Config plugin: keeps Gradle inside an 8 GB machine and builds only arm64 for local debug APKs.
// Continuous Native Generation: `expo prebuild` re-applies this; never edit android/ by hand.
const { withGradleProperties } = require("expo/config-plugins");

const PROPS = {
  "org.gradle.jvmargs": "-Xmx2g -XX:MaxMetaspaceSize=512m -XX:+HeapDumpOnOutOfMemoryError",
  "org.gradle.workers.max": "2",
  "org.gradle.parallel": "false",
  "org.gradle.daemon": "false",
  "kotlin.daemon.jvmargs": "-Xmx1g",
  reactNativeArchitectures: process.env.DUCKBOT_ABIS ?? "arm64-v8a",
};

module.exports = function withGradleLimits(config) {
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(PROPS)) {
      const existing = cfg.modResults.find((item) => item.type === "property" && item.key === key);
      if (existing) existing.value = value;
      else cfg.modResults.push({ type: "property", key, value });
    }
    return cfg;
  });
};
