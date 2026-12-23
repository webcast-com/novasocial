import { readFile } from "node:fs/promises";
import ts from "typescript";

/**
 * Load a TypeScript file from src/lib/eporner, so that a script uses the same rules as the
 * site. The Pages runner has Node 20, which cannot read TypeScript by itself. It only works
 * for files that import nothing but types.
 */
export async function loadSiteModule(name) {
  const source = await readFile(new URL(`../../src/lib/eporner/${name}.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
