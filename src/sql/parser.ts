import { Lexer, TokenType, Token } from "./lexer";
import {
  SQLStatement, ColumnDef, DataType, Expression, SelectColumn,
  JoinClause, OrderByItem, SelectStmt,
} from "./ast";

export class Parser {
  private tokens: Token[];
  private pos: number = 0;

  constructor(input: string) {
    const lexer = new Lexer(input);
    this.tokens = lexer.tokenize();
  }

  parse(): SQLStatement {
    const stmt = this.parseStatement();
    if (this.current().type === TokenType.SEMICOLON) this.advance();
    return stmt;
  }

  private current(): Token {
    return this.tokens[this.pos];
  }

  private advance(): Token {
    const tok = this.tokens[this.pos];
    this.pos++;
    return tok;
  }

  private expect(type: TokenType, value?: string): Token {
    const tok = this.current();
    if (tok.type !== type || (value !== undefined && tok.value !== value)) {
      throw new Error(`Expected ${type}${value ? ` '${value}'` : ""} but got '${tok.value}' at position ${this.pos}`);
    }
    return this.advance();
  }

  private match(type: TokenType, value?: string): boolean {
    const tok = this.current();
    if (tok.type !== type || (value !== undefined && tok.value !== value)) return false;
    this.advance();
    return true;
  }

  private peek(type: TokenType, value?: string): boolean {
    const tok = this.current();
    return tok.type === type && (value === undefined || tok.value === value);
  }

  private parseStatement(): SQLStatement {
    const tok = this.current();
    if (tok.type === TokenType.KEYWORD) {
      switch (tok.value) {
        case "CREATE": return this.parseCreate();
        case "DROP": return this.parseDrop();
        case "INSERT": return this.parseInsert();
        case "SELECT": return this.parseSelect();
        case "UPDATE": return this.parseUpdate();
        case "DELETE": return this.parseDelete();
        case "BEGIN": this.advance(); return { type: "begin" };
        case "COMMIT": this.advance(); return { type: "commit" };
        case "ROLLBACK": this.advance(); return { type: "rollback" };
        case "EXPLAIN": return this.parseExplain();
      }
    }
    throw new Error(`Unexpected token '${tok.value}'`);
  }

  private parseExplain(): SQLStatement {
    this.expect(TokenType.KEYWORD, "EXPLAIN");
    const statement = this.parseStatement();
    return { type: "explain", statement };
  }

  private parseCreate(): SQLStatement {
    this.expect(TokenType.KEYWORD, "CREATE");
    if (this.peek(TokenType.KEYWORD, "TABLE")) {
      return this.parseCreateTable();
    }
    if (this.peek(TokenType.KEYWORD, "INDEX")) {
      return this.parseCreateIndex();
    }
    if (this.peek(TokenType.KEYWORD, "UNIQUE")) {
      return this.parseCreateIndex();
    }
    throw new Error("Expected TABLE or INDEX after CREATE");
  }

  private parseCreateTable(): SQLStatement {
    this.expect(TokenType.KEYWORD, "TABLE");
    let ifNotExists = false;
    if (this.peek(TokenType.KEYWORD, "IF")) {
      this.advance();
      this.expect(TokenType.KEYWORD, "NOT");
      this.expect(TokenType.KEYWORD, "EXISTS");
      ifNotExists = true;
    }
    const table = this.expect(TokenType.IDENTIFIER).value;
    this.expect(TokenType.LPAREN);
    const columns = this.parseColumnDefs();
    this.expect(TokenType.RPAREN);
    return { type: "create_table", ifNotExists, table, columns };
  }

  private parseColumnDefs(): ColumnDef[] {
    const columns: ColumnDef[] = [];
    columns.push(this.parseColumnDef());
    while (this.match(TokenType.COMMA)) {
      if (this.peek(TokenType.KEYWORD, "PRIMARY") || this.peek(TokenType.KEYWORD, "UNIQUE")) {
        this.parseTableConstraint(columns);
        continue;
      }
      columns.push(this.parseColumnDef());
    }
    return columns;
  }

