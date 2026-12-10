import { writeFile } from "node:fs/promises";
import openApiDocument from "../src/presentation/openapi.js";

const outputPath = process.argv[2] ?? "openapi.json";
await writeFile(outputPath, `${JSON.stringify(openApiDocument, null, 2)}\n`, "utf8");
console.log(`OpenAPI document written to ${outputPath}`);
