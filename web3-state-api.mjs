export const BASE='https://45.135.180.159/web3/v2';
export const NETWORK='GENESIS-WEB3-TESTNET-1';
export const accountId=/^[a-f0-9]{64}$/;
export const tokenId=/^GTS1_[a-f0-9]{64}$/;
export const contractId=/^GVM1_[a-f0-9]{64}$/;
const u64=s=>typeof s==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(s)&&BigInt(s)<=18446744073709551615n;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const ok=(v,m='INVALID_RESPONSE')=>{if(!v)throw Error(m)};
const validToken=t=>{ok(t&&tokenId.test(t.id)&&accountId.test(t.issuer)&&typeof t.symbol==='string'&&t.symbol.length<=32&&[t.cap,t.lifetimeMinted,t.totalSupply].every(u64)&&integer(t.holders));ok(BigInt(t.totalSupply)<=BigInt(t.lifetimeMinted)&&BigInt(t.lifetimeMinted)<=BigInt(t.cap));};
const validContract=c=>ok(c&&contractId.test(c.id)&&accountId.test(c.owner));
export function validate(route,d,params={}){
 ok(d&&d.network===NETWORK&&integer(d.height)&&d.height<10000&&accountId.test(d.tip)&&accountId.test(d.stateRoot)&&typeof d.chainwork==='string'&&/^[0-9]{1,30}$/.test(d.chainwork));
 if(params.tip)ok(d.tip===params.tip,'TARGET_CHANGED');
 if(route==='tokens'||route==='contracts'){
  ok([d.from,d.next,d.total].every(integer)&&d.from===Number(params.from??0)&&Array.isArray(d.items)&&d.items.length<=Number(params.limit??25)&&d.next===d.from+d.items.length&&typeof d.done==='boolean'&&d.done===(d.next>=d.total)&&d.next<=Math.max(d.from,d.total));
  d.items.forEach(route==='tokens'?validToken:validContract);
 }else if(route==='token'){validToken(d.token);ok(d.token.id===params.id);}
 else if(route==='contract'){validContract(d.contract);ok(d.contract.id===params.id&&Array.isArray(d.contract.code)&&Array.isArray(d.contract.storage));}
 else if(route==='account'){const a=d.account;ok(a&&a.id===params.id&&accountId.test(a.id)&&u64(a.nonce)&&Array.isArray(a.balances));for(const b of a.balances)ok(b&&tokenId.test(b.id)&&typeof b.symbol==='string'&&b.symbol.length<=32&&u64(b.balance));}
 else throw Error('INVALID_ROUTE');
 return d;
}
export async function query(route,params={},fetcher=fetch){
 ok(['tokens','contracts','token','contract','account'].includes(route),'INVALID_ROUTE');
 const url=new URL(BASE+'/'+route);for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
 const r=await fetcher(url,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
 if(r.status===409)throw Error('TARGET_CHANGED');if(!r.ok)throw Error('HTTP_'+r.status);
 const reader=r.body.getReader();let length=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>524288){await reader.cancel();throw Error('RESPONSE_TOO_LARGE')}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(length);let i=0;for(const b of chunks){bytes.set(b,i);i+=b.length}
 return validate(route,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),params);
}