  private parseColumnDef(): ColumnDef {
    const name = this.expect(TokenType.IDENTIFIER).value;
    const dataType = this.parseDataType();
    const col: ColumnDef = { name, dataType };
    while (true) {
      if (this.peek(TokenType.KEYWORD, "PRIMARY")) {
        this.advance();
        this.expect(TokenType.KEYWORD, "KEY");
        col.primaryKey = true;
        col.notNull = true;
      } else if (this.peek(TokenType.KEYWORD, "NOT")) {
        this.advance();
        this.expect(TokenType.KEYWORD, "NULL");
        col.notNull = true;
      } else if (this.peek(TokenType.KEYWORD, "UNIQUE")) {
        this.advance();
        col.unique = true;
      } else {
        break;
      }
    }
    return col;
  }

  private parseTableConstraint(columns: ColumnDef[]): void {
    if (this.peek(TokenType.KEYWORD, "PRIMARY")) {
      this.advance();
      this.expect(TokenType.KEYWORD, "KEY");
      this.expect(TokenType.LPAREN);
      const pkCols: string[] = [this.expect(TokenType.IDENTIFIER).value];
      while (this.match(TokenType.COMMA)) {
        pkCols.push(this.expect(TokenType.IDENTIFIER).value);
      }
      this.expect(TokenType.RPAREN);
      for (const pkCol of pkCols) {
        const col = columns.find(c => c.name === pkCol);
        if (col) {
          col.primaryKey = true;
          col.notNull = true;
        }
      }
    } else if (this.peek(TokenType.KEYWORD, "UNIQUE")) {
      this.advance();
      this.expect(TokenType.LPAREN);
      const uCols: string[] = [this.expect(TokenType.IDENTIFIER).value];
      while (this.match(TokenType.COMMA)) {
        uCols.push(this.expect(TokenType.IDENTIFIER).value);
      }
      this.expect(TokenType.RPAREN);
      for (const uCol of uCols) {
        const col = columns.find(c => c.name === uCol);
        if (col) col.unique = true;
      }
    }
  }

