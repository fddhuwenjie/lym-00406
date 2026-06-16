import { Catalog } from "../catalog/catalog";
import { SelectStmt, JoinClause } from "../sql/ast";
import { QueryPlanNode } from "../catalog/types";
export declare class QueryOptimizer {
    private catalog;
    constructor(catalog: Catalog);
    optimize(stmt: SelectStmt): {
        plan: QueryPlanNode;
        optimizedJoins?: JoinClause[];
    };
    private buildPlanTree;
    private findIndexForWhere;
    private extractColumnName;
    private estimateFilteredRows;
    private estimateSelectivity;
    private optimizeJoinOrder;
    private hasAggregates;
    private exprHasAggregate;
    private exprToString;
    formatPlan(plan: QueryPlanNode, indent?: number): string;
    private getNodeDescription;
}
