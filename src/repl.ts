import * as readline from "readline";
import { Database } from "./database";
import { Executor } from "./execution/executor";
import { QueryResult } from "./execution/executor";

export function startRepl(dbPath: string = ":memory:"): void {
  const db = new Database(dbPath);
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "sql> ",
  });

  console.log("SQL Database Engine - Interactive REPL");
  console.log("Type SQL statements or 'exit' to quit\n");
  rl.prompt();

  rl.on("line", (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) {
      rl.prompt();
      return;
    }
    if (trimmed.toLowerCase() === "exit" || trimmed.toLowerCase() === "quit") {
      db.close();
      rl.close();
      return;
    }
    try {
      const result = db.execute(trimmed);
      if (typeof result === "string") {
        console.log(result);
      } else {
        const executor = new Executor((db as any)["catalog"], (db as any)["bufferPool"]);
        console.log(executor.formatResult(result as QueryResult));
      }
    } catch (e: any) {
      console.error("Error:", e.message);
    }
    rl.prompt();
  });

  rl.on("close", () => {
    db.close();
    process.exit(0);
  });
}

const args = process.argv.slice(2);
const dbPath = args[0] || "test.db";
startRepl(dbPath);
