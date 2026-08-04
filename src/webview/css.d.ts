// esbuild's webview build config (see esbuild.mjs) loads ".css" imports as
// raw text (`loader: { ".css": "text" }`) so their contents can be injected
// into a single nonce'd <style> tag at runtime (see main.tsx) instead of a
// separate <link>-relative CSP directive. This ambient module declaration is
// what makes `import css from "./foo.css"` typecheck under tsc.
declare module "*.css" {
  const content: string;
  export default content;
}
