import {cp, mkdir, writeFile} from "node:fs/promises";
import {build, context} from "esbuild";

const directory = process.argv.includes("--pages") ? "docs" : "dist";
await mkdir(directory, {recursive: true});
await Promise.all(["index.html", "style.css", "alpine.png"].map((name) => cp("static/" + name, directory + "/" + name)));
await writeFile(directory + "/.nojekyll", "");

const options = {
  entryPoints: ["static/studio.js"],
  outfile: directory + "/studio.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "linked",
};

if (process.argv.includes("--serve")) {
  const app = await context(options);
  const {port} = await app.serve({servedir: directory, host: "0.0.0.0", port: 3000});
  console.log(`Keychain Studio available on port ${port}`);
} else {
  await build(options);
}
