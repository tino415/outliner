import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

type Env = Record<string, string | undefined>;

export function withConfigFile(env: Env): Env {
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ""));
  return { ...env, ...readConfig(configPath(env)), ...set };
}

export function configPath(env: Env): string {
  const configHome = env.XDG_CONFIG_HOME || join(env.HOME || homedir(), ".config");
  return join(configHome, "outline", "config");
}

function readConfig(path: string): Env {
  try {
    return parseConfig(readFileSync(path, "utf8"));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return {};
    throw new Error(`cannot read ${path}: ${code ?? (error as Error).message}`);
  }
}

export function parseConfig(text: string): Record<string, string> {
  const entries = text.split(/\r?\n/).map(parseLine).filter((entry) => entry !== undefined);
  return Object.fromEntries(entries);
}

const ONLY_THE_OWNER = 0o600;

/** Throws when the file could not be written; one that did not exist is there after this, empty. */
export function writableConfig(path: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    closeSync(openSync(path, "a", ONLY_THE_OWNER));
    chmodSync(path, ONLY_THE_OWNER);
  } catch (error) {
    throw new Error(`cannot write ${path}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
  }
}

/** Puts the server and the token in the file and leaves its other lines. */
export function saveConnection(path: string, { server, token }: { server: string; token: string }): void {
  const others = readFileSync(path, "utf8").split(/\r?\n/).filter((line) => line !== "" && !["OUTLINE_SERVER", "OUTLINE_TOKEN"].includes(parseLine(line)?.[0] ?? ""));
  writeFileSync(path, [...others, `OUTLINE_SERVER=${server}`, `OUTLINE_TOKEN=${token}`, ""].join("\n"), { mode: ONLY_THE_OWNER });
}

function parseLine(line: string): [string, string] | undefined {
  const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
  if (!match) return undefined;
  const [, key, value] = match;
  return [key, unquote(value)];
}

function unquote(value: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return quoted ? quoted[2] : value.replace(/\s+#.*$/, "");
}
