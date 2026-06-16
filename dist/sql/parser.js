"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Parser = void 0;
const lexer_1 = require("./lexer");
class Parser {
    constructor(input) {
        this.pos = 0;
        const lexer = new lexer_1.Lexer(input);
        this.tokens = lexer.tokenize();
    }
    parse() {
        const stmt = this.parseStatement();
        if (this.current().type === lexer_1.TokenType.SEMICOLON)
            this.advance();
        return stmt;
    }
    current() {
        return this.tokens[this.pos];
    }
    advance() {
        const tok = this.tokens[this.pos];
        this.pos++;
        return tok;
    }
    expect(type, value) {
        const tok = this.current();
        if (tok.type !== type || (value !== undefined && tok.value !== value)) {
            throw new Error(`Expected ${type}${value ? ` '${value}'` : ""} but got '${tok.value}' at position ${this.pos}`);
        }
        return this.advance();
    }
    match(type, value) {
        const tok = this.current();
        if (tok.type !== type || (value !== undefined && tok.value !== value))
            return false;
        this.advance();
        return true;
    }
    peek(type, value) {
        const tok = this.current();
        return tok.type === type && (value === undefined || tok.value === value);
    }
    parseStatement() {
        const tok = this.current();
        if (tok.type === lexer_1.TokenType.KEYWORD) {
            switch (tok.value) {
                case "CREATE": return this.parseCreate();
                case "DROP": return this.parseDrop();
                case "INSERT": return this.parseInsert();
                case "SELECT": return this.parseSelect();
                case "UPDATE": return this.parseUpdate();
                case "DELETE": return this.parseDelete();
                case "BEGIN":
                    this.advance();
                    return { type: "begin" };
                case "COMMIT":
                    this.advance();
                    return { type: "commit" };
                case "ROLLBACK":
                    this.advance();
                    return { type: "rollback" };
                case "EXPLAIN": return this.parseExplain();
            }
        }
        throw new Error(`Unexpected token '${tok.value}'`);
    }
    parseExplain() {
        this.expect(lexer_1.TokenType.KEYWORD, "EXPLAIN");
        const statement = this.parseStatement();
        return { type: "explain", statement };
    }
    parseCreate() {
        this.expect(lexer_1.TokenType.KEYWORD, "CREATE");
        if (this.peek(lexer_1.TokenType.KEYWORD, "TABLE")) {
            return this.parseCreateTable();
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "INDEX")) {
            return this.parseCreateIndex();
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "UNIQUE")) {
            return this.parseCreateIndex();
        }
        throw new Error("Expected TABLE or INDEX after CREATE");
    }
    parseCreateTable() {
        this.expect(lexer_1.TokenType.KEYWORD, "TABLE");
        let ifNotExists = false;
        if (this.peek(lexer_1.TokenType.KEYWORD, "IF")) {
            this.advance();
            this.expect(lexer_1.TokenType.KEYWORD, "NOT");
            this.expect(lexer_1.TokenType.KEYWORD, "EXISTS");
            ifNotExists = true;
        }
        const table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        this.expect(lexer_1.TokenType.LPAREN);
        const columns = this.parseColumnDefs();
        this.expect(lexer_1.TokenType.RPAREN);
        return { type: "create_table", ifNotExists, table, columns };
    }
    parseColumnDefs() {
        const columns = [];
        columns.push(this.parseColumnDef());
        while (this.match(lexer_1.TokenType.COMMA)) {
            if (this.peek(lexer_1.TokenType.KEYWORD, "PRIMARY") || this.peek(lexer_1.TokenType.KEYWORD, "UNIQUE")) {
                this.parseTableConstraint(columns);
                continue;
            }
            columns.push(this.parseColumnDef());
        }
        return columns;
    }
    parseColumnDef() {
        const name = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        const dataType = this.parseDataType();
        const col = { name, dataType };
        while (true) {
            if (this.peek(lexer_1.TokenType.KEYWORD, "PRIMARY")) {
                this.advance();
                this.expect(lexer_1.TokenType.KEYWORD, "KEY");
                col.primaryKey = true;
                col.notNull = true;
            }
            else if (this.peek(lexer_1.TokenType.KEYWORD, "NOT")) {
                this.advance();
                this.expect(lexer_1.TokenType.KEYWORD, "NULL");
                col.notNull = true;
            }
            else if (this.peek(lexer_1.TokenType.KEYWORD, "UNIQUE")) {
                this.advance();
                col.unique = true;
            }
            else {
                break;
            }
        }
        return col;
    }
    parseTableConstraint(columns) {
        if (this.peek(lexer_1.TokenType.KEYWORD, "PRIMARY")) {
            this.advance();
            this.expect(lexer_1.TokenType.KEYWORD, "KEY");
            this.expect(lexer_1.TokenType.LPAREN);
            const pkCols = [this.expect(lexer_1.TokenType.IDENTIFIER).value];
            while (this.match(lexer_1.TokenType.COMMA)) {
                pkCols.push(this.expect(lexer_1.TokenType.IDENTIFIER).value);
            }
            this.expect(lexer_1.TokenType.RPAREN);
            for (const pkCol of pkCols) {
                const col = columns.find(c => c.name === pkCol);
                if (col) {
                    col.primaryKey = true;
                    col.notNull = true;
                }
            }
        }
        else if (this.peek(lexer_1.TokenType.KEYWORD, "UNIQUE")) {
            this.advance();
            this.expect(lexer_1.TokenType.LPAREN);
            const uCols = [this.expect(lexer_1.TokenType.IDENTIFIER).value];
            while (this.match(lexer_1.TokenType.COMMA)) {
                uCols.push(this.expect(lexer_1.TokenType.IDENTIFIER).value);
            }
            this.expect(lexer_1.TokenType.RPAREN);
            for (const uCol of uCols) {
                const col = columns.find(c => c.name === uCol);
                if (col)
                    col.unique = true;
            }
        }
    }
    parseDataType() {
        const tok = this.advance();
        const v = tok.value.toUpperCase();
        switch (v) {
            case "INT":
            case "INTEGER":
                return "INT";
            case "FLOAT":
                return "FLOAT";
            case "DOUBLE":
                return "DOUBLE";
            case "VARCHAR":
                if (this.match(lexer_1.TokenType.LPAREN)) {
                    this.advance();
                    this.expect(lexer_1.TokenType.RPAREN);
                }
                return "VARCHAR";
            case "TEXT":
                return "TEXT";
            case "BOOLEAN":
            case "BOOL":
                return "BOOLEAN";
            default:
                return "TEXT";
        }
    }
    parseCreateIndex() {
        let unique = false;
        if (this.peek(lexer_1.TokenType.KEYWORD, "UNIQUE")) {
            this.advance();
            unique = true;
        }
        this.expect(lexer_1.TokenType.KEYWORD, "INDEX");
        const indexName = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        this.expect(lexer_1.TokenType.KEYWORD, "ON");
        const table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        this.expect(lexer_1.TokenType.LPAREN);
        const columns = [];
        columns.push(this.expect(lexer_1.TokenType.IDENTIFIER).value);
        while (this.match(lexer_1.TokenType.COMMA)) {
            columns.push(this.expect(lexer_1.TokenType.IDENTIFIER).value);
        }
        this.expect(lexer_1.TokenType.RPAREN);
        return { type: "create_index", indexName, table, columns, unique };
    }
    parseDrop() {
        this.expect(lexer_1.TokenType.KEYWORD, "DROP");
        this.expect(lexer_1.TokenType.KEYWORD, "TABLE");
        let ifExists = false;
        if (this.peek(lexer_1.TokenType.KEYWORD, "IF")) {
            this.advance();
            this.expect(lexer_1.TokenType.KEYWORD, "EXISTS");
            ifExists = true;
        }
        const table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        return { type: "drop_table", ifExists, table };
    }
    parseInsert() {
        this.expect(lexer_1.TokenType.KEYWORD, "INSERT");
        this.expect(lexer_1.TokenType.KEYWORD, "INTO");
        const table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        let columns;
        if (this.match(lexer_1.TokenType.LPAREN)) {
            columns = [];
            columns.push(this.expect(lexer_1.TokenType.IDENTIFIER).value);
            while (this.match(lexer_1.TokenType.COMMA)) {
                columns.push(this.expect(lexer_1.TokenType.IDENTIFIER).value);
            }
            this.expect(lexer_1.TokenType.RPAREN);
        }
        this.expect(lexer_1.TokenType.KEYWORD, "VALUES");
        const values = [];
        values.push(this.parseValueList());
        while (this.match(lexer_1.TokenType.COMMA)) {
            values.push(this.parseValueList());
        }
        return { type: "insert", table, columns, values };
    }
    parseValueList() {
        this.expect(lexer_1.TokenType.LPAREN);
        const vals = [];
        vals.push(this.parseLiteralValue());
        while (this.match(lexer_1.TokenType.COMMA)) {
            vals.push(this.parseLiteralValue());
        }
        this.expect(lexer_1.TokenType.RPAREN);
        return vals;
    }
    parseLiteralValue() {
        if (this.peek(lexer_1.TokenType.KEYWORD, "NULL")) {
            this.advance();
            return null;
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "TRUE")) {
            this.advance();
            return true;
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "FALSE")) {
            this.advance();
            return false;
        }
        if (this.current().type === lexer_1.TokenType.NUMBER) {
            const v = this.advance().value;
            return v.includes(".") ? parseFloat(v) : parseInt(v, 10);
        }
        if (this.current().type === lexer_1.TokenType.STRING) {
            return this.advance().value;
        }
        throw new Error(`Expected literal value but got '${this.current().value}'`);
    }
    parseSelect() {
        this.expect(lexer_1.TokenType.KEYWORD, "SELECT");
        let distinct = false;
        if (this.match(lexer_1.TokenType.KEYWORD, "DISTINCT")) {
            distinct = true;
        }
        const columns = this.parseSelectColumns();
        let from;
        let joins;
        if (this.match(lexer_1.TokenType.KEYWORD, "FROM")) {
            if (this.peek(lexer_1.TokenType.LPAREN)) {
                this.advance();
                const subquery = this.parseSelect();
                this.expect(lexer_1.TokenType.RPAREN);
                let alias;
                if (this.peek(lexer_1.TokenType.KEYWORD, "AS")) {
                    this.advance();
                    alias = this.expect(lexer_1.TokenType.IDENTIFIER).value;
                }
                else {
                    alias = this.expect(lexer_1.TokenType.IDENTIFIER).value;
                }
                from = { derivedTable: subquery, alias };
            }
            else {
                from = { table: this.expect(lexer_1.TokenType.IDENTIFIER).value };
                if (this.peek(lexer_1.TokenType.KEYWORD, "AS")) {
                    this.advance();
                    from.alias = this.expect(lexer_1.TokenType.IDENTIFIER).value;
                }
                else if (this.current().type === lexer_1.TokenType.IDENTIFIER) {
                    from.alias = this.advance().value;
                }
            }
            joins = this.parseJoins();
        }
        let where;
        if (this.match(lexer_1.TokenType.KEYWORD, "WHERE")) {
            where = this.parseExpression();
        }
        let groupBy;
        if (this.match(lexer_1.TokenType.KEYWORD, "GROUP")) {
            this.expect(lexer_1.TokenType.KEYWORD, "BY");
            groupBy = [this.parseExpression()];
            while (this.match(lexer_1.TokenType.COMMA)) {
                groupBy.push(this.parseExpression());
            }
        }
        let having;
        if (this.match(lexer_1.TokenType.KEYWORD, "HAVING")) {
            having = this.parseExpression();
        }
        let orderBy;
        if (this.match(lexer_1.TokenType.KEYWORD, "ORDER")) {
            this.expect(lexer_1.TokenType.KEYWORD, "BY");
            orderBy = [this.parseOrderByItem()];
            while (this.match(lexer_1.TokenType.COMMA)) {
                orderBy.push(this.parseOrderByItem());
            }
        }
        let limit;
        if (this.match(lexer_1.TokenType.KEYWORD, "LIMIT")) {
            limit = parseInt(this.expect(lexer_1.TokenType.NUMBER).value, 10);
        }
        let offset;
        if (this.match(lexer_1.TokenType.KEYWORD, "OFFSET")) {
            offset = parseInt(this.expect(lexer_1.TokenType.NUMBER).value, 10);
        }
        return { type: "select", distinct, columns, from, joins, where, groupBy, having, orderBy, limit, offset };
    }
    parseSelectColumns() {
        const cols = [];
        cols.push(this.parseSelectColumn());
        while (this.match(lexer_1.TokenType.COMMA)) {
            cols.push(this.parseSelectColumn());
        }
        return cols;
    }
    parseSelectColumn() {
        const expr = this.parseExpression();
        let alias;
        if (this.peek(lexer_1.TokenType.KEYWORD, "AS")) {
            this.advance();
            alias = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        }
        else if (this.current().type === lexer_1.TokenType.IDENTIFIER && !this.isKeyword(this.current().value)) {
            alias = this.advance().value;
        }
        return { expr, alias };
    }
    isKeyword(value) {
        const kw = ["FROM", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "JOIN", "INNER", "LEFT", "RIGHT", "CROSS", "ON", "AND", "OR", "AS"];
        return kw.includes(value.toUpperCase());
    }
    parseJoins() {
        const joins = [];
        while (true) {
            let joinType = "INNER";
            if (this.peek(lexer_1.TokenType.KEYWORD, "INNER")) {
                this.advance();
                this.expect(lexer_1.TokenType.KEYWORD, "JOIN");
            }
            else if (this.peek(lexer_1.TokenType.KEYWORD, "LEFT")) {
                this.advance();
                this.expect(lexer_1.TokenType.KEYWORD, "JOIN");
                joinType = "LEFT";
            }
            else if (this.peek(lexer_1.TokenType.KEYWORD, "RIGHT")) {
                this.advance();
                this.expect(lexer_1.TokenType.KEYWORD, "JOIN");
                joinType = "RIGHT";
            }
            else if (this.peek(lexer_1.TokenType.KEYWORD, "CROSS")) {
                this.advance();
                this.expect(lexer_1.TokenType.KEYWORD, "JOIN");
                joinType = "CROSS";
            }
            else if (this.peek(lexer_1.TokenType.KEYWORD, "JOIN")) {
                this.advance();
            }
            else {
                break;
            }
            let table;
            let derivedTable;
            if (this.peek(lexer_1.TokenType.LPAREN)) {
                this.advance();
                derivedTable = this.parseSelect();
                this.expect(lexer_1.TokenType.RPAREN);
            }
            else {
                table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
            }
            let alias;
            if (this.peek(lexer_1.TokenType.KEYWORD, "AS")) {
                this.advance();
                alias = this.expect(lexer_1.TokenType.IDENTIFIER).value;
            }
            else if (this.current().type === lexer_1.TokenType.IDENTIFIER && !this.isKeyword(this.current().value)) {
                alias = this.advance().value;
            }
            let on;
            if (this.match(lexer_1.TokenType.KEYWORD, "ON")) {
                on = this.parseExpression();
            }
            joins.push({ type: joinType, table, derivedTable, alias, on });
        }
        return joins.length > 0 ? joins : undefined;
    }
    parseOrderByItem() {
        const expr = this.parseExpression();
        let direction = "ASC";
        if (this.peek(lexer_1.TokenType.KEYWORD, "ASC")) {
            this.advance();
        }
        else if (this.peek(lexer_1.TokenType.KEYWORD, "DESC")) {
            this.advance();
            direction = "DESC";
        }
        return { expr, direction };
    }
    parseUpdate() {
        this.expect(lexer_1.TokenType.KEYWORD, "UPDATE");
        const table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        this.expect(lexer_1.TokenType.KEYWORD, "SET");
        const sets = [];
        sets.push(this.parseSetClause());
        while (this.match(lexer_1.TokenType.COMMA)) {
            sets.push(this.parseSetClause());
        }
        let where;
        if (this.match(lexer_1.TokenType.KEYWORD, "WHERE")) {
            where = this.parseExpression();
        }
        return { type: "update", table, sets, where };
    }
    parseSetClause() {
        const column = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        this.expect(lexer_1.TokenType.OPERATOR, "=");
        const value = this.parseExpression();
        return { column, value };
    }
    parseDelete() {
        this.expect(lexer_1.TokenType.KEYWORD, "DELETE");
        this.expect(lexer_1.TokenType.KEYWORD, "FROM");
        const table = this.expect(lexer_1.TokenType.IDENTIFIER).value;
        let where;
        if (this.match(lexer_1.TokenType.KEYWORD, "WHERE")) {
            where = this.parseExpression();
        }
        return { type: "delete", table, where };
    }
    parseExpression() {
        return this.parseOr();
    }
    parseOr() {
        let left = this.parseAnd();
        while (this.peek(lexer_1.TokenType.KEYWORD, "OR")) {
            this.advance();
            const right = this.parseAnd();
            left = { type: "binary", op: "OR", left, right };
        }
        return left;
    }
    parseAnd() {
        let left = this.parseNot();
        while (this.peek(lexer_1.TokenType.KEYWORD, "AND")) {
            this.advance();
            const right = this.parseNot();
            left = { type: "binary", op: "AND", left, right };
        }
        return left;
    }
    parseNot() {
        if (this.peek(lexer_1.TokenType.KEYWORD, "NOT")) {
            this.advance();
            const operand = this.parseNot();
            return { type: "unary", op: "NOT", operand };
        }
        return this.parseComparison();
    }
    parseComparison() {
        let left = this.parseAddition();
        let notFlag = false;
        if (this.peek(lexer_1.TokenType.KEYWORD, "NOT")) {
            this.advance();
            notFlag = true;
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "BETWEEN")) {
            this.advance();
            const low = this.parseAddition();
            this.expect(lexer_1.TokenType.KEYWORD, "AND");
            const high = this.parseAddition();
            return { type: "between", expr: left, low, high, not: notFlag };
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "IN")) {
            this.advance();
            this.expect(lexer_1.TokenType.LPAREN);
            if (this.peek(lexer_1.TokenType.KEYWORD, "SELECT")) {
                const subquery = this.parseSelect();
                this.expect(lexer_1.TokenType.RPAREN);
                return { type: "in", expr: left, subquery, not: notFlag };
            }
            else {
                const values = [this.parseExpression()];
                while (this.match(lexer_1.TokenType.COMMA)) {
                    values.push(this.parseExpression());
                }
                this.expect(lexer_1.TokenType.RPAREN);
                return { type: "in", expr: left, values, not: notFlag };
            }
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "LIKE")) {
            this.advance();
            const pattern = this.parseAddition();
            return { type: "like", expr: left, pattern, not: notFlag };
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "IS")) {
            this.advance();
            let isNot = false;
            if (this.peek(lexer_1.TokenType.KEYWORD, "NOT")) {
                this.advance();
                isNot = true;
            }
            this.expect(lexer_1.TokenType.KEYWORD, "NULL");
            return { type: "is_null", expr: left, not: isNot || notFlag };
        }
        if (notFlag) {
            this.pos--;
        }
        if (this.current().type === lexer_1.TokenType.OPERATOR) {
            const op = this.advance().value;
            if (op === "=" || op === "<" || op === ">" || op === "<=" || op === ">=" || op === "!=" || op === "<>") {
                const right = this.parseAddition();
                return { type: "binary", op: op === "<>" ? "!=" : op, left, right };
            }
        }
        return left;
    }
    parseAddition() {
        let left = this.parseMultiplication();
        while (this.current().type === lexer_1.TokenType.OPERATOR && (this.current().value === "+" || this.current().value === "-")) {
            const op = this.advance().value;
            const right = this.parseMultiplication();
            left = { type: "binary", op, left, right };
        }
        return left;
    }
    parseMultiplication() {
        let left = this.parseUnary();
        while ((this.current().type === lexer_1.TokenType.OPERATOR && (this.current().value === "*" || this.current().value === "/")) || this.current().type === lexer_1.TokenType.STAR) {
            const op = this.current().type === lexer_1.TokenType.STAR ? "*" : this.advance().value;
            if (this.current().type === lexer_1.TokenType.STAR)
                this.advance();
            const right = this.parseUnary();
            left = { type: "binary", op, left, right };
        }
        return left;
    }
    parseUnary() {
        if (this.current().type === lexer_1.TokenType.OPERATOR && this.current().value === "-") {
            this.advance();
            const operand = this.parsePrimary();
            return { type: "unary", op: "-", operand };
        }
        return this.parsePrimary();
    }
    parsePrimary() {
        if (this.current().type === lexer_1.TokenType.NUMBER) {
            const v = this.advance().value;
            return { type: "literal", value: v.includes(".") ? parseFloat(v) : parseInt(v, 10) };
        }
        if (this.current().type === lexer_1.TokenType.STRING) {
            return { type: "literal", value: this.advance().value };
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "NULL")) {
            this.advance();
            return { type: "literal", value: null };
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "TRUE")) {
            this.advance();
            return { type: "literal", value: true };
        }
        if (this.peek(lexer_1.TokenType.KEYWORD, "FALSE")) {
            this.advance();
            return { type: "literal", value: false };
        }
        if (this.current().type === lexer_1.TokenType.STAR) {
            this.advance();
            return { type: "star" };
        }
        if (this.current().type === lexer_1.TokenType.LPAREN) {
            this.advance();
            if (this.peek(lexer_1.TokenType.KEYWORD, "SELECT")) {
                const subquery = this.parseSelect();
                this.expect(lexer_1.TokenType.RPAREN);
                return { type: "subquery", subquery };
            }
            const expr = this.parseExpression();
            this.expect(lexer_1.TokenType.RPAREN);
            return expr;
        }
        if (this.current().type === lexer_1.TokenType.IDENTIFIER) {
            const name = this.advance().value;
            if (this.peek(lexer_1.TokenType.KEYWORD, "COUNT") || this.peek(lexer_1.TokenType.KEYWORD, "SUM") || this.peek(lexer_1.TokenType.KEYWORD, "AVG") || this.peek(lexer_1.TokenType.KEYWORD, "MIN") || this.peek(lexer_1.TokenType.KEYWORD, "MAX")) {
                // not a function call, it's a column
                return { type: "column_ref", column: name };
            }
            if (this.current().type === lexer_1.TokenType.LPAREN) {
                const upper = name.toUpperCase();
                if (["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(upper)) {
                    this.advance();
                    let distinct = false;
                    if (this.match(lexer_1.TokenType.KEYWORD, "DISTINCT"))
                        distinct = true;
                    const args = [];
                    if (!this.peek(lexer_1.TokenType.RPAREN)) {
                        args.push(this.parseExpression());
                        while (this.match(lexer_1.TokenType.COMMA)) {
                            args.push(this.parseExpression());
                        }
                    }
                    this.expect(lexer_1.TokenType.RPAREN);
                    return { type: "function", name: upper, args, distinct };
                }
                // unknown function, treat as column
                return { type: "column_ref", column: name };
            }
            if (this.current().type === lexer_1.TokenType.DOT) {
                this.advance();
                const column = this.expect(lexer_1.TokenType.IDENTIFIER).value;
                return { type: "column_ref", table: name, column };
            }
            return { type: "column_ref", column: name };
        }
        if (this.current().type === lexer_1.TokenType.KEYWORD) {
            const upper = this.current().value.toUpperCase();
            if (["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(upper)) {
                this.advance();
                this.expect(lexer_1.TokenType.LPAREN);
                let distinct = false;
                if (this.match(lexer_1.TokenType.KEYWORD, "DISTINCT"))
                    distinct = true;
                const args = [];
                if (!this.peek(lexer_1.TokenType.RPAREN)) {
                    args.push(this.parseExpression());
                    while (this.match(lexer_1.TokenType.COMMA)) {
                        args.push(this.parseExpression());
                    }
                }
                this.expect(lexer_1.TokenType.RPAREN);
                return { type: "function", name: upper, args, distinct };
            }
        }
        throw new Error(`Unexpected token '${this.current().value}' in expression`);
    }
}
exports.Parser = Parser;
//# sourceMappingURL=parser.js.map