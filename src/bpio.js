import {Builder} from 'flatbuffers';
// Schema: bpio.fbs in the official BusPirate5-firmware repository.
export function encodeCOBS(bytes){const out=[0];let start=0,code=1;for(const byte of bytes){if(byte===0){out[start]=code;start=out.length;out.push(0);code=1;}else{out.push(byte);if(++code===255){out[start]=code;start=out.length;out.push(0);code=1;}}}out[start]=code;out.push(0);return Uint8Array.from(out);}
export function decodeCOBS(input){const out=[];for(let i=0;i<input.length;){const code=input[i++];if(!code||i+code-1>input.length)throw Error('Malformed COBS frame');for(let j=1;j<code;j++)out.push(input[i++]);if(code<255&&i<input.length)out.push(0);}return Uint8Array.from(out);}
export function statusRequest(){const b=new Builder(128);b.startObject(1);const status=b.endObject();b.startObject(4);b.addFieldInt8(0,2,0);b.addFieldInt8(2,1,0);b.addFieldOffset(3,status,0);const packet=b.endObject();b.finish(packet);return encodeCOBS(b.asUint8Array());}
export function parseStatus(bytes){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),utf=new TextDecoder();
 const check=(p,n)=>{if(!Number.isInteger(p)||p<0||p+n>d.byteLength)throw Error('Invalid BPIO2 buffer');};
 const u8=p=>{check(p,1);return d.getUint8(p);},u16=p=>{check(p,2);return d.getUint16(p,true);},u32=p=>{check(p,4);return d.getUint32(p,true);},i32=p=>{check(p,4);return d.getInt32(p,true);};
 function field(t,i){const v=t-i32(t),len=u16(v);return 4+i*2<len?u16(v+4+i*2):0;}
 function loc(t,i){const f=field(t,i);return f?t+f:0;}
 function indirect(p){return p+u32(p);}
 function string(p){const v=indirect(p),n=u32(v);check(v+4,n);return utf.decode(bytes.subarray(v+4,v+4+n));}
 function str(t,i){const p=loc(t,i);return p?string(p):'';}
 function num(t,i,wide=false){const p=loc(t,i);return p?(wide?u32(p):u8(p)):0;}
 function vector(t,i,strings=false){const p=loc(t,i);if(!p)return [];const v=indirect(p),n=u32(v);if(n>512)throw Error('Oversized BPIO2 vector');check(v+4,n*4);return Array.from({length:n},(_,j)=>strings?string(v+4+j*4):u32(v+4+j*4));}
 const root=u32(0),err=str(root,0);if(err)throw Error(err);if(num(root,1)!==1)return null;const p=loc(root,2);if(!p)throw Error('Missing status payload');const t=indirect(p),error=str(t,0);if(error)throw Error(error);if(num(t,1)!==2)throw Error('Unsupported BPIO version');
 const adc=vector(t,23);if(adc.length!==8)throw Error('Status response has no eight-pin ADC data');
 return {mode:str(t,10),labels:vector(t,11,true),adc,direction:num(t,24),value:num(t,25),psu:!!num(t,16),setMv:num(t,17,true),setMa:num(t,18,true),mv:num(t,19,true),ma:num(t,20,true),fuse:!!num(t,21),pullups:!!num(t,22),hardware:`${num(t,3)} rev ${num(t,4)}`,time:Date.now()};
}
export class StatusMonitor {
 constructor(onStatus,onState){this.onStatus=onStatus;this.onState=onState;this.frame=[];this.connected=false;this.paused=false;this.awaiting=false;this.rxBytes=0;this.rxFrames=0;}
 async connect(excluded,selectedPort=null){
  if(this.connected) return;
  const port=selectedPort||await navigator.serial.requestPort();
  if(port===excluded)throw Error('Select the second (binary) CDC port, not the terminal port.');
  await port.open({baudRate:115200});
  // TinyUSB uses DTR to determine whether the host is connected.
  try { await port.setSignals({dataTerminalReady:true}); }
  catch(e){await port.close().catch(()=>{});throw Error(`Could not assert USB DTR: ${e.message}`);}
  this.port=port;this.writer=port.writable.getWriter();this.reader=port.readable.getReader();
  this.connected=true;this.paused=false;this.awaiting=false;this.frame=[];this.rxBytes=0;this.rxFrames=0;
  this.onState('connected');this.readTask=this.read();this.timer=setInterval(()=>this.tick(),1000);await this.tick();
 }
 setRate(hz){
  if(!Number.isFinite(hz)||hz<1||hz>50)throw Error('BPIO2 polling rate must be 1–50 samples/s.');
  clearInterval(this.timer);if(this.connected)this.timer=setInterval(()=>this.tick(),1000/hz);
 }
 retry(){
  if(!this.connected)return;
  // An expired request may have been discarded before BPIO2 was selected.
  // Status replies have no IDs and are read-only; a late reply is still a valid sample.
  if(this.awaiting&&Date.now()-this.sentAt>5000){this.awaiting=false;this.frame=[];}
  this.paused=false;this.onState('connected');
  if(!this.awaiting)this.tick();
 }
 async tick(){
  if(!this.connected||this.paused)return;
  if(this.awaiting){
   if(Date.now()-this.sentAt>5000){
    this.paused=true;
    const detail=this.rxBytes===0?'No bytes received.':`${this.rxBytes} bytes received, ${this.rxFrames} complete frames.`;
    this.onState(`No BPIO2 status reply within 5 seconds. ${detail} Both ports can stay open. In the terminal, select BPIO2 in binmode and finish all configuration prompts until the normal bus prompt returns. Check that the selected binary port belongs to the same board. Then retry, or disconnect/reconnect the monitor. Firmware must support BPIO2.`);
   }
   return;
  }
  this.awaiting=true;this.sentAt=Date.now();
  try{await this.writer.write(statusRequest());}
  catch(e){this.onState(e.message);await this.disconnect();}
 }
 async read(){
  const reader=this.reader;
  try{while(this.connected){
   const {value,done}=await reader.read();if(done)break;
   this.rxBytes+=value.length;
   for(const byte of value){
    if(byte===0){
     if(this.frame.length){
      const frame=Uint8Array.from(this.frame);this.frame=[];this.rxFrames++;
      const status=parseStatus(decodeCOBS(frame));
      if(status){this.awaiting=false;this.onStatus(status);}
     }
    }else{this.frame.push(byte);if(this.frame.length>65536)throw Error('Invalid binary stream; confirm BPIO2 mode');}
   }
  }}catch(e){this.onState(e.message);}
  finally{reader.releaseLock();if(this.reader===reader)this.reader=null;if(this.connected)await this.disconnect();}
 }
 async disconnect(){
  this.connected=false;clearInterval(this.timer);this.awaiting=false;
  try{
   await this.reader?.cancel();
   if(this.writer){await this.writer.close().catch(()=>{});this.writer.releaseLock();this.writer=null;}
   if(this.port){await this.port.setSignals({dataTerminalReady:false}).catch(()=>{});await this.port.close();}
  }finally{this.port=null;this.onState('disconnected');}
 }
}
