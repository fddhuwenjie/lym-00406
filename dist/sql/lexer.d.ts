export declare enum TokenType {
    KEYWORD = 0,
    IDENTIFIER = 1,
    NUMBER = 2,
    STRING = 3,
    OPERATOR = 4,
    LPAREN = 5,
    RPAREN = 6,
    COMMA = 7,
    SEMICOLON = 8,
    STAR = 9,
    DOT = 10,
    EOF = 11
}
export interface Token {
    type: TokenType;
    value: string;
}
export declare class Lexer {
    private pos;
    private input;
    constructor(input: string);
    tokenize(): Token[];
    private skipWhitespace;
    private isWhitespace;
    private isAlpha;
    private isDigit;
    private isAlphaNumeric;
    private readIdentifier;
    private readNumber;
    private readString;
    private readOperator;
}
