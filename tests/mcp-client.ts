import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { expect, onTestFinished } from "vitest";
import { main } from "./cli.js";

type Answer = { text: string; isError: boolean };

/** A real client, over the command that an author registers. */
export async function connect(folder: string) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [main, "mcp"],
    cwd: folder,
    env: { ...(process.env as Record<string, string>), BROWSER: "none", BOXSPEC_HOME: join(folder, ".home") },
    stderr: "pipe",
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  const problems: Error[] = [];
  client.onerror = (error) => problems.push(error); // Such as something in stdout that is not a message.
  let toAuthor = "";
  transport.stderr!.on("data", (text) => (toAuthor += text));
  await client.connect(transport);
  onTestFinished(() => client.close());
  const call = async (name: string, args: object = {}): Promise<Answer> => {
    const { content, isError } = await client.callTool({ name, arguments: args as Record<string, unknown> });
    const text = (content as { type: string; text: string }[]).map((part) => part.text).join("\n");
    return { text, isError: isError === true };
  };
  /** What a tool that must work says, and the revision in it. */
  const ok = async (name: string, args: object = {}) => {
    const { text, isError } = await call(name, args);
    expect(isError, text).toBe(false);
    return { text, revision: /[0-9a-f]{64}/.exec(text)?.[0] };
  };
  return { client, call, ok, problems, toAuthor: () => toAuthor };
}
