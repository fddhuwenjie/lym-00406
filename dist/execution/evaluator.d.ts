import { Expression, ColumnDef } from "../sql/ast";
export type RowContext = Map<string, any>;
export declare function createRowContext(columns: ColumnDef[], values: any[], tableAlias?: string): RowContext;
export declare function evaluate(expr: Expression, ctx: RowContext): any;
export declare function evaluateAggregate(name: string, values: any[]): any;
