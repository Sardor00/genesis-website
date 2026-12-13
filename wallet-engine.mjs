// Experimental browser test wallet. MIT; see WALLET-LICENSE.txt.
export const FORMAT='GENESIS-BROWSER-LAB-VAULT-1';
export const NETWORK='GENESIS-WEB3-TESTNET-1';
const rounds=600000, enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const ishex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const bytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const prefix='302a300506032b6570032100';
const join=(a,b)=>{const c=new Uint8Array(a.length+b.length);c.set(a);c.set(b,a.length);return c};
export async function identity(pub){check(ishex(pub,88)&&pub.startsWith(prefix),'INVALID_PUBLIC_KEY');return hex(await crypto.subtle.digest('SHA-256',join(enc.encode('GENESIS-VM-IDENTITY-V1\0'),bytes(pub))))}
async function derive(password,salt){const p=enc.encode(password);try{check(p.length>=12&&p.length<=1024,'PASSWORD_LENGTH_12_TO_1024_BYTES');const base=await crypto.subtle.importKey('raw',p,'PBKDF2',false,['deriveKey']);return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}finally{p.fill(0)}}
const aad=h=>enc.encode('GENESIS-BROWSER-LAB-AAD-V1\0'+JSON.stringify(h));
const proofBytes=challenge=>enc.encode('GENESIS-BROWSER-LAB-PROOF-V1\0'+challenge);
export async function verifyProof(pub,challenge,sig){check(ishex(sig,128)&&ishex(challenge,64),'INVALID_PROOF');await identity(pub);const key=await crypto.subtle.importKey('spki',bytes(pub),'Ed25519',false,['verify']);return crypto.subtle.verify('Ed25519',key,bytes(sig),proofBytes(challenge))}
export async function prove(w){const challenge=hex(random(32));const signature=hex(await crypto.subtle.sign('Ed25519',w.privateKey,proofBytes(challenge)));check(await verifyProof(w.pub,challenge,signature),'KEY_MISMATCH');return {challenge,signature,verified:true}}
export async function createVault(password){const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);const pub=hex(await crypto.subtle.exportKey('spki',pair.publicKey)),id=await identity(pub),salt=random(32),iv=random(12);const header=[FORMAT,NETWORK,pub,id,rounds,hex(salt),hex(iv)];const key=await derive(password,salt);const plain=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));try{check(plain.length===48,'UNSUPPORTED_KEY_ENCODING');const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(header),tagLength:128},key,plain);const vault=[...header,hex(cipher)];return {vault,wallet:await unlockVault(vault,password)}}finally{plain.fill(0)}}
export async function unlockVault(vault,password){check(Array.isArray(vault)&&vault.length===8,'INVALID_VAULT');const [fmt,net,pub,id,iter,salt,iv,cipher]=vault;check(fmt===FORMAT&&net===NETWORK&&iter===rounds,'WRONG_VAULT_FORMAT_OR_NETWORK');check(ishex(id,64)&&await identity(pub)===id&&ishex(salt,64)&&ishex(iv,24)&&ishex(cipher,128),'INVALID_VAULT_ENCODING');const key=await derive(password,bytes(salt));let plain;try{plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:aad(vault.slice(0,7)),tagLength:128},key,bytes(cipher)));const privateKey=await crypto.subtle.importKey('pkcs8',plain,'Ed25519',false,['sign']);const w={pub,id,privateKey};await prove(w);return w}catch{throw Error('UNLOCK_FAILED: wrong password or damaged backup')}finally{plain?.fill(0)}}
