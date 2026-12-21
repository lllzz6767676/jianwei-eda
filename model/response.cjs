'use strict';

// The desktop transport may return the headers without binding its response
// stream to the request signal. Use the same deadline through JSON decoding.
function readJson(response,signal){
  return new Promise((resolve,reject)=>{
    const cancel=()=>reject(signal.reason||Error('读取响应超时。'));
    if(signal.aborted){cancel();return;}
    signal.addEventListener('abort',cancel,{once:true});
    Promise.resolve().then(()=>response.json()).then(resolve,reject)
      .finally(()=>signal.removeEventListener('abort',cancel));
  });
}

// A failed or stalled stream must not mask the server's HTTP status.
function discard(response){
  try{Promise.resolve(response.body?.cancel()).catch(()=>{});}catch{/* Stream already closed. */}
}
module.exports={readJson,discard};
