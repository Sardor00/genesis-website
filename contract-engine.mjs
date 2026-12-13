// Browser adaptation of RC2 pow-engine.mjs and contractAddress from contracts.mjs.
// MIT; copyright (c) 2026 Sardor Tuychaliyev. See CONTRACT-STUDIO-LICENSE.txt.
// Uses Web Crypto, isolated in-memory state and serialized writes; no blocks or network.
import {execute} from "./vm.mjs";
import {identity,wallet} from "./token-engine.mjs";
export {wallet,identity};
export const NETWORK =
  'GENESIS-WEB3-TESTNET-1';

const MAX = (1n << 64n) - 1n;

const PREFIX = '302a300506032b6570032100';

const OPS = new Set([
  'PUSH', 'ADD', 'SUB', 'MUL',
  'EQ', 'LOAD', 'STORE', 'ASSERT', 'HALT'
]);

const check = (ok, error) => {
  if (!ok) throw new Error(error);
};

const hex = (s, n) =>
  typeof s === 'string' &&
  s.length === n &&
  !/[^0-9a-f]/.test(s);

const utf8 = s => new TextEncoder().encode(s);
const toHex = b => Array.from(new Uint8Array(b), n=>n.toString(16).padStart(2,'0')).join('');
const fromHex = s => Uint8Array.from(s.match(/../g), h=>parseInt(h,16));
const hash = async s => toHex(await crypto.subtle.digest('SHA-256',utf8(s)));
export async function contractAddress(deployer, nonce) {
  check(hex(deployer,64),'BAD_DEPLOYER');
  check(uint(nonce),'BAD_NONCE');
  return 'GVM1_' + await hash('GENESIS-VM-LAB-1\0'+deployer+'\0'+nonce);
}

const uint = s =>
  typeof s === 'string' &&
  s.length <= 20 &&
  /^(0|[1-9][0-9]*)$/.test(s) &&
  !/\s/.test(s) &&
  BigInt(s) <= MAX;

const key = s =>
  typeof s === 'string' &&
  s.length <= 32 &&
  /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s) &&
  !/\s/.test(s);

const address = s =>
  typeof s === 'string' &&
  s.startsWith('GVM1_') &&
  hex(s.slice(5), 64);

function program(p) {
  check(
    Array.isArray(p) &&
    p.length > 0 &&
    p.length <= 256,
    'BAD_PROGRAM'
  );

  return Array.from(p, (i, n) => {
    check(
      Array.isArray(i) && OPS.has(i[0]),
      'BAD_OPCODE'
    );

    const op = i[0];

    const arg = [
      'PUSH', 'LOAD', 'STORE'
    ].includes(op);

    check(
      i.length === (arg ? 2 : 1),
      'BAD_OPERANDS'
    );

    check(
      (op === 'HALT') === (n === p.length - 1),
      'BAD_HALT'
    );

    if (op === 'PUSH')
      check(uint(i[1]), 'BAD_UINT');

    if (op === 'LOAD' || op === 'STORE')
      check(key(i[1]), 'BAD_KEY');

    return arg ? [op, i[1]] : [op];
  });
}

function body(b) {
  check(
    Array.isArray(b) && b.length === 6,
    'BAD_BODY'
  );

  const [
    net, kind, pub, nonce, payload, gas
  ] = b;

  check(net === NETWORK, 'WRONG_NETWORK');

  check(
    hex(pub, 88) && pub.startsWith(PREFIX),
    'BAD_PUBLIC_KEY'
  );

  check(
    uint(nonce) && nonce !== '0',
    'BAD_NONCE'
  );

  if (kind === 'DEPLOY') {
    check(gas === 0, 'BAD_GAS');

    return [
      net, kind, pub, nonce,
      program(payload), 0
    ];
  }

  check(kind === 'CALL', 'BAD_KIND');
  check(address(payload), 'BAD_ADDRESS');

  check(
    Number.isSafeInteger(gas) &&
    gas >= 1 && gas <= 10000,
    'BAD_GAS'
  );

  return [net, kind, pub, nonce, payload, gas];
}

const signingBytes = b => utf8('GENESIS-VM-SIGN-V1\0'+JSON.stringify(b));
export async function signed(w,kind,nonce,payload,gas=0) {
  const b=body([NETWORK,kind,w.pub,nonce,payload,gas]);
  return [b,toHex(await crypto.subtle.sign('Ed25519',w.privateKey,signingBytes(b)))];
}
async function verified(tx) {
  check(Array.isArray(tx)&&tx.length===2&&hex(tx[1],128),'BAD_TRANSACTION');
  const b=body(tx[0]);
  const pub=await crypto.subtle.importKey('spki',fromHex(b[2]),'Ed25519',false,['verify']);
  check(await crypto.subtle.verify('Ed25519',pub,fromHex(tx[1]),signingBytes(b)),'BAD_SIGNATURE');
  const clean=[b,tx[1]];
  return {tx:clean,id:await hash('GENESIS-VM-TXID-V1\0'+JSON.stringify(clean)),sender:await identity(b[2])};
}

export function empty() {
  return {
    nonces: new Map(),
    contracts: new Map()
  };
}

async function apply(state, input) {
  const {
    tx, id, sender
  } = await verified(input);

  const [
    , kind, , nonce, payload, gas
  ] = tx[0];

  const derived = kind === 'DEPLOY' ? await contractAddress(sender,nonce) : null;

  check(
    BigInt(nonce) ===
      (state.nonces.get(sender) ?? 0n) + 1n,
    'NONCE_SEQUENCE'
  );

  let result;

  if (kind === 'DEPLOY') {
    const a = derived;

    check(
      !state.contracts.has(a),
      'DUPLICATE_CONTRACT'
    );

    state.contracts.set(a, {
      owner: sender,
      code: payload,
      storage: {}
    });

    result = {address: a};

  } else {
    const c = state.contracts.get(payload);

    check(c !== undefined, 'UNKNOWN_CONTRACT');
    check(c.owner === sender, 'NOT_OWNER');

    const r = execute(
      c.code, c.storage, gas
    );

    c.storage = r.storage;

    result = {
      address: payload,
      ...r
    };
  }

  state.nonces.set(sender, BigInt(nonce));

  return {
    tx,
    receipt: {
      txId: id,
      sender,
      nonce,
      ...result
    }
  };
}

// Serialize writes, including failed operations, within each isolated state.
const queues = new WeakMap();
export function submit(state,input) {
  const tx=structuredClone(input);
  const next=(queues.get(state)??Promise.resolve()).then(()=>apply(state,tx));
  queues.set(state,next.catch(()=>{}));
  return next;
}
