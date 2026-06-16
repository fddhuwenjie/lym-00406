export type DataType = "INT" | "FLOAT" | "DOUBLE" | "VARCHAR" | "TEXT" | "BOOLEAN";
export interface ColumnDef {
    name: string;
    dataType: DataType;
    primaryKey?: boolean;
    notNull?: boolean;
    unique?: boolean;
    varcharLen?: number;
}
export interface TableSchema {
    name: string;
    columns: ColumnDef[];
}
export interface Expression {
    type: string;
    [key: string]: any;
}
export interface ColumnRef extends Expression {
    type: "column_ref";
    table?: string;
    column: string;
}
export interface LiteralValue extends Expression {
    type: "literal";
    value: any;
}
export interface BinaryExpr extends Expression {
    type: "binary";
    op: string;
    left: Expression;
    right: Expression;
}
export interface UnaryExpr extends Expression {
    type: "unary";
    op: string;
    operand: Expression;
}
export interface FunctionCall extends Expression {
    type: "function";
    name: string;
    args: Expression[];
    distinct?: boolean;
}
export interface BetweenExpr extends Expression {
    type: "between";
    expr: Expression;
    low: Expression;
    high: Expression;
    not?: boolean;
}
export interface SubqueryExpr extends Expression {
    type: "subquery";
    subquery: SelectStmt;
}
export interface InExpr extends Expression {
    type: "in";
    expr: Expression;
    values?: Expression[];
    subquery?: SelectStmt;
    not?: boolean;
}
export interface LikeExpr extends Expression {
    type: "like";
    expr: Expression;
    pattern: Expression;
    not?: boolean;
}
export interface IsNullExpr extends Expression {
    type: "is_null";
    expr: Expression;
    not?: boolean;
}
export interface StarExpr extends Expression {
    type: "star";
    table?: string;
}
export interface SelectColumn {
    expr: Expression;
    alias?: string;
}
export interface DerivedTable {
    subquery: SelectStmt;
    alias: string;
}
export type TableRef = {
    table: string;
    alias?: string;
} | DerivedTable;
export interface JoinClause {
    type: "INNER" | "LEFT" | "RIGHT" | "CROSS";
    table?: string;
    derivedTable?: SelectStmt;
    alias?: string;
    on?: Expression;
}
export interface OrderByItem {
    expr: Expression;
    direction: "ASC" | "DESC";
}
export interface CreateTableStmt {
    type: "create_table";
    ifNotExists: boolean;
    table: string;
    columns: ColumnDef[];
}
export interface DropTableStmt {
    type: "drop_table";
    ifExists: boolean;
    table: string;
}
export interface CreateIndexStmt {
    type: "create_index";
    indexName: string;
    table: string;
    columns: string[];
    unique: boolean;
}
export interface InsertStmt {
    type: "insert";
    table: string;
    columns?: string[];
    values: any[][];
}
export interface SelectStmt {
    type: "select";
    distinct: boolean;
    columns: SelectColumn[];
    from?: {
        table: string;
        alias?: string;
    } | {
        derivedTable: SelectStmt;
        alias: string;
    };
    joins?: JoinClause[];
    where?: Expression;
    groupBy?: Expression[];
    having?: Expression;
    orderBy?: OrderByItem[];
    limit?: number;
    offset?: number;
}
export interface ExplainStmt {
    type: "explain";
    statement: SQLStatement;
}
export interface UpdateStmt {
    type: "update";
    table: string;
    sets: {
        column: string;
        value: Expression;
    }[];
    where?: Expression;
}
export interface DeleteStmt {
    type: "delete";
    table: string;
    where?: Expression;
}
export interface BeginStmt {
    type: "begin";
}
export interface CommitStmt {
    type: "commit";
}
export interface RollbackStmt {
    type: "rollback";
}
export type SQLStatement = CreateTableStmt | DropTableStmt | CreateIndexStmt | InsertStmt | SelectStmt | UpdateStmt | DeleteStmt | BeginStmt | CommitStmt | RollbackStmt | ExplainStmt;
