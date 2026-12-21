// EDA reads are promises without an AbortSignal. Bound the wait, then let
// callers discard late results by checking the session before any side effect.
// Never wrap a document write or a user confirmation in this timeout.
export async function readWithin<T>(work:Promise<T>,ms:number,reason:string):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([work,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(Error(reason)),ms);
    })]);
  }finally{clearTimeout(timer);}
}
