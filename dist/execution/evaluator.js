"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createRowContext = createRowContext;
exports.evaluate = evaluate;
exports.evaluateAggregate = evaluateAggregate;
function createRowContext(columns, values, tableAlias) {
    const ctx = new Map();
    for (let i = 0; i < columns.length; i++) {
        ctx.set(columns[i].name, values[i]);
        if (tableAlias) {
            ctx.set(`${tableAlias}.${columns[i].name}`, values[i]);
        }
    }
    return ctx;
}
function exprToName(expr) {
    switch (expr.type) {
        case "column_ref": return expr.table ? `${expr.table}.${expr.column}` : expr.column;
        case "literal": return String(expr.value);
        case "function": {
            const fn = expr;
            return `${fn.name}(${fn.args.map(a => exprToName(a)).join(", ")})`;
        }
        case "binary": {
            const bin = expr;
            return `${exprToName(bin.left)} ${bin.op} ${exprToName(bin.right)}`;
        }
        case "star": return "*";
        default: return String(expr.type);
    }
}
function evaluate(expr, ctx) {
    switch (expr.type) {
        case "literal":
            return expr.value;
        case "column_ref": {
            const col = expr;
            if (col.table) {
                const val = ctx.get(`${col.table}.${col.column}`);
                if (val !== undefined)
                    return val;
            }
            const val = ctx.get(col.column);
            return val !== undefined ? val : null;
        }
        case "binary": {
            const bin = expr;
            return evaluateBinary(bin.op, bin.left, bin.right, ctx);
        }
        case "unary": {
            const un = expr;
            const val = evaluate(un.operand, ctx);
            if (un.op === "NOT")
                return !val;
            if (un.op === "-")
                return -val;
            return val;
        }
        case "between": {
            const bt = expr;
            const v = evaluate(bt.expr, ctx);
            const lo = evaluate(bt.low, ctx);
            const hi = evaluate(bt.high, ctx);
            const result = v >= lo && v <= hi;
            return bt.not ? !result : result;
        }
        case "in": {
            const ine = expr;
            const v = evaluate(ine.expr, ctx);
            const vals = ine.values.map(e => evaluate(e, ctx));
            const result = vals.includes(v);
            return ine.not ? !result : result;
        }
        case "like": {
            const lk = expr;
            const v = String(evaluate(lk.expr, ctx));
            const pattern = String(evaluate(lk.pattern, ctx));
            const regex = "^" + pattern.replace(/%/g, ".*").replace(/_/g, ".") + "$";
            const result = new RegExp(regex).test(v);
            return lk.not ? !result : result;
        }
        case "is_null": {
            const isn = expr;
            const v = evaluate(isn.expr, ctx);
            const result = v === null || v === undefined;
            return isn.not ? !result : result;
        }
        case "function": {
            const fn = expr;
            const key = fn.name + "(" + fn.args.map(a => exprToName(a)).join(", ") + ")";
            if (ctx.has(key))
                return ctx.get(key);
            return null;
        }
        case "star":
            return null;
        default:
            return null;
    }
}
function evaluateBinary(op, left, right, ctx) {
    if (op === "AND") {
        const l = evaluate(left, ctx);
        if (!l)
            return false;
        return !!evaluate(right, ctx);
    }
    if (op === "OR") {
        const l = evaluate(left, ctx);
        if (l)
            return true;
        return !!evaluate(right, ctx);
    }
    const l = evaluate(left, ctx);
    const r = evaluate(right, ctx);
    switch (op) {
        case "=": return l === r;
        case "!=": return l !== r;
        case "<": return l < r;
        case ">": return l > r;
        case "<=": return l <= r;
        case ">=": return l >= r;
        case "+": return (l ?? 0) + (r ?? 0);
        case "-": return (l ?? 0) - (r ?? 0);
        case "*": return (l ?? 0) * (r ?? 0);
        case "/": return r !== 0 ? (l ?? 0) / r : null;
        default: return null;
    }
}
function evaluateAggregate(name, values) {
    const nonNull = values.filter(v => v !== null && v !== undefined);
    switch (name) {
        case "COUNT":
            return nonNull.length;
        case "SUM": {
            if (nonNull.length === 0)
                return null;
            return nonNull.reduce((a, b) => a + (typeof b === "number" ? b : 0), 0);
        }
        case "AVG": {
            if (nonNull.length === 0)
                return null;
            const sum = nonNull.reduce((a, b) => a + (typeof b === "number" ? b : 0), 0);
            return sum / nonNull.length;
        }
        case "MAX": {
            if (nonNull.length === 0)
                return null;
            return nonNull.reduce((a, b) => a > b ? a : b);
        }
        case "MIN": {
            if (nonNull.length === 0)
                return null;
            return nonNull.reduce((a, b) => a < b ? a : b);
        }
        default:
            return null;
    }
}
//# sourceMappingURL=evaluator.js.map