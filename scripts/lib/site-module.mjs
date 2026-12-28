import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import ts from "typescript";

/** A relative import of another file in src/lib/eporner, e.g. `from "./reel-keywords"`. */
const RELATIVE_IMPORT = /(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.\/[a-z0-9-]+)\2/g;

async function moduleDataUrl(name, loading) {
  if (loading.has(name)) throw new Error(`site-module: circular import through ${name}`);
  loading.add(name);
  const source = await readFile(new URL(`../../src/lib/eporner/${name}.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  // A data: URL module cannot resolve a relative specifier, so each one is replaced
  // by the data URL of the file it names. Type-only imports are already gone.
  let code = outputText;
  for (const [, prefix, quote, spec] of [...outputText.matchAll(RELATIVE_IMPORT)]) {
    const url = await moduleDataUrl(spec.slice(2), loading);
    code = code.replaceAll(`${prefix}${quote}${spec}${quote}`, `${prefix}${quote}${url}${quote}`);
  }
  loading.delete(name);
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
}

/**
 * Load a TypeScript file from src/lib/eporner, so that a script uses the same rules as the
 * site. The Pages runner has Node 20, which cannot read TypeScript by itself. It may import
 * types and other files in the same folder.
 */
export async function loadSiteModule(name) {
  return import(await moduleDataUrl(name, new Set()));
}

const syncModules = new Map();

/**
 * The same rules, for a script whose cleaning function is synchronous. The file is
 * compiled to CommonJS and evaluated in-process; its relative imports are resolved here.
 */
export function loadSiteModuleSync(name) {
  if (syncModules.has(name)) return syncModules.get(name);
  const source = readFileSync(new URL(`../../src/lib/eporner/${name}.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const loaded = { exports: {} };
  const requireLocal = (spec) => {
    if (!/^\.\/[a-z0-9-]+$/.test(spec)) throw new Error(`site-module: unsupported import ${spec}`);
    return loadSiteModuleSync(spec.slice(2));
  };
  new Function("exports", "module", "require", outputText)(loaded.exports, loaded, requireLocal);
  syncModules.set(name, loaded.exports);
  return loaded.exports;
}