  private parseDataType(): DataType {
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
        if (this.match(TokenType.LPAREN)) {
          this.advance();
          this.expect(TokenType.RPAREN);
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

  private parseCreateIndex(): SQLStatement {
    let unique = false;
    if (this.peek(TokenType.KEYWORD, "UNIQUE")) {
      this.advance();
      unique = true;
    }
    this.expect(TokenType.KEYWORD, "INDEX");
    const indexName = this.expect(TokenType.IDENTIFIER).value;
    this.expect(TokenType.KEYWORD, "ON");
    const table = this.expect(TokenType.IDENTIFIER).value;
    this.expect(TokenType.LPAREN);
    const columns: string[] = [];
    columns.push(this.expect(TokenType.IDENTIFIER).value);
    while (this.match(TokenType.COMMA)) {
      columns.push(this.expect(TokenType.IDENTIFIER).value);
    }
    this.expect(TokenType.RPAREN);
    return { type: "create_index", indexName, table, columns, unique };
  }

  private parseDrop(): SQLStatement {
    this.expect(TokenType.KEYWORD, "DROP");
    this.expect(TokenType.KEYWORD, "TABLE");
    let ifExists = false;
    if (this.peek(TokenType.KEYWORD, "IF")) {
      this.advance();
      this.expect(TokenType.KEYWORD, "EXISTS");
      ifExists = true;
    }
    const table = this.expect(TokenType.IDENTIFIER).value;
    return { type: "drop_table", ifExists, table };
  }

  private parseInsert(): SQLStatement {
    this.expect(TokenType.KEYWORD, "INSERT");
    this.expect(TokenType.KEYWORD, "INTO");
    const table = this.expect(TokenType.IDENTIFIER).value;
    let columns: string[] | undefined;
    if (this.match(TokenType.LPAREN)) {
      columns = [];
      columns.push(this.expect(TokenType.IDENTIFIER).value);
      while (this.match(TokenType.COMMA)) {
        columns.push(this.expect(TokenType.IDENTIFIER).value);
      }
      this.expect(TokenType.RPAREN);
    }
    this.expect(TokenType.KEYWORD, "VALUES");
    const values: any[][] = [];
    values.push(this.parseValueList());
    while (this.match(TokenType.COMMA)) {
      values.push(this.parseValueList());
    }
    return { type: "insert", table, columns, values };
  }

  private parseValueList(): any[] {
    this.expect(TokenType.LPAREN);
    const vals: any[] = [];
    vals.push(this.parseLiteralValue());
    while (this.match(TokenType.COMMA)) {
      vals.push(this.parseLiteralValue());
    }
    this.expect(TokenType.RPAREN);
    return vals;
  }

  private parseLiteralValue(): any {
    if (this.peek(TokenType.KEYWORD, "NULL")) {
      this.advance();
      return null;
    }
    if (this.peek(TokenType.KEYWORD, "TRUE")) {
      this.advance();
      return true;
    }
    if (this.peek(TokenType.KEYWORD, "FALSE")) {
      this.advance();
      return false;
    }
    if (this.current().type === TokenType.NUMBER) {
      const v = this.advance().value;
      return v.includes(".") ? parseFloat(v) : parseInt(v, 10);
    }
    if (this.current().type === TokenType.STRING) {
      return this.advance().value;
    }
    throw new Error(`Expected literal value but got '${this.current().value}'`);
  }

  private parseSelect(): SQLStatement {
    this.expect(TokenType.KEYWORD, "SELECT");
    let distinct = false;
    if (this.match(TokenType.KEYWORD, "DISTINCT")) {
      distinct = true;
    }
    const columns = this.parseSelectColumns();
    let from: { table: string; alias?: string } | { derivedTable: SelectStmt; alias: string } | undefined;
    let joins: JoinClause[] | undefined;
    if (this.match(TokenType.KEYWORD, "FROM")) {
      if (this.peek(TokenType.LPAREN)) {
        this.advance();
        const subquery = this.parseSelect() as SelectStmt;
        this.expect(TokenType.RPAREN);
        let alias: string;
        if (this.peek(TokenType.KEYWORD, "AS")) {
          this.advance();
          alias = this.expect(TokenType.IDENTIFIER).value;
        } else {
          alias = this.expect(TokenType.IDENTIFIER).value;
        }
        from = { derivedTable: subquery, alias };
      } else {
        from = { table: this.expect(TokenType.IDENTIFIER).value };
        if (this.peek(TokenType.KEYWORD, "AS")) {
          this.advance();
          from.alias = this.expect(TokenType.IDENTIFIER).value;
        } else if (this.current().type === TokenType.IDENTIFIER) {
          from.alias = this.advance().value;
        }
      }
      joins = this.parseJoins();
    }
    let where: Expression | undefined;
    if (this.match(TokenType.KEYWORD, "WHERE")) {
      where = this.parseExpression();
    }
    let groupBy: Expression[] | undefined;
    if (this.match(TokenType.KEYWORD, "GROUP")) {
      this.expect(TokenType.KEYWORD, "BY");
      groupBy = [this.parseExpression()];
      while (this.match(TokenType.COMMA)) {
        groupBy.push(this.parseExpression());
      }
    }
    let having: Expression | undefined;
    if (this.match(TokenType.KEYWORD, "HAVING")) {
      having = this.parseExpression();
    }
    let orderBy: OrderByItem[] | undefined;
    if (this.match(TokenType.KEYWORD, "ORDER")) {
      this.expect(TokenType.KEYWORD, "BY");
      orderBy = [this.parseOrderByItem()];
      while (this.match(TokenType.COMMA)) {
        orderBy.push(this.parseOrderByItem());
      }
    }
    let limit: number | undefined;
    if (this.match(TokenType.KEYWORD, "LIMIT")) {
      limit = parseInt(this.expect(TokenType.NUMBER).value, 10);
    }
    let offset: number | undefined;
    if (this.match(TokenType.KEYWORD, "OFFSET")) {
      offset = parseInt(this.expect(TokenType.NUMBER).value, 10);
    }
    return { type: "select", distinct, columns, from, joins, where, groupBy, having, orderBy, limit, offset };
  }

  private parseSelectColumns(): SelectColumn[] {
    const cols: SelectColumn[] = [];
    cols.push(this.parseSelectColumn());
    while (this.match(TokenType.COMMA)) {
      cols.push(this.parseSelectColumn());
    }
    return cols;
  }

  private parseSelectColumn(): SelectColumn {
    const expr = this.parseExpression();
    let alias: string | undefined;
    if (this.peek(TokenType.KEYWORD, "AS")) {
      this.advance();
      alias = this.expect(TokenType.IDENTIFIER).value;
    } else if (this.current().type === TokenType.IDENTIFIER && !this.isKeyword(this.current().value)) {
      alias = this.advance().value;
    }
    return { expr, alias };
  }

  private isKeyword(value: string): boolean {
    const kw = ["FROM", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "JOIN", "INNER", "LEFT", "RIGHT", "CROSS", "ON", "AND", "OR", "AS"];
    return kw.includes(value.toUpperCase());
  }

  private parseJoins(): JoinClause[] {
    const joins: JoinClause[] = [];
    while (true) {
      let joinType: "INNER" | "LEFT" | "RIGHT" | "CROSS" = "INNER";
      if (this.peek(TokenType.KEYWORD, "INNER")) {
        this.advance();
        this.expect(TokenType.KEYWORD, "JOIN");
      } else if (this.peek(TokenType.KEYWORD, "LEFT")) {
        this.advance();
        this.expect(TokenType.KEYWORD, "JOIN");
        joinType = "LEFT";
      } else if (this.peek(TokenType.KEYWORD, "RIGHT")) {
        this.advance();
        this.expect(TokenType.KEYWORD, "JOIN");
        joinType = "RIGHT";
      } else if (this.peek(TokenType.KEYWORD, "CROSS")) {
        this.advance();
        this.expect(TokenType.KEYWORD, "JOIN");
        joinType = "CROSS";
      } else if (this.peek(TokenType.KEYWORD, "JOIN")) {
        this.advance();
      } else {
        break;
      }
      let table: string | undefined;
      let derivedTable: SelectStmt | undefined;
      if (this.peek(TokenType.LPAREN)) {
        this.advance();
        derivedTable = this.parseSelect() as SelectStmt;
        this.expect(TokenType.RPAREN);
      } else {
        table = this.expect(TokenType.IDENTIFIER).value;
      }
      let alias: string | undefined;
      if (this.peek(TokenType.KEYWORD, "AS")) {
        this.advance();
        alias = this.expect(TokenType.IDENTIFIER).value;
      } else if (this.current().type === TokenType.IDENTIFIER && !this.isKeyword(this.current().value)) {
        alias = this.advance().value;
      }
      let on: Expression | undefined;
      if (this.match(TokenType.KEYWORD, "ON")) {
        on = this.parseExpression();
      }
      joins.push({ type: joinType, table, derivedTable, alias, on });
    }
    return joins.length > 0 ? joins : undefined as any;
  }

  private parseOrderByItem(): OrderByItem {
    const expr = this.parseExpression();
    let direction: "ASC" | "DESC" = "ASC";
    if (this.peek(TokenType.KEYWORD, "ASC")) {
      this.advance();
    } else if (this.peek(TokenType.KEYWORD, "DESC")) {
      this.advance();
      direction = "DESC";
    }
    return { expr, direction };
  }

  private parseUpdate(): SQLStatement {
    this.expect(TokenType.KEYWORD, "UPDATE");
    const table = this.expect(TokenType.IDENTIFIER).value;
    this.expect(TokenType.KEYWORD, "SET");
    const sets: { column: string; value: Expression }[] = [];
    sets.push(this.parseSetClause());
    while (this.match(TokenType.COMMA)) {
      sets.push(this.parseSetClause());
    }
    let where: Expression | undefined;
    if (this.match(TokenType.KEYWORD, "WHERE")) {
      where = this.parseExpression();
    }
    return { type: "update", table, sets, where };
  }

  private parseSetClause(): { column: string; value: Expression } {
    const column = this.expect(TokenType.IDENTIFIER).value;
    this.expect(TokenType.OPERATOR, "=");
    const value = this.parseExpression();
    return { column, value };
  }

  private parseDelete(): SQLStatement {
    this.expect(TokenType.KEYWORD, "DELETE");
    this.expect(TokenType.KEYWORD, "FROM");
    const table = this.expect(TokenType.IDENTIFIER).value;
    let where: Expression | undefined;
    if (this.match(TokenType.KEYWORD, "WHERE")) {
      where = this.parseExpression();
    }
    return { type: "delete", table, where };
  }

  private parseExpression(): Expression {
    return this.parseOr();
  }

  private parseOr(): Expression {
    let left = this.parseAnd();
    while (this.peek(TokenType.KEYWORD, "OR")) {
      this.advance();
      const right = this.parseAnd();
      left = { type: "binary", op: "OR", left, right };
    }
    return left;
  }

  private parseAnd(): Expression {
    let left = this.parseNot();
    while (this.peek(TokenType.KEYWORD, "AND")) {
      this.advance();
      const right = this.parseNot();
      left = { type: "binary", op: "AND", left, right };
    }
    return left;
  }

  private parseNot(): Expression {
    if (this.peek(TokenType.KEYWORD, "NOT")) {
      this.advance();
      const operand = this.parseNot();
      return { type: "unary", op: "NOT", operand };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expression {
    let left = this.parseAddition();
    let notFlag = false;

    if (this.peek(TokenType.KEYWORD, "NOT")) {
      this.advance();
      notFlag = true;
    }

    if (this.peek(TokenType.KEYWORD, "BETWEEN")) {
      this.advance();
      const low = this.parseAddition();
      this.expect(TokenType.KEYWORD, "AND");
      const high = this.parseAddition();
      return { type: "between", expr: left, low, high, not: notFlag };
    }

    if (this.peek(TokenType.KEYWORD, "IN")) {
      this.advance();
      this.expect(TokenType.LPAREN);
      if (this.peek(TokenType.KEYWORD, "SELECT")) {
        const subquery = this.parseSelect() as SelectStmt;
        this.expect(TokenType.RPAREN);
        return { type: "in", expr: left, subquery, not: notFlag };
      } else {
        const values: Expression[] = [this.parseExpression()];
        while (this.match(TokenType.COMMA)) {
          values.push(this.parseExpression());
        }
        this.expect(TokenType.RPAREN);
        return { type: "in", expr: left, values, not: notFlag };
      }
    }

    if (this.peek(TokenType.KEYWORD, "LIKE")) {
      this.advance();
      const pattern = this.parseAddition();
      return { type: "like", expr: left, pattern, not: notFlag };
    }

    if (this.peek(TokenType.KEYWORD, "IS")) {
      this.advance();
      let isNot = false;
      if (this.peek(TokenType.KEYWORD, "NOT")) {
        this.advance();
        isNot = true;
      }
      this.expect(TokenType.KEYWORD, "NULL");
      return { type: "is_null", expr: left, not: isNot || notFlag };
    }

    if (notFlag) {
      this.pos--;
    }

    if (this.current().type === TokenType.OPERATOR) {
      const op = this.advance().value;
      if (op === "=" || op === "<" || op === ">" || op === "<=" || op === ">=" || op === "!=" || op === "<>") {
        const right = this.parseAddition();
        return { type: "binary", op: op === "<>" ? "!=" : op, left, right };
      }
    }
    return left;
  }

  private parseAddition(): Expression {
    let left = this.parseMultiplication();
    while (this.current().type === TokenType.OPERATOR && (this.current().value === "+" || this.current().value === "-")) {
      const op = this.advance().value;
      const right = this.parseMultiplication();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseMultiplication(): Expression {
    let left = this.parseUnary();
    while ((this.current().type === TokenType.OPERATOR && (this.current().value === "*" || this.current().value === "/")) || this.current().type === TokenType.STAR) {
      const op = this.current().type === TokenType.STAR ? "*" : this.advance().value;
      if (this.current().type === TokenType.STAR) this.advance();
      const right = this.parseUnary();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseUnary(): Expression {
    if (this.current().type === TokenType.OPERATOR && this.current().value === "-") {
      this.advance();
      const operand = this.parsePrimary();
      return { type: "unary", op: "-", operand };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Expression {
    if (this.current().type === TokenType.NUMBER) {
      const v = this.advance().value;
      return { type: "literal", value: v.includes(".") ? parseFloat(v) : parseInt(v, 10) };
    }
    if (this.current().type === TokenType.STRING) {
      return { type: "literal", value: this.advance().value };
    }
    if (this.peek(TokenType.KEYWORD, "NULL")) {
      this.advance();
      return { type: "literal", value: null };
    }
    if (this.peek(TokenType.KEYWORD, "TRUE")) {
      this.advance();
      return { type: "literal", value: true };
    }
    if (this.peek(TokenType.KEYWORD, "FALSE")) {
      this.advance();
      return { type: "literal", value: false };
    }
    if (this.current().type === TokenType.STAR) {
      this.advance();
      return { type: "star" };
    }
    if (this.current().type === TokenType.LPAREN) {
      this.advance();
      if (this.peek(TokenType.KEYWORD, "SELECT")) {
        const subquery = this.parseSelect() as SelectStmt;
        this.expect(TokenType.RPAREN);
        return { type: "subquery", subquery };
      }
      const expr = this.parseExpression();
      this.expect(TokenType.RPAREN);
      return expr;
    }
    if (this.current().type === TokenType.IDENTIFIER) {
      const name = this.advance().value;
      if (this.peek(TokenType.KEYWORD, "COUNT") || this.peek(TokenType.KEYWORD, "SUM") || this.peek(TokenType.KEYWORD, "AVG") || this.peek(TokenType.KEYWORD, "MIN") || this.peek(TokenType.KEYWORD, "MAX")) {
        // not a function call, it's a column
        return { type: "column_ref", column: name };
      }
      if (this.current().type === TokenType.LPAREN) {
        const upper = name.toUpperCase();
        if (["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(upper)) {
          this.advance();
          let distinct = false;
          if (this.match(TokenType.KEYWORD, "DISTINCT")) distinct = true;
          const args: Expression[] = [];
          if (!this.peek(TokenType.RPAREN)) {
            args.push(this.parseExpression());
            while (this.match(TokenType.COMMA)) {
              args.push(this.parseExpression());
            }
          }
          this.expect(TokenType.RPAREN);
          return { type: "function", name: upper, args, distinct };
        }
        // unknown function, treat as column
        return { type: "column_ref", column: name };
      }
      if (this.current().type === TokenType.DOT) {
        this.advance();
        const column = this.expect(TokenType.IDENTIFIER).value;
        return { type: "column_ref", table: name, column };
      }
      return { type: "column_ref", column: name };
    }
    if (this.current().type === TokenType.KEYWORD) {
      const upper = this.current().value.toUpperCase();
      if (["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(upper)) {
        this.advance();
        this.expect(TokenType.LPAREN);
        let distinct = false;
        if (this.match(TokenType.KEYWORD, "DISTINCT")) distinct = true;
        const args: Expression[] = [];
        if (!this.peek(TokenType.RPAREN)) {
          args.push(this.parseExpression());
          while (this.match(TokenType.COMMA)) {
            args.push(this.parseExpression());
          }
        }
        this.expect(TokenType.RPAREN);
        return { type: "function", name: upper, args, distinct };
      }
    }
    throw new Error(`Unexpected token '${this.current().value}' in expression`);
  }
}
