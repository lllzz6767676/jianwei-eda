import type {Board} from '../pcb/src/model';
import type {Target} from '../pcb/src/protocol';
import {CircuitIndex,type Component,type Net} from './circuit';
import {pinWidget,type PinState} from './pin-widget';
import type {Point} from './pin-reading';

const cache=new WeakMap<Board,ReturnType<typeof boardPins>>();
export function boardPins(b:Board){
  const components:Component[]=[],nets=new Map<string,Net>();
  const unique=new Map<string,Point|null>(),byContact=new Map<string,string[]>();
  const contact=(t:Point)=>JSON.stringify([t.id,t.pin,t.net]);
  for(const p of b.parts){
    if(p.standalone||!p.ref)continue;
    components.push({id:p.id,ref:p.ref,value:p.value,model:p.model||'',description:p.footprint,footprint:p.footprint,
      excluded:p.assembly==='dnp'?'dnp':p.assembly==='excluded'?'no-bom':undefined});
    for(const a of p.pads){
      if(!a.net||!a.num||!a.id)continue;
      const point={id:p.id,pin:a.num,net:a.net},key=contact(point);
      unique.set(a.id,unique.has(a.id)?null:point);
      const matches=byContact.get(key)??[];
      matches.push(a.id);byContact.set(key,matches);
      if(matches.length>1)continue; // One electrical pin, several physical tabs.
      const n:Net=nets.get(a.net)??{name:a.net,id:a.net,endpoints:[]};
      n.endpoints.push({componentId:p.id,pin:a.num});
      nets.set(a.net,n);
    }
  }
  const ix=new CircuitIndex(components,[...nets.values()]);
  function pad(t:Point){
    const hits=byContact.get(contact(t));
    return hits?.length===1&&unique.get(hits[0])?hits[0]:undefined;
  }
  return {ix,unique,pad,key:'',state:{stack:[]} as PinState};
}
export function boardPinView(b:Board,target:Target,go:(pad:string)=>void,expert:boolean,models?:import('./rewire-ai').ReviewModels){
  try{
    const data=cache.get(b)??boardPins(b);
    cache.set(b,data);
    const point=target.pad?data.unique.get(target.pad):undefined;
    if(target.pad&&(!point||point.id!==target.id||point.net!==target.net))return;
    const key=target.id?'component:'+target.id:'net:'+target.net;
    const identity=JSON.stringify([key,target.pad]);
    if(identity!==data.key){
      data.state.stop?.();data.key=identity;data.state={stack:[],point:point||undefined};
    }
    const msg=document.createElement('small');
    msg.setAttribute('role','status');
    const move=(t:Point,history?:Point[])=>{
      const id=data.pad(t);
      if(!id){
        msg.textContent='同一脚号有多个焊盘或标识不唯一，请在焊盘列表核对。';
        view.prepend(msg);
        return false;
      }
      if(history){
        // Commit the pin and its history together before the PCB inspector re-renders.
        data.state.stop?.();
        data.key=JSON.stringify(['component:'+t.id,id]);
        data.state={stack:history,point:t};
      }
      go(id);
      return true;
    };
    const view=pinWidget(data.ix,key,{board:true,focused:!models,physical:b,state:data.state,expert,models,
      navigate:models?undefined:move,show:t=>move(t)});
    return view;
  }catch{
    const note=document.createElement('small');
    note.textContent='PCB 端点信息无法区分，请核对焊盘编号。';
    return note;
  }
}
