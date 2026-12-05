import { Parser } from 'acorn';
import type { Expression, Node, PrivateIdentifier, Token } from 'acorn';

// These limits bound optional retrieval analysis, never accepted student code.
// A partial or unsupported parse contributes no structural assertions.
const LIMITS = Object.freeze({
  bytes: 2048,
  tokens: 512,
  depth: 32,
  nodes: 512,
});
export const HELP_SYNTAX_UNAVAILABLE = 'Estructura sintáctica no disponible.';
const unavailable = [HELP_SYNTAX_UNAVAILABLE];
class UnavailableSyntax extends Error {}

class RetrievalParser extends Parser {
  // Acorn normally validates and constructs RegExp literals while parsing.
  // Refuse that path before either operation; student regexes are never run
  // or compiled by this optional representation helper.
  readRegexp(): never {
    throw new UnavailableSyntax();
  }
}

type AstNode = Node & Record<string, unknown>;
interface FunctionFacts {
  expressionBody: boolean;
  arrow: boolean;
  returns: number;
  valueReturns: number;
  conditionalReturns: number;
  expressions: number;
  expressionCalls: number;
  variables: number;
  assignments: number;
  conditions: number;
}
interface PendingNode {
  node: AstNode;
  depth: number;
  owner: FunctionFacts | null;
  inIf: boolean;
  inExpression: boolean;
}
function isNode(value: unknown): value is AstNode {
  return (
    value !== null &&
    typeof value === 'object' &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

function parseBounded(code: string) {
  if (Buffer.byteLength(code, 'utf8') > LIMITS.bytes)
    throw new UnavailableSyntax();
  let tokens = 0;
  let nesting = 0;
  return RetrievalParser.parse(code, {
    ecmaVersion: 2022,
    sourceType: 'script',
    onToken(token: Token) {
      if (++tokens > LIMITS.tokens) throw new UnavailableSyntax();
      if (['(', '[', '{', '${'].includes(token.type.label)) nesting++;
      if ([')', ']', '}'].includes(token.type.label)) nesting--;
      if (nesting > LIMITS.depth) throw new UnavailableSyntax();
    },
  });
}

function namesRemainderOperation(words: string): boolean {
  if (
    /\b(?:operador|operacion|signo|simbolo)\s+(?:(?:de|del)\s+)?(?:modulo|resto|residuo|porcentaje)\b|\b(?:resto|residuo)\s+de\s+(?:dividir|la division)\b/u.test(
      words,
    )
  )
    return true;

  // In Spanish, a course unit or a JavaScript module can share the name of
  // the operation. Exclude the qualified noun locally, even in mixed prose.
  const arithmetic = words.replace(
    /\bmodulo\s+(?:(?:[\w.-]+\s+)?(?:del curso|de la (?:clase|unidad|asignatura))\b|(?:es|esm|commonjs|fs|npm|de javascript|de node)\b)/gu,
    'unidad',
  );
  return (
    /\b(?:mod|modulo)\s+(?:\d+|cero|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/u.test(
      arithmetic,
    ) ||
    /\b(?:[a-z]|numero|valor|dividendo|entrada)\s+(?:mod|modulo)\s+[a-z_$][\w$]*\b/u.test(
      arithmetic,
    ) ||
    /\b[\w$]+\s+mod\s+[\w$]+\b/u.test(arithmetic) ||
    /\b(?:usa|usar|usando|aplica|aplicar|prueba|calcula|con)\s+(?:el\s+)?modulo\b|\bmodulo\s+(?:calcula|devuelve|obtiene)\s+(?:el\s+)?(?:resto|residuo)\b/u.test(
      arithmetic,
    )
  );
}

// An early hint can discuss the student's expression. A source can contain
// the complete repair, so its operators are deliberately outside this set.
export function introducesHintOperator(prose: string, code: string): boolean {
  const mentioned = new Set<string>();
  const symbols = /!==|===|!=|==|<=|>=|\*\*|&&|\|\||\?\?|\+\+|--|[+*/%<>-]/gu;
  for (const [quoted] of prose.matchAll(/`[^`\n]+`/gu)) {
    const snippet = quoted.slice(1, -1).trim();
    if (/^[+-]?\d+(?:\.\d+)?$/u.test(snippet)) continue;
    for (const symbol of snippet.match(symbols) ?? []) mentioned.add(symbol);
  }
  // These symbols are distinctive in unformatted prose. Keep ordinary
  // percentages ("50 % de los casos") available as classroom examples.
  const words = prose.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const text = words.replace(
    /\b\d+(?:[.,]\d+)?\s*%(?=\s*(?:de\b|del\b|[.,;:!?)]|$))/gu,
    '',
  );
  for (const symbol of text.match(/!==|===|&&|\|\||%/gu) ?? [])
    mentioned.add(symbol);
  if (namesRemainderOperation(words.replaceAll('`', ''))) mentioned.add('%');
  if (!mentioned.size) return false;
  try {
    // The validated input bounds the lexer to 64 KiB. Tokenize without
    // executing code or treating an operator inside a literal as code.
    for (const token of RetrievalParser.tokenizer(code, {
      ecmaVersion: 2022,
    })) {
      if (token.type.label !== 'template') {
        const operator = code.slice(token.start, token.end);
        mentioned.delete(operator === '%=' ? '%' : operator);
      }
      if (!mentioned.size) return false;
    }
  } catch {
    // Incomplete syntax can still supply observed tokens before the error.
  }
  return true;
}

// Facts about the exported exercise function, independent of comments, strings
// or nested functions. Other expressions and control flow remain unclassified.
export function exerciseReturnForm(
  code: string,
):
  | 'returns-parameter-value'
  | 'returns-null'
  | 'bare-calculation'
  | 'unreturned-calculation'
  | null {
  try {
    const body = parseBounded(code).body.filter(
      (item) => item.type !== 'EmptyStatement',
    );
    const exported = body.at(-1);
    if (body.length > 2 || exported?.type !== 'ExpressionStatement')
      return null;
    const assignment = exported.expression;
    if (
      assignment.type !== 'AssignmentExpression' ||
      assignment.operator !== '='
    )
      return null;
    const target = assignment.left;
    if (
      target.type !== 'MemberExpression' ||
      target.computed ||
      target.property.type !== 'Identifier' ||
      target.property.name !== 'solve' ||
      target.object.type !== 'MemberExpression' ||
      target.object.computed ||
      target.object.property.type !== 'Identifier' ||
      target.object.property.name !== 'exports' ||
      target.object.object.type !== 'Identifier' ||
      target.object.object.name !== 'module'
    )
      return null;
    const declaration = body[0];
    const fn =
      body.length === 1
        ? assignment.right
        : declaration?.type === 'FunctionDeclaration' &&
            assignment.right.type === 'Identifier' &&
            declaration.id?.name === assignment.right.name
          ? declaration
          : null;
    if (
      !fn ||
      (fn.type !== 'ArrowFunctionExpression' &&
        fn.type !== 'FunctionExpression' &&
        fn.type !== 'FunctionDeclaration') ||
      fn.async ||
      fn.generator
    )
      return null;
    const parameters = new Set<string>();
    for (const param of fn.params) {
      if (param.type !== 'Identifier' || parameters.has(param.name))
        return null;
      parameters.add(param.name);
    }
    // Only arithmetic over local parameters and finite number literals.
    // Division, remainders and exponentiation can produce nonfinite values;
    // calls, property access and conversions can introduce independent errors.
    function arithmeticValue(
      expr: Expression | PrivateIdentifier | null | undefined,
      depth = 0,
    ): 'constant' | 'parameter' | null {
      if (!expr || depth > LIMITS.depth) return null;
      if (expr.type === 'Identifier')
        return parameters.has(expr.name) ? 'parameter' : null;
      if (expr.type === 'Literal')
        return typeof expr.value === 'number' && Number.isFinite(expr.value)
          ? 'constant'
          : null;
      if (expr.type === 'UnaryExpression' && ['+', '-'].includes(expr.operator))
        return arithmeticValue(expr.argument, depth + 1);
      if (
        expr.type !== 'BinaryExpression' ||
        !['+', '-', '*'].includes(expr.operator)
      )
        return null;
      const left = arithmeticValue(expr.left, depth + 1);
      const right = arithmeticValue(expr.right, depth + 1);
      if (!left || !right) return null;
      return left === 'parameter' || right === 'parameter'
        ? 'parameter'
        : 'constant';
    }
    function isCalculation(expr: Expression | null | undefined) {
      return (
        (expr?.type === 'BinaryExpression' ||
          expr?.type === 'UnaryExpression') &&
        arithmeticValue(expr) === 'parameter'
      );
    }
    const expression = fn.body;
    const statement =
      expression.type === 'BlockStatement' && expression.body.length === 1
        ? expression.body[0]
        : undefined;
    const returned =
      expression.type !== 'BlockStatement'
        ? expression
        : statement?.type === 'ReturnStatement'
          ? statement.argument
          : null;
    if (returned?.type === 'Literal' && returned.value === null)
      return 'returns-null';
    if (arithmeticValue(returned) === 'parameter')
      return 'returns-parameter-value';
    if (
      statement?.type === 'VariableDeclaration' &&
      statement.declarations.length === 1 &&
      statement.declarations[0]?.id.type === 'Identifier' &&
      isCalculation(statement.declarations[0].init)
    )
      return 'unreturned-calculation';
    if (statement?.type === 'ExpressionStatement') {
      const expr = statement.expression;
      if (isCalculation(expr)) return 'bare-calculation';
      if (
        expr.type === 'CallExpression' &&
        expr.arguments.length === 1 &&
        expr.arguments[0]?.type !== 'SpreadElement' &&
        expr.callee.type === 'MemberExpression' &&
        !expr.callee.computed &&
        expr.callee.object.type === 'Identifier' &&
        expr.callee.object.name === 'console' &&
        expr.callee.property.type === 'Identifier' &&
        expr.callee.property.name === 'log' &&
        isCalculation(expr.arguments[0])
      )
        return 'unreturned-calculation';
    }
  } catch {
    // Parsing is optional retrieval evidence.
  }
  return null;
}

/** Literal syntax facts only: no execution, path analysis or correctness claim. */
export function describeHelpSyntax(code: string): string[] {
  try {
    const tree = parseBounded(code);
    if (!isNode(tree)) return [...unavailable];
    const functions: FunctionFacts[] = [];
    const pending: PendingNode[] = [
      {
        node: tree,
        depth: 0,
        owner: null,
        inIf: false,
        inExpression: false,
      },
    ];
    let nodes = 0;
    while (pending.length) {
      const item = pending.pop()!;
      if (++nodes > LIMITS.nodes || item.depth > LIMITS.depth)
        throw new UnavailableSyntax();
      const node = item.node;
      let { owner, inIf, inExpression } = item;
      if (
        [
          'FunctionDeclaration',
          'FunctionExpression',
          'ArrowFunctionExpression',
        ].includes(node.type)
      ) {
        owner = {
          arrow: node.type === 'ArrowFunctionExpression',
          expressionBody:
            isNode(node.body) && node.body.type !== 'BlockStatement',
          returns: 0,
          valueReturns: 0,
          conditionalReturns: 0,
          expressions: 0,
          expressionCalls: 0,
          variables: 0,
          assignments: 0,
          conditions: 0,
        };
        functions.push(owner);
        // Nested functions have their own return and conditional scopes.
        inIf = false;
        inExpression = false;
      }
      if (owner) {
        if (node.type === 'ReturnStatement') {
          owner.returns++;
          if (node.argument !== null) owner.valueReturns++;
          if (inIf) owner.conditionalReturns++;
        }
        if (node.type === 'IfStatement') {
          owner.conditions++;
          inIf = true;
        }
        if (node.type === 'ExpressionStatement') {
          owner.expressions++;
          inExpression = true;
        }
        if (node.type === 'CallExpression' && inExpression)
          owner.expressionCalls++;
        if (node.type === 'VariableDeclarator') owner.variables++;
        if (node.type === 'AssignmentExpression') owner.assignments++;
      }
      // Iterative traversal bounds our own stack and follows source order.
      const children = Object.values(node)
        .flatMap((value) =>
          Array.isArray(value)
            ? value.filter(isNode)
            : isNode(value)
              ? [value]
              : [],
        )
        .sort((left, right) => left.start - right.start);
      for (const child of children.reverse())
        pending.push({
          node: child,
          depth: item.depth + 1,
          owner,
          inIf,
          inExpression,
        });
    }
    if (!functions.length) return [...unavailable];
    return functions.map((facts, index) => {
      if (facts.expressionBody)
        return `Función ${index + 1}: flecha con cuerpo de expresión (retorno implícito), sin bloque de instrucciones.`;
      const parts = [
        `Función ${index + 1}: ${facts.arrow ? 'flecha con ' : ''}cuerpo de bloque`,
      ];
      if (facts.returns === 0) parts[0] += ' sin instrucciones return propias';
      else
        parts.push(
          `${facts.returns} instrucciones return propias (${facts.valueReturns} con expresión)`,
        );
      if (facts.conditionalReturns) parts.push('return dentro de if');
      if (facts.variables) parts.push('declaraciones de variables');
      if (facts.assignments) parts.push('asignaciones');
      if (facts.expressions) parts.push('expresiones usadas como sentencias');
      if (facts.expressionCalls)
        parts.push('llamadas dentro de esas expresiones');
      if (facts.conditions) parts.push('condicionales if');
      return parts.join('; ') + '.';
    });
  } catch {
    // Parser errors, complexity bounds and unsupported grammar are optional
    // analysis failures. Never replace the runner's persisted diagnosis.
    return [...unavailable];
  }
}
