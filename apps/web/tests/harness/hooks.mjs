// Loader dos testes (node --test): resolve os aliases do monorepo como o
// Next resolve (`@/`, `@vippin/*`), neutraliza `server-only` e
// `next/headers`, e, com VIPPIN_FAKE_GATEWAY=1, troca a fábrica de
// pagamentos pela AbacatePay falsa de `fake-payment-factory.ts`.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const MAP = {
  "@/": `${ROOT}/apps/web/src/`,
  "@vippin/core/": `${ROOT}/packages/core/src/`,
  "@vippin/supabase/": `${ROOT}/packages/supabase/src/`,
};

function withTs(p) {
  if (existsSync(p) && !p.endsWith("/")) return p;
  if (existsSync(`${p}.ts`)) return `${p}.ts`;
  if (existsSync(`${p}.tsx`)) return `${p}.tsx`;
  if (existsSync(path.join(p, "index.ts"))) return path.join(p, "index.ts");
  return null;
}

export async function resolve(specifier, context, next) {
  if (process.env.VIPPIN_FAKE_GATEWAY === "1" && specifier === "@vippin/supabase/client/server") {
    return { url: new URL("./recording-session.ts", import.meta.url).href, shortCircuit: true };
  }
  if (specifier === "server-only") return { url: "data:text/javascript,export {}", shortCircuit: true };
  if (specifier === "next/headers") {
    return {
      url: "data:text/javascript,export async function cookies(){return {getAll(){return []},set(){}}}; export async function headers(){return new Headers()}",
      shortCircuit: true,
    };
  }
  // O pacote `next` não declara `exports`: no ESM do Node precisa da extensão.
  if (specifier === "next/server") return next("next/server.js", context);
  if (process.env.VIPPIN_FAKE_GATEWAY === "1" && specifier === "@vippin/supabase/factories/payment-factory") {
    return { url: new URL("./fake-payment-factory.ts", import.meta.url).href, shortCircuit: true };
  }
  for (const [prefix, dir] of Object.entries(MAP)) {
    if (specifier.startsWith(prefix)) {
      const file = withTs(dir + specifier.slice(prefix.length));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const file = withTs(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return next(specifier, context);
}
