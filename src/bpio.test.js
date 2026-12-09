import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Builder,ByteBuffer} from 'flatbuffers';
import {encodeCOBS,decodeCOBS,statusRequest,parseStatus,StatusMonitor} from './bpio.js';
test('COBS round trips zero and 254 byte boundaries',()=>{for(const n of [0,1,253,254,255,512])for(const fill of [0,9]){const data=new Uint8Array(n).fill(fill),encoded=encodeCOBS(data);assert.equal(encoded.at(-1),0);assert.deepEqual(decodeCOBS(encoded.slice(0,-1)),data);}assert.throws(()=>decodeCOBS(Uint8Array.of(5,1)));});
test('status request is read-only version 2 status union',()=>{const bb=new ByteBuffer(decodeCOBS(statusRequest().slice(0,-1)));const root=bb.readInt32(0);assert.equal(bb.readUint8(root+bb.__offset(root,4)),2);assert.equal(bb.readUint8(root+bb.__offset(root,8)),1);assert.ok(bb.__offset(root,10));});
function fixture(){const b=new Builder(1024),mode=b.createString('I2C'),labels=['ON','SDA','SCL','','','','','','','GND'].map(x=>b.createString(x));b.startVector(4,labels.length,4);for(let i=labels.length-1;i>=0;i--)b.addOffset(labels[i]);const ls=b.endVector();b.startVector(4,8,4);for(let i=7;i>=0;i--)b.addInt32(3300+i);const adc=b.endVector();b.startObject(29);b.addFieldInt8(1,2,0);b.addFieldOffset(10,mode,0);b.addFieldOffset(11,ls,0);b.addFieldOffset(23,adc,0);b.addFieldInt8(24,128,0);b.addFieldInt8(25,1,0);b.addFieldInt32(19,3300,0);b.addFieldInt8(16,1,0);const status=b.endObject();b.startObject(3);b.addFieldInt8(1,1,0);b.addFieldOffset(2,status,0);const root=b.endObject();b.finish(root);return b.asUint8Array();}
test('status fixture decodes schema field indices and pin mapping',()=>{const s=parseStatus(fixture());assert.equal(s.mode,'I2C');assert.equal(s.adc[7],3307);assert.equal(s.labels[1],'SDA');assert.equal(s.direction,128);assert.equal(s.value,1);assert.equal(s.mv,3300);assert.equal(s.psu,true);});
test('malformed binary payload rejected',()=>{assert.throws(()=>parseStatus(Uint8Array.of(255,255,255,255)));});
test('polling does not overlap requests and pauses on timeout',async()=>{const states=[],m=new StatusMonitor(()=>{},s=>states.push(s));let writes=0;m.connected=true;m.writer={write:async()=>writes++};await m.tick();await m.tick();assert.equal(writes,1);m.sentAt=Date.now()-6000;await m.tick();assert.equal(m.paused,true);assert.match(states[0],/No BPIO2 status reply/);});

function mockPort(){
 const events=[];let controller;
 const readable=new ReadableStream({start(c){controller=c;}});
 const writable=new WritableStream({write(){events.push('write');}});
 return {events,readable,writable,controller,open:async()=>events.push('open'),setSignals:async signals=>events.push(signals.dataTerminalReady?'dtr:on':'dtr:off'),close:async()=>events.push('close')};
}
async function withNavigator(port,fn){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{requestPort:async()=>port}}});
 try{await fn();}finally{if(previous)Object.defineProperty(globalThis,'navigator',previous);else delete globalThis.navigator;}
}
test('DTR is asserted before status request; reconnect restarts timed-out polling',async()=>{
 const port=mockPort(),states=[],m=new StatusMonitor(()=>{},s=>states.push(s));
 await withNavigator(port,async()=>{
  m.paused=true;await m.connect();
  assert.deepEqual(port.events.slice(0,3),['open','dtr:on','write']);assert.equal(m.paused,false);
  m.sentAt=Date.now()-6000;await m.tick();assert.equal(m.paused,true);
  await m.disconnect();assert.ok(port.events.includes('dtr:off'));
 });
 const next=mockPort();await withNavigator(next,async()=>{await m.connect();assert.equal(m.paused,false);assert.equal(next.events.filter(x=>x==='write').length,1);await m.disconnect();});
});
test('retry resends expired status request and handles fragmented reply',async()=>{
 const port=mockPort(),seen=[],m=new StatusMonitor(s=>seen.push(s),()=>{});
 await withNavigator(port,async()=>{
  await m.connect();m.sentAt=Date.now()-6000;await m.tick();m.retry();
  assert.equal(m.paused,false);assert.equal(port.events.filter(x=>x==='write').length,2);
  const frame=encodeCOBS(fixture());port.controller.enqueue(frame.slice(0,9));port.controller.enqueue(frame.slice(9));
  await new Promise(resolve=>setTimeout(resolve,0));assert.equal(seen.length,1);assert.equal(m.awaiting,false);
  await m.tick();assert.equal(port.events.filter(x=>x==='write').length,3);await m.disconnect();
 });
});
test('monitor rejects terminal port before opening it',async()=>{
 const port=mockPort(),m=new StatusMonitor(()=>{},()=>{});
 await withNavigator(port,async()=>{await assert.rejects(m.connect(port),/second/);assert.deepEqual(port.events,[]);});
});
test('DTR setup failure releases the selected port',async()=>{
 const port=mockPort();port.setSignals=async()=>{throw Error('USB failure');};const m=new StatusMonitor(()=>{},()=>{});
 await withNavigator(port,async()=>{await assert.rejects(m.connect(),/DTR/);assert.equal(m.connected,false);assert.ok(port.events.includes('close'));});
});

test('terminal and binary port stay open independently',async()=>{
 const {SerialConnection}=await import('./protocol.js');
 const terminal=mockPort(),binary=mockPort();let choice=terminal;
 await withNavigator(terminal,async()=>{
  navigator.serial.requestPort=async()=>choice;
  const t=new SerialConnection(()=>{},()=>{}),m=new StatusMonitor(()=>{},()=>{});
  await t.connect();choice=binary;await m.connect(t.port);
  await t.write('i\r');assert.equal(terminal.writable.locked,true);assert.equal(binary.writable.locked,true);
  assert.equal(terminal.events.includes('close'),false);assert.equal(binary.events.includes('close'),false);
  await m.disconnect();assert.equal(terminal.events.includes('close'),false);await t.disconnect();
 });
});
