import { access, copyFile, mkdir } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ["demo/cards.json", "public/data/cards.json"],
  ["demo/summary.json", "public/data/summary.json"],
  ["demo/special-origins.json", "config/special-origins.json"],
];

for (const [, target] of files) {
  try {
    await access(resolve(root, target));
    console.error(`Cannot set up demo: ${target} already exists. Use a fresh checkout.`);
    process.exit(1);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

for (const [source, target] of files) {
  const destination = resolve(root, target);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(resolve(root, source), destination, constants.COPYFILE_EXCL);
  console.log(`Created ${target}`);
}
