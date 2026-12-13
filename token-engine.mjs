// Browser token-only adaptation of GENESIS Web3 RC2 pow-tokens.mjs.
// Copyright (c) 2026 Sardor Tuychaliyev. MIT; see TOKEN-STUDIO-LICENSE.txt.
// Node crypto -> Web Crypto; async hashing/signing; contract dispatch removed.
// Use one serialized writer per state. No consensus or network transport.
export const NETWORK = 'GENESIS-WEB3-TESTNET-1';
const utf8 = s => new TextEncoder().encode(s);
const toHex = b => Array.from(new Uint8Array(b), n=>n.toString(16).padStart(2,'0')).join('');
const fromHex = s => Uint8Array.from(s.match(/../g), h=>parseInt(h,16));
const digest = async b => toHex(await crypto.subtle.digest('SHA-256',b));
export async function identity(pub) {
  check(hex(pub,88)&&pub.startsWith(PREFIX),'BAD_PUBLIC_KEY');
  const prefix = utf8('GENESIS-VM-IDENTITY-V1\0'), key = fromHex(pub);
  const bytes = new Uint8Array(prefix.length+key.length);
  bytes.set(prefix);bytes.set(key,prefix.length);
  return digest(bytes);
}
export async function wallet() {
  const pair = await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const pub = toHex(await crypto.subtle.exportKey('spki',pair.publicKey));
  return {pub,id:await identity(pub),privateKey:pair.privateKey};
}
const MAX = (1n << 64n) - 1n;
const PREFIX = '302a300506032b6570032100';

const COST = Object.freeze({
  TOKEN_CREATE: 100,
  TOKEN_MINT: 60,
  TOKEN_TRANSFER: 40,
  TOKEN_BURN: 40
});

const check = (ok, error) => {
  if (!ok) throw new Error(error);
};

const hex = (s, n) =>
  typeof s === 'string' &&
  s.length === n &&
  !/[^0-9a-f]/.test(s);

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

function positive(s) {
  const n = uint(s);
  check(n > 0n, 'ZERO_AMOUNT');
  return n;
}

const hash = (domain, value) => digest(utf8(domain + '\0' + JSON.stringify(value))); 

export async function tokenId(owner, nonce) {
  check(hex(owner, 64), 'BAD_OWNER');
  positive(nonce);

  return 'GTS1_' + await hash(
    'GENESIS-TOKEN-ID-V1',
    [NETWORK, owner, nonce]
  );
}

function tokenOK(id) {
  return typeof id === 'string' &&
    id.startsWith('GTS1_') &&
    hex(id.slice(5), 64);
}

function body(input) {
  check(
    Array.isArray(input) &&
    input.length === 6,
    'BAD_BODY'
  );

  const [
    net, kind, pub, nonce, args, gas
  ] = input;

  check(net === NETWORK, 'WRONG_NETWORK');

  check(
    typeof kind === 'string' &&
    Object.hasOwn(COST, kind),
    'BAD_TOKEN_KIND'
  );

  check(
    hex(pub, 88) && pub.startsWith(PREFIX),
    'BAD_PUBLIC_KEY'
  );

  positive(nonce);

  check(gas === COST[kind], 'BAD_GAS');
  check(Array.isArray(args), 'BAD_ARGUMENTS');

  if (kind === 'TOKEN_CREATE') {
    check(args.length === 3, 'BAD_ARGUMENTS');

    const [symbol, cap, initial] = args;

    check(
      typeof symbol === 'string' &&
      symbol.length >= 2 &&
      symbol.length <= 10 &&
      !/[^A-Z0-9]/.test(symbol) &&
      /^[A-Z]/.test(symbol),
      'BAD_SYMBOL'
    );

    check(
      uint(initial) <= positive(cap),
      'SUPPLY_CAP'
    );

    return [
      net, kind, pub, nonce,
      [symbol, cap, initial], gas
    ];
  }

  check(
    args.length === (
      kind === 'TOKEN_BURN' ? 2 : 3
    ),
    'BAD_ARGUMENTS'
  );

  check(tokenOK(args[0]), 'BAD_TOKEN_ID');

  if (kind === 'TOKEN_BURN') {
    positive(args[1]);
  } else {
    check(hex(args[1], 64), 'BAD_RECIPIENT');
    positive(args[2]);
  }

  return [
    net, kind, pub, nonce,
    Array.from(args), gas
  ];
}

