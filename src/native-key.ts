// Only a random binding is stored in EDA's extension preferences. The model
// endpoint and API key travel together in authenticated ciphertext. Never fall
// back to storing a plaintext key if the iframe lacks Web Crypto or IndexedDB.
const slot = 'jianwei-direct-binding-v1';
const encode = (s:string) => new TextEncoder().encode(s);
const hex = (data:Uint8Array) => Array.from(data,b=>b.toString(16).padStart(2,'0')).join('');

// A random ID belongs to a single saved connection. Never derive it from
// the API key or restore chargeable options using the provider name alone.
export type Account = {provider:string; base:string; key:string; preferenceId?:string};
interface Sealed { key:CryptoKey; iv:Uint8Array<ArrayBuffer>; ciphertext:ArrayBuffer }

function binding():string {
  const raw:unknown = eda.sys_Storage.getExtensionUserConfig(slot);
  return typeof raw==='string' && /^[0-9a-f]{64}$/.test(raw) ? raw : '';
}

export function hasAccount() {
  try { return Boolean(binding()); } catch { return false; }
}

function database():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('jianwei-bd507936-accounts',1);
    const timer=setTimeout(()=>reject(Error('本机存储访问超时。')),3000);
    open.onupgradeneeded=()=>open.result.createObjectStore('connections');
    open.onerror=open.onblocked=()=>{clearTimeout(timer);reject(Error('本机存储不可用。'));};
    open.onsuccess=()=>{clearTimeout(timer);resolve(open.result);};
  });
}

async function access(id:string, action:'get'|'put'|'delete', value?:Sealed):Promise<Sealed|undefined> {
  const address=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(id))));
  const db=await database();
  try {
    return await new Promise<Sealed|undefined>((resolve,reject)=>{
      const tx=db.transaction('connections',action==='get'?'readonly':'readwrite');
      const store=tx.objectStore('connections');
      const request=action==='get'?store.get(address):action==='put'?store.put(value,address):store.delete(address);
      tx.oncomplete=()=>resolve(action==='get'?request.result:undefined);
      tx.onabort=tx.onerror=()=>reject(Error('无法读写本机连接。'));
    });
  } finally { db.close(); }
}

async function unseal(id:string):Promise<Account|undefined> {
  if(!id)return;
  const entry=await access(id,'get');
  if(!entry || entry.key.extractable)throw Error('保存的连接不可用。');
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv,additionalData:encode(id)},entry.key,entry.ciphertext);
  return JSON.parse(new TextDecoder().decode(plain));
}

export function recallAccount() { return unseal(binding()); }

export async function rememberAccount(input:Account) {
  const previous=binding();
  const id=hex(crypto.getRandomValues(new Uint8Array(32)));
  const preferenceId=hex(crypto.getRandomValues(new Uint8Array(16)));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const saved={...input,preferenceId};
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode(id)},key,encode(JSON.stringify(saved)));
  await access(id,'put',{key,iv,ciphertext});
  try {
    // Verify the replacement before switching the pointer. A failed write
    // must never destroy the last working connection.
    if (JSON.stringify(await unseal(id))!==JSON.stringify(saved))throw Error('读取验证失败。');
    if (binding()!==previous || !await eda.sys_Storage.setExtensionUserConfig(slot,id) || binding()!==id)
      throw Error('绑定失败。');
  } catch (error) {
    await access(id,'delete').catch(()=>{});
    throw error;
  }
  input.preferenceId=preferenceId;
  if(previous)await access(previous,'delete').catch(()=>{});
}

export async function forgetAccount() {
  const id=binding();
  if(!id)return;
  // Revoking the binding also prevents a later restore if IDB is blocked.
  let erased=true;
  try { await access(id,'delete'); } catch { erased=false; }
  if(!await eda.sys_Storage.setExtensionUserConfig(slot,'') || binding())throw Error('本机配置清除失败，请重新检查。');
  if(!erased)throw Error('已解除连接。本机存储不可用，未能确认密文清除。');
}
