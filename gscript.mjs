const MAX = (1n << 64n) - 1n;

const check = (ok, e) => {
  if (!ok) throw new Error(e);
};

const digit = c => c >= 48 && c <= 57;

const letter = c =>
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 95;

const space = c =>
  c === 32 || c === 9 ||
  c === 10 || c === 13;

export function compile(source) {
  check(
    typeof source === 'string' &&
    new TextEncoder().encode(source).byteLength <= 8192,
    'SOURCE_LIMIT'
  );

  const tokens = [];
  let i = 0;

  while (i < source.length) {
    const start = i;
    const c = source.charCodeAt(i);

    if (space(c)) {
      i++;
      continue;
    }

    let type;

    if (letter(c)) {
      type = 'id';
      i++;

      while (
        letter(source.charCodeAt(i)) ||
        digit(source.charCodeAt(i))
      ) i++;

    } else if (digit(c)) {
      type = 'number';
      i++;

      while (digit(source.charCodeAt(i)))
        i++;

    } else if (
      source.slice(i, i + 2) === '=='
    ) {
      type = 'symbol';
      i += 2;

    } else if (
      '=;+*()-'.includes(source[i])
    ) {
      type = 'symbol';
      i++;

    } else {
      throw new Error('BAD_CHARACTER:' + i);
    }

    tokens.push({
      type,
      value: source.slice(start, i)
    });

    check(
      tokens.length <= 1024,
      'TOKEN_LIMIT'
    );
  }

  check(tokens.length > 0, 'EMPTY_SOURCE');

  let pos = 0;
  let depth = 0;
  let stack = 0;

  const code = [];

  const peek = () => tokens[pos]?.value;

  function take() {
    const t = tokens[pos];
    pos++;
    return t;
  }

  function expect(v) {
    check(
      take()?.value === v,
      'EXPECTED:' + v
    );
  }

  function identifier(t) {
    check(
      t?.type === 'id' &&
      t.value.length <= 32 &&
      t.value !== 'set' &&
      t.value !== 'assert',
      'BAD_IDENTIFIER:' +
        (t?.value ?? 'EOF')
    );

    return t.value;
  }

  function emit(op, arg) {
    check(code.length < 256, 'CODE_LIMIT');

    if (op === 'PUSH' || op === 'LOAD') {
      stack++;

    } else if (op !== 'HALT') {
      const binary = [
        'ADD', 'SUB', 'MUL', 'EQ'
      ].includes(op);

      check(
        stack >= (binary ? 2 : 1),
        'STACK_LIMIT'
      );

      stack--;
    }

    check(
      stack >= 0 && stack <= 64,
      'STACK_LIMIT'
    );

    code.push(
      arg === undefined
        ? [op]
        : [op, arg]
    );
  }

  function primary() {
    const t = take();

    if (t?.value === '(') {
      check(
        ++depth <= 32,
        'NESTING_LIMIT'
      );

      expression();
      expect(')');
      depth--;

    } else if (t?.type === 'number') {
      const v = t.value;

      check(
        v.length <= 20 &&
        (v === '0' || v[0] !== '0') &&
        BigInt(v) <= MAX,
        'BAD_UINT'
      );

      emit('PUSH', v);

    } else {
      emit('LOAD', identifier(t));
    }
  }

  function product() {
    primary();

    while (peek() === '*') {
      take();
      primary();
      emit('MUL');
    }
  }

  function sum() {
    product();

    while (
      peek() === '+' ||
      peek() === '-'
    ) {
      const op = take().value;

      product();

      emit(op === '+' ? 'ADD' : 'SUB');
    }
  }

  function expression() {
    sum();

    if (peek() === '==') {
      take();
      sum();
      emit('EQ');
    }
  }

  while (pos < tokens.length) {
    const statement = take().value;

    if (statement === 'set') {
      const k = identifier(take());

      expect('=');
      expression();
      expect(';');

      emit('STORE', k);

    } else if (statement === 'assert') {
      expression();
      expect(';');
      emit('ASSERT');

    } else {
      throw new Error(
        'BAD_STATEMENT:' + statement
      );
    }

    check(stack === 0, 'STACK_IMBALANCE');
  }

  emit('HALT');

  return code;
}
