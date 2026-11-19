// Summarize the Pro test sheet: `tsx src/interest-cli.ts <INTEREST_PATH>`.
import { readFile } from "node:fs/promises";
import { summarize } from "./interest";

const path = process.argv[2];
if (!path) {
  console.error("usage: tsx src/interest-cli.ts <interest.jsonl>");
  process.exit(1);
}
const text = await readFile(path, "utf8");
console.log(JSON.stringify(summarize(text.split("\n").filter(Boolean)), null, 2));
