// SUMP commands and Bus Pirate timing rules verified against firmware 93f3b9c.
export function longCommand(command,value){const result=new Uint8Array(5);result[0]=command;new DataView(result.buffer).setUint32(1,value>>>0,true);return result;}
export function logicTiming(requested,maxRate){
 if(!Number.isFinite(requested)||!Number.isFinite(maxRate)||requested<=0||requested>maxRate)throw Error(`Sample rate must be positive and at most ${maxRate} Hz.`);
 const divider=Math.max(1,Math.round(100000000/requested));
 const wireRate=Math.floor(100000000/divider);
 let pioDivider=maxRate/wireRate;
 pioDivider=pioDivider>=1?(pioDivider<10?Math.floor(pioDivider):Math.floor(pioDivider*256)/256):1;
 if(pioDivider>65535)throw Error('Rate is below the PIO clock-divider range. Choose a higher rate.');
 return {divider,wireRate,actualRate:maxRate/pioDivider};
}
export function logicConfiguration({rate,count,trigger='none',pin=0},maxRate,maxSamples=131072){
 if(!Number.isInteger(count)||count<4||count>Math.min(131072,maxSamples)||count%4)throw Error('Sample count must be a multiple of four within device memory.');
 if(!['none','rising','falling','high','low'].includes(trigger)||!Number.isInteger(pin)||pin<0||pin>7)throw Error('Invalid trigger.');
 const timing=logicTiming(rate,maxRate),mask=trigger==='none'?0:1<<pin,edge=['rising','falling'].includes(trigger),high=['rising','high'].includes(trigger);
 const value=high?mask:0,stage0=edge?(high?0:mask):value;
 // Only stage 0/1 are needed. All samples are post-trigger: no invented prehistory.
 const words=count/4-1;
 const chunks=[Uint8Array.of(0,0,0,0,0),longCommand(0x80,timing.divider-1),longCommand(0x81,words|(words<<16)),longCommand(0x82,0x38),longCommand(0xc0,mask),longCommand(0xc1,stage0),longCommand(0xc2,mask?0x08000000:0),longCommand(0xc4,edge?mask:0),longCommand(0xc5,edge?value:0),longCommand(0xc6,edge?0x08010000:0),Uint8Array.of(1)];
 const bytes=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
 return {...timing,bytes,count,trigger,pin};
}
export class BinaryPort {
 constructor(){this.buffer=new Uint8Array(0);this.waiter=null;this.closed=true;}
 async open(port){
  await port.open({baudRate:115200});
  try{await port.setSignals({dataTerminalReady:true});}catch(e){await port.close().catch(()=>{});throw e;}
  this.port=port;this.reader=port.readable.getReader();this.writer=port.writable.getWriter();this.closed=false;this.failure=null;this.buffer=new Uint8Array(0);this.readTask=this.pump();
 }
 async pump(){const reader=this.reader;try{while(!this.closed){const {value,done}=await reader.read();if(done)break;const joined=new Uint8Array(this.buffer.length+value.length);if(joined.length>2097152)throw Error('Unexpected binary stream. Check the selected binmode.');joined.set(this.buffer);joined.set(value,this.buffer.length);this.buffer=joined;this.flush();}}catch(e){this.fail(e);}finally{reader.releaseLock();if(!this.closed)this.fail(Error('Binary device disconnected.'));}}
 flush(){const w=this.waiter;if(w&&this.buffer.length>=w.count){clearTimeout(w.timer);this.waiter=null;const value=this.buffer.slice(0,w.count);this.buffer=this.buffer.slice(w.count);w.resolve(value);}}
 fail(error){this.failure=error;if(this.waiter){clearTimeout(this.waiter.timer);this.waiter.reject(error);this.waiter=null;}}
 readExact(count,timeout=5000){if(this.closed)return Promise.reject(Error('Binary port is closed.'));if(this.failure)return Promise.reject(this.failure);if(this.waiter)return Promise.reject(Error('A binary read is already pending.'));return new Promise((resolve,reject)=>{this.waiter={count,resolve,reject,timer:setTimeout(()=>{this.waiter=null;reject(Error(`Capture timed out after ${(timeout/1000).toFixed(1)} s. Check binmode, trigger and wiring.`));},timeout)};this.flush();});}
 async write(bytes){if(this.closed)throw Error('Binary port is closed.');await this.writer.write(bytes);}
 async close(){if(this.closed)return;this.closed=true;this.fail(Error('Capture cancelled.'));await this.reader.cancel().catch(()=>{});await this.readTask;await this.writer.close().catch(()=>{});this.writer.releaseLock();await this.port.setSignals({dataTerminalReady:false}).catch(()=>{});await this.port.close().catch(()=>{});}
}
export async function identifySump(port){
 await port.write(Uint8Array.of(0,0,0,0,0,2));
 const id=new TextDecoder().decode(await port.readExact(4));
 if(id!=='1ALS')throw Error('Not a SUMP analyzer. Select SUMP logic analyzer in the terminal binmode menu.');
 await port.write(Uint8Array.of(4));const meta={};
 for(let entries=0;entries<64;entries++){
  const tag=(await port.readExact(1))[0];if(tag===0){if(!(meta.maxRate>0)||!(meta.memory>=4)||meta.channels!==8)throw Error('Unsupported or incomplete SUMP metadata; expected 8 channels.');return meta;}
  let value;
  if(tag<0x20){const chars=[];for(let i=0;i<256;i++){const c=(await port.readExact(1))[0];if(c===0)break;chars.push(c);if(i===255)throw Error('Invalid SUMP metadata string.');}value=new TextDecoder().decode(Uint8Array.from(chars));}
  else if(tag<0x40){const bytes=await port.readExact(4);value=new DataView(bytes.buffer).getUint32(0,false);}
  else if(tag<0x60)value=(await port.readExact(1))[0];
  else throw Error('Unsupported SUMP metadata tag.');
  const key={1:'name',2:'implementation',3:'cpu',0x21:'memory',0x23:'maxRate',0x40:'channels',0x41:'protocol'}[tag];if(key)meta[key]=value;
 }
 throw Error('Oversized SUMP metadata.');
}
export function chronologicalSamples(wire){return Uint8Array.from(wire).reverse();}
export function captureCSV(capture){
 if(capture.kind==='logic')return 'time_s,'+Array.from({length:8},(_,i)=>'IO'+i).join(',')+'\n'+Array.from(capture.samples,(byte,i)=>[i/capture.rate,...Array.from({length:8},(_,pin)=>(byte>>pin)&1)].join(',')).join('\n');
 return 'time_s,'+Array.from({length:8},(_,i)=>`IO${i}_V`).join(',')+'\n'+capture.points.map(p=>[p.t,...p.adc.map(mv=>mv/1000)].join(',')).join('\n');
}
export function captureVCD(capture){if(capture.kind!=='logic')throw Error('VCD requires a digital capture.');const ids='abcdefgh';let s='$timescale 1ns $end\n$scope module buspirate $end\n';for(let i=0;i<8;i++)s+=`$var wire 1 ${ids[i]} IO${i} $end\n`;s+='$upscope $end\n$enddefinitions $end\n';let last=-1;for(let i=0;i<capture.samples.length;i++){const b=capture.samples[i];if(b===last)continue;s+=`#${Math.round(i/capture.rate*1e9)}\n`;for(let p=0;p<8;p++)if(last<0||((last^b)&(1<<p)))s+=`${(b>>p)&1}${ids[p]}\n`;last=b;}s+=`#${Math.round(capture.samples.length/capture.rate*1e9)}\n`;return s;}
