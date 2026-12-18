import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcWeb = join(root, "src", "web");
const distWeb = join(root, "dist", "src", "web");

mkdirSync(distWeb, { recursive: true });
for (const file of ["index.html", "styles.css"]) {
  copyFileSync(join(srcWeb, file), join(distWeb, file));
}
console.log("Copied web studio assets to dist/src/web/");
