// validate-json.cjs — validate a JSON document against a JSON Schema 2020-12 file.
//
// Used by .github/workflows/release.yml to hold release.json to schemas/release/v1.json (EQ.1,
// #1610) before it is attached to a GitHub release. It needs `ajv` (8) and `ajv-formats` (3)
// on NODE_PATH — the workflow installs both into a scratch directory; a checkout with the root
// workspace installed already has them under node_modules/.
//
// Usage:
//   node scripts/lib/validate-json.cjs SCHEMA DOCUMENT
//
// Exit status:
//   0  the document is valid
//   1  it is not; every violation is printed to stderr as `<path> <message>`
//   2  a usage error, or a file that cannot be read or parsed

"use strict";

const { readFileSync } = require("node:fs");

/**
 * Read and parse a JSON file, exiting 2 with the reason when it cannot be.
 *
 * @param {string} path The file to read.
 * @returns {unknown} The parsed document.
 */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    process.stderr.write(`validate-json: cannot read ${path}: ${error.message}\n`);
    process.exit(2);
  }
}

const [schemaPath, documentPath] = process.argv.slice(2);
if (!schemaPath || !documentPath) {
  process.stderr.write("usage: node scripts/lib/validate-json.cjs SCHEMA DOCUMENT\n");
  process.exit(2);
}

const Ajv2020 = require("ajv/dist/2020").default;
const addFormats = require("ajv-formats").default;

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validate = ajv.compile(readJson(schemaPath));

if (validate(readJson(documentPath))) process.exit(0);
for (const error of validate.errors ?? []) {
  process.stderr.write(`${error.instancePath || "/"} ${error.message}\n`);
}
process.exit(1);
