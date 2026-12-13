const MAX = (1n << 64n) - 1n;

const COST = Object.freeze({
  PUSH: 1,
  ADD: 2,
  SUB: 2,
  MUL: 3,
  EQ: 2,
  LOAD: 5,
  STORE: 10,
  ASSERT: 1,
  HALT: 1
});

function check(ok, code) {
  if (!ok) throw new Error(code);
}

function uint(s) {
  check(
    typeof s === 'string' &&
    s.length <= 20 &&
    /^(0|[1-9][0-9]*)$/.test(s) &&
    !/\s/.test(s),
    'BAD_UINT'
  );

  const n = BigInt(s);
  check(n <= MAX, 'UINT_RANGE');
  return n;
}

function key(k) {
  check(
    typeof k === 'string' &&
    k.length <= 32 &&
    /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k) &&
    !/\s/.test(k),
    'BAD_KEY'
  );

  return k;
}

export function execute(
  program,
  initial = {},
  gasLimit = 1000
) {
  check(
    Array.isArray(program) &&
    program.length > 0 &&
    program.length <= 256,
    'BAD_PROGRAM'
  );

  check(
    Number.isSafeInteger(gasLimit) &&
    gasLimit >= 1 &&
    gasLimit <= 10000,
    'BAD_GAS'
  );

  check(
    initial !== null &&
    typeof initial === 'object' &&
    Object.getPrototypeOf(initial) ===
      Object.prototype,
    'BAD_STATE'
  );

  const entries = Object.entries(initial);

  check(entries.length <= 128, 'STATE_LIMIT');

  const state = new Map(
    entries.map(([k, v]) => [key(k), uint(v)])
  );

  const stack = [];
  let gasUsed = 0;

  function push(n) {
    check(n >= 0n && n <= MAX, 'UINT_RANGE');
    check(stack.length < 64, 'STACK_LIMIT');
    stack.push(n);
  }

  function pop() {
    check(stack.length > 0, 'STACK_UNDERFLOW');
    return stack.pop();
  }

  for (let pc = 0; pc < program.length; pc++) {
    const ins = program[pc];

    check(
      Array.isArray(ins) &&
      typeof ins[0] === 'string' &&
      Object.hasOwn(COST, ins[0]),
      'BAD_OPCODE'
    );

    const [op, arg] = ins;

    check(
      ins.length === (
        ['PUSH', 'LOAD', 'STORE'].includes(op)
          ? 2 : 1
      ),
      'BAD_OPERANDS'
    );

    gasUsed += COST[op];

    check(gasUsed <= gasLimit, 'OUT_OF_GAS');

    switch (op) {
      case 'PUSH':
        push(uint(arg));
        break;

      case 'LOAD':
        push(state.get(key(arg)) ?? 0n);
        break;

      case 'STORE': {
        const k = key(arg);

        check(
          state.has(k) || state.size < 128,
          'STATE_LIMIT'
        );

        state.set(k, pop());
        break;
      }

      case 'ADD':
      case 'SUB':
      case 'MUL':
      case 'EQ': {
        const b = pop();
        const a = pop();

        push(
          op === 'ADD' ? a + b :
          op === 'SUB' ? a - b :
          op === 'MUL' ? a * b :
          a === b ? 1n : 0n
        );

        break;
      }

      case 'ASSERT':
        check(pop() !== 0n, 'ASSERT_FAILED');
        break;

      case 'HALT':
        check(
          pc === program.length - 1,
          'TRAILING_CODE'
        );

        return {
          gasUsed,
          stack: stack.map(String),
          storage: Object.fromEntries(
            [...state.keys()].sort().map(
              k => [k, String(state.get(k))]
            )
          )
        };
    }
  }

  throw new Error('MISSING_HALT');
}