const signingBytes = b => utf8('GENESIS-TOKEN-SIGN-V1\0' + JSON.stringify(b));
export async function signToken(w, kind, nonce, args) {
  const b = body([NETWORK, kind, w.pub, nonce, args, COST[kind]]);
  return [b, toHex(await crypto.subtle.sign('Ed25519', w.privateKey, signingBytes(b)))];
}
async function verifyToken(tx) {
  check(Array.isArray(tx) && tx.length === 2 && hex(tx[1],128), 'BAD_TRANSACTION');
  const b = body(tx[0]);
  const pub = await crypto.subtle.importKey('spki', fromHex(b[2]), 'Ed25519', false, ['verify']);
  check(await crypto.subtle.verify('Ed25519', pub, fromHex(tx[1]), signingBytes(b)), 'BAD_SIGNATURE');
  return {tx:[b,tx[1]], sender:await identity(b[2])};
}
export function empty() { return {nonces:new Map(),tokens:new Map()}; }
function balance(t, id) {
  return t.balances.get(id) ?? 0n;
}

function setBalance(t, id, n) {
  if (n === 0n)
    t.balances.delete(id);
  else
    t.balances.set(id, n);
}

export async function apply(state, input) {
  const kind = input?.[0]?.[1];

  if (!Object.hasOwn(COST, kind))
    throw new Error('TOKEN_ONLY');

  const {
    tx, sender
  } = await verifyToken(input);

  const [
    , action, , nonce, args, gas
  ] = tx[0];

  check(
    BigInt(nonce) ===
      (state.nonces.get(sender) ?? 0n) + 1n,
    'NONCE_SEQUENCE'
  );

  const txId = await hash('GTS1-TXID', tx);
  // Resolve asynchronous crypto before state mutation; callers serialize operations.
  const createdId = action === 'TOKEN_CREATE' ? await tokenId(sender, nonce) : null;
  let id;

  if (action === 'TOKEN_CREATE') {
    const [
      symbol, cap, initial
    ] = args;

    id = createdId;

    check(
      !state.tokens.has(id),
      'DUPLICATE_TOKEN'
    );

    const n = uint(initial);

    const t = {
      owner: sender,
      symbol,
      cap: uint(cap),
      minted: n,
      supply: n,
      balances: new Map()
    };

    setBalance(t, sender, n);

    state.tokens.set(id, t);

  } else {
    id = args[0];

    const t = state.tokens.get(id);

    check(t !== undefined, 'UNKNOWN_TOKEN');

    if (action === 'TOKEN_MINT') {
      const [, recipient, amount] = args;
      const n = positive(amount);

      check(t.owner === sender, 'NOT_ISSUER');

      check(
        t.minted + n <= t.cap,
        'SUPPLY_CAP'
      );

      setBalance(
        t, recipient,
        balance(t, recipient) + n
      );

      t.minted += n;
      t.supply += n;

    } else if (action === 'TOKEN_TRANSFER') {
      const [, recipient, amount] = args;
      const n = positive(amount);

      check(
        sender !== recipient,
        'SELF_TRANSFER'
      );

      check(
        balance(t, sender) >= n,
        'INSUFFICIENT_BALANCE'
      );

      setBalance(
        t, sender,
        balance(t, sender) - n
      );

      setBalance(
        t, recipient,
        balance(t, recipient) + n
      );

    } else {
      const n = positive(args[1]);

      check(
        balance(t, sender) >= n,
        'INSUFFICIENT_BALANCE'
      );

      setBalance(
        t, sender,
        balance(t, sender) - n
      );

      t.supply -= n;
    }
  }

  state.nonces.set(sender, BigInt(nonce));

  return {
    tx,
    receipt: {
      txId,
      sender,
      nonce,
      tokenId: id,
      gasUsed: gas
    }
  };
}

export function tokenSnapshot(s) {
  return [...s.tokens.keys()].sort().map(id => {
    const t = s.tokens.get(id);

    const balances = [...t.balances.keys()]
      .sort()
      .map(k => [
        k, String(t.balances.get(k))
      ]);

    let sum = 0n;

    for (const [, amount] of balances) {
      sum += positive(amount);
    }

    check(
      sum === t.supply &&
      t.supply <= t.minted &&
      t.minted <= t.cap,
      'SUPPLY_INVARIANT'
    );

    return [
      id,
      t.owner,
      t.symbol,
      String(t.cap),
      String(t.minted),
      String(t.supply),
      balances
    ];
  });
}
