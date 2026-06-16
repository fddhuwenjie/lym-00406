"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.startRepl = startRepl;
const readline = __importStar(require("readline"));
const database_1 = require("./database");
const executor_1 = require("./execution/executor");
function startRepl(dbPath = ":memory:") {
    const db = new database_1.Database(dbPath);
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: "sql> ",
    });
    console.log("SQL Database Engine - Interactive REPL");
    console.log("Type SQL statements or 'exit' to quit\n");
    rl.prompt();
    rl.on("line", (line) => {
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
            }
            else {
                const executor = new executor_1.Executor(db["catalog"], db["bufferPool"]);
                console.log(executor.formatResult(result));
            }
        }
        catch (e) {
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
//# sourceMappingURL=repl.js.map