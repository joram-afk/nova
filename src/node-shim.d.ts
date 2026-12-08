// The server file api/assist.ts reads process.env. The tests import it, so the type checker needs to know this one thing about Node.
declare const process: { env: Record<string, string | undefined> }
