// Prints which model each task would use. Makes no API calls and needs no key.
// Run: npm run llm:routing
import { describeRouting } from "../src/lib/llm/config";

import { speechModel } from "../src/lib/llm/speech";

console.table({ ...describeRouting(), stt: speechModel("stt"), tts: speechModel("tts") });
