// Vitest runs outside Next's bundler, which is the only thing that knows how
// to treat the real `server-only` package as a no-op in a server context.
// This shim stands in for it in tests only -- see vitest.config.ts.
export {};
