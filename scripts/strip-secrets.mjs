// Keeps server secrets out of the Worker's code. OpenNext copies every .env file into
// .open-next/cloudflare/next-env.mjs (one block per mode), so SUPABASE_SECRET_KEY from .env would ship inside the
// Worker. Only NEXT_PUBLIC_* values may stay (they're public anyway); the live Worker gets its secrets from
// `npx wrangler secret put`, which win over anything in the build. Runs between the build and `wrangler deploy`.
import fs from "node:fs";

const file = ".open-next/cloudflare/next-env.mjs";
const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => {
  const m = line.match(/^export const (\w+) = (\{.*\});$/);
  if (!m) throw new Error(`Unexpected line in ${file}, so the deploy stops here: ${line.slice(0, 60)}`);
  const kept = Object.entries(JSON.parse(m[2])).filter(([key]) => key.startsWith("NEXT_PUBLIC_"));
  return `export const ${m[1]} = ${JSON.stringify(Object.fromEntries(kept))};`;
});
fs.writeFileSync(file, lines.join("\n") + "\n");
fs.rmSync(".open-next/server-functions/default/.env", { force: true }); // a raw copy: not uploaded, but no reason to keep it

const left = fs.readFileSync(file, "utf8").match(/"(?!NEXT_PUBLIC_)[A-Z0-9_]+":/g);
if (left) throw new Error(`Still in ${file}: ${left.join(" ")}`);
console.log(`${file}: only NEXT_PUBLIC_* values kept`);
