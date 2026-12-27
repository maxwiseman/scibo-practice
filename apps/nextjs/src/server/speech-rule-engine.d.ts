// The CommonJS bundle ships its declarations alongside the JS sources.
declare module "speech-rule-engine" {
  import type * as api from "speech-rule-engine/js/index.js";
  export {
    setupEngine,
    engineReady,
    toSpeech,
  } from "speech-rule-engine/js/index.js";
  const engine: typeof api | undefined;
  export default engine;
}
