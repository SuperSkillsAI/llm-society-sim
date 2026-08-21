// prismarine-viewer's own webpack build swaps `./utils` for the browser-safe
// `./utils.web` (its Node variant touches `fs`/`path`, which don't exist in a
// browser bundle). Their webpack config does this with
// NormalModuleReplacementPlugin; this is the esbuild equivalent, scoped to
// the exact bare specifier so it can't also catch `./utils.web` itself.
import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["frontend/main.js"],
  bundle: true,
  platform: "browser",
  define: { global: "globalThis", __dirname: '""', __filename: '""' },
  outfile: "frontend/dist/bubbles.js",
  plugins: [
    {
      name: "prismarine-utils-web",
      setup(build) {
        build.onResolve({ filter: /^\.\.?\/utils(\.electron\.js)?$/ }, (args) => {
          if (!args.importer.includes("prismarine-viewer")) return;
          // Keep the same relative depth (./ vs ../) as the original specifier,
          // just swap the target filename to the browser-safe variant.
          const replaced = args.path.replace(/utils(\.electron\.js)?$/, "utils.web.js");
          return { path: new URL(replaced, `file://${args.importer}`).pathname };
        });
      },
    },
  ],
});
console.log("frontend built -> frontend/dist/bubbles.js");
