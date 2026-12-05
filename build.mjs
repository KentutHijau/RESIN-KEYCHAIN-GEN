import {cp, mkdir, readFile, writeFile} from "node:fs/promises";
import {build, context} from "esbuild";

const directory = process.argv.includes("--pages") ? "docs" : "dist";
await mkdir(directory, {recursive: true});
await Promise.all(["index.html", "style.css", "alpine.png"].map((name) => cp("static/" + name, directory + "/" + name)));
await writeFile(directory + "/.nojekyll", "");

const licensedPackages = ["d3-array", "d3-contour", "d3-delaunay", "delaunator", "earcut", "fflate", "internmap", "robust-predicates", "simplify-js"];
const notices = await Promise.all(licensedPackages.map(async (name) => {
  const license = await readFile(`node_modules/${name}/LICENSE`, "utf8");
  return `${name}\n\n${license.trim()}`;
}));
notices.unshift((await readFile("static/clipper-NOTICES.txt", "utf8")).trim());
await writeFile(directory + "/THIRD_PARTY_NOTICES.txt", notices.join("\n\n---\n\n") + "\n");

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
