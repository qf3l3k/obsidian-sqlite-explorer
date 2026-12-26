// Builds the databases used by the example notes in docs/demo.
import { buildInfrastructure } from "./demo/infrastructure.mjs";
import { buildReadingLog } from "./demo/readingLog.mjs";

buildReadingLog("docs/demo/reading-log/reading.sqlite");
buildInfrastructure("docs/demo/infrastructure/infrastructure.sqlite");
