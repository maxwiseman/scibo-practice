import type { NextConfig } from "next";

import "./src/env";

const config: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: [
    "@scibo/api",
    "@scibo/auth",
    "@scibo/db",
    "@scibo/ui",
    "@scibo/validators",
  ],
  serverExternalPackages: ["@libsql/client", "libsql", "speech-rule-engine"],
  outputFileTracingIncludes: {
    "/api/*/audio": [
      "./voice/**/*",
      // The speech engine resolves these packages dynamically. A standalone
      // deployment also needs the local English and base rule sets.
      "../../node_modules/speech-rule-engine/lib/mathmaps/{base,en}.json",
      "../../node_modules/@xmldom/xmldom/{lib/*.js,package.json}",
      "../../node_modules/wicked-good-xpath/{dist/*.js,package.json}",
      "../../node_modules/{speech-rule-engine/node_modules/,}commander/{lib/*.js,index.js,package.json}",
      "../../node_modules/kokoro-q8-shards/**/*",
      "../../node_modules/phonemizer/{dist/phonemizer.js,package.json,LICENSE}",
      "../../node_modules/onnxruntime-common/{dist/cjs/**/*.js,dist/cjs/package.json,package.json}",
      "../../node_modules/onnxruntime-node/{dist/*.js,package.json}",
      `../../node_modules/onnxruntime-node/bin/napi-v6/${process.platform}/${process.arch}/*`,
    ],
  },
  eslint: { ignoreDuringBuilds: true },
};

export default config;
