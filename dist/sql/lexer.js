"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Lexer = exports.TokenType = void 0;
var TokenType;
(function (TokenType) {
    TokenType[TokenType["KEYWORD"] = 0] = "KEYWORD";
    TokenType[TokenType["IDENTIFIER"] = 1] = "IDENTIFIER";
    TokenType[TokenType["NUMBER"] = 2] = "NUMBER";
    TokenType[TokenType["STRING"] = 3] = "STRING";
    TokenType[TokenType["OPERATOR"] = 4] = "OPERATOR";
    TokenType[TokenType["LPAREN"] = 5] = "LPAREN";
    TokenType[TokenType["RPAREN"] = 6] = "RPAREN";
    TokenType[TokenType["COMMA"] = 7] = "COMMA";
    TokenType[TokenType["SEMICOLON"] = 8] = "SEMICOLON";
    TokenType[TokenType["STAR"] = 9] = "STAR";
    TokenType[TokenType["DOT"] = 10] = "DOT";
    TokenType[TokenType["EOF"] = 11] = "EOF";
})(TokenType || (exports.TokenType = TokenType = {}));
const KEYWORDS = new Set([
    "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES",
    "UPDATE", "SET", "DELETE", "CREATE", "DROP", "TABLE",
    "INDEX", "ON", "AND", "OR", "NOT", "NULL", "BETWEEN",
    "LIKE", "IN", "AS", "JOIN", "INNER", "LEFT", "RIGHT",
    "CROSS", "GROUP", "BY", "HAVING", "ORDER", "ASC", "DESC",
    "LIMIT", "OFFSET", "BEGIN", "COMMIT", "ROLLBACK",
    "TRANSACTION", "COUNT", "SUM", "AVG", "MIN", "MAX",
    "INT", "INTEGER", "FLOAT", "DOUBLE", "VARCHAR", "TEXT",
    "BOOLEAN", "BOOL", "PRIMARY", "KEY", "UNIQUE", "IF",
    "EXISTS", "IS", "TRUE", "FALSE", "DISTINCT", "EXPLAIN",
]);
class Lexer {
    constructor(input) {
        this.pos = 0;
        this.input = input;
    }
    tokenize() {
        const tokens = [];
        while (this.pos < this.input.length) {
            this.skipWhitespace();
            if (this.pos >= this.input.length)
                break;
            const ch = this.input[this.pos];
            if (this.isAlpha(ch) || ch === "_") {
                tokens.push(this.readIdentifier());
            }
            else if (this.isDigit(ch)) {
                tokens.push(this.readNumber());
            }
            else if (ch === "'") {
                tokens.push(this.readString());
            }
            else if (ch === "(") {
                tokens.push({ type: TokenType.LPAREN, value: "(" });
                this.pos++;
            }
            else if (ch === ")") {
                tokens.push({ type: TokenType.RPAREN, value: ")" });
                this.pos++;
            }
            else if (ch === ",") {
                tokens.push({ type: TokenType.COMMA, value: "," });
                this.pos++;
            }
            else if (ch === ";") {
                tokens.push({ type: TokenType.SEMICOLON, value: ";" });
                this.pos++;
            }
            else if (ch === "*") {
                tokens.push({ type: TokenType.STAR, value: "*" });
                this.pos++;
            }
            else if (ch === ".") {
                tokens.push({ type: TokenType.DOT, value: "." });
                this.pos++;
            }
            else if (ch === "=" || ch === "<" || ch === ">" || ch === "!") {
                tokens.push(this.readOperator());
            }
            else if (ch === "+" || ch === "-" || ch === "/") {
                tokens.push({ type: TokenType.OPERATOR, value: ch });
                this.pos++;
            }
            else {
                this.pos++;
            }
        }
        tokens.push({ type: TokenType.EOF, value: "" });
        return tokens;
    }
    skipWhitespace() {
        while (this.pos < this.input.length && this.isWhitespace(this.input[this.pos])) {
            this.pos++;
        }
    }
    isWhitespace(ch) {
        return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
    }
    isAlpha(ch) {
        return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
    }
    isDigit(ch) {
        return ch >= "0" && ch <= "9";
    }
    isAlphaNumeric(ch) {
        return this.isAlpha(ch) || this.isDigit(ch) || ch === "_";
    }
    readIdentifier() {
        let start = this.pos;
        while (this.pos < this.input.length && this.isAlphaNumeric(this.input[this.pos])) {
            this.pos++;
        }
        const value = this.input.substring(start, this.pos);
        const upper = value.toUpperCase();
        if (KEYWORDS.has(upper)) {
            return { type: TokenType.KEYWORD, value: upper };
        }
        return { type: TokenType.IDENTIFIER, value };
    }
    readNumber() {
        let start = this.pos;
        while (this.pos < this.input.length && this.isDigit(this.input[this.pos])) {
            this.pos++;
        }
        if (this.pos < this.input.length && this.input[this.pos] === ".") {
            this.pos++;
            while (this.pos < this.input.length && this.isDigit(this.input[this.pos])) {
                this.pos++;
            }
        }
        return { type: TokenType.NUMBER, value: this.input.substring(start, this.pos) };
    }
    readString() {
        this.pos++;
        let start = this.pos;
        let value = "";
        while (this.pos < this.input.length && this.input[this.pos] !== "'") {
            if (this.input[this.pos] === "\\" && this.pos + 1 < this.input.length) {
                this.pos++;
                value += this.input[this.pos];
            }
            else {
                value += this.input[this.pos];
            }
            this.pos++;
        }
        if (this.pos < this.input.length)
            this.pos++;
        return { type: TokenType.STRING, value };
    }
    readOperator() {
        const ch = this.input[this.pos];
        if (ch === "=") {
            this.pos++;
            return { type: TokenType.OPERATOR, value: "=" };
        }
        if (ch === "<") {
            this.pos++;
            if (this.pos < this.input.length && this.input[this.pos] === "=") {
                this.pos++;
                return { type: TokenType.OPERATOR, value: "<=" };
            }
            if (this.pos < this.input.length && this.input[this.pos] === ">") {
                this.pos++;
                return { type: TokenType.OPERATOR, value: "<>" };
            }
            return { type: TokenType.OPERATOR, value: "<" };
        }
        if (ch === ">") {
            this.pos++;
            if (this.pos < this.input.length && this.input[this.pos] === "=") {
                this.pos++;
                return { type: TokenType.OPERATOR, value: ">=" };
            }
            return { type: TokenType.OPERATOR, value: ">" };
        }
        if (ch === "!") {
            this.pos++;
            if (this.pos < this.input.length && this.input[this.pos] === "=") {
                this.pos++;
                return { type: TokenType.OPERATOR, value: "!=" };
            }
            return { type: TokenType.OPERATOR, value: "!" };
        }
        this.pos++;
        return { type: TokenType.OPERATOR, value: ch };
    }
}
exports.Lexer = Lexer;
//# sourceMappingURL=lexer.js.map