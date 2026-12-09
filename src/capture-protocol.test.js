import {test} from 'node:test';
import assert from 'node:assert/strict';
import {longCommand,logicTiming,logicConfiguration,BinaryPort,identifySump,chronologicalSamples,captureCSV,captureVCD} from './capture-protocol.js';
test('SUMP long command is little endian',()=>assert.deepEqual([...longCommand(0x80,0x12345678)],[0x80,0x78,0x56,0x34,0x12]));
test('timing follows 100 MHz wire divider and RP2040 PIO quantization',()=>{
 assert.equal(logicTiming(1000000,62500000).actualRate,1000000);
 assert.equal(logicTiming(10000000,62500000).actualRate,62500000/6);
 assert.equal(logicTiming(50000000,62500000).actualRate,62500000);
 assert.throws(()=>logicTiming(70000000,62500000));assert.throws(()=>logicTiming(1,62500000));assert.throws(()=>logicTiming(NaN,62500000));
});
function commands(config){const bytes=config.bytes,commands=[];let i=0;while(i<bytes.length){const opcode=bytes[i++];const value=opcode&0x80?new DataView(bytes.buffer).getUint32(i,true):null;if(value!==null)i+=4;commands.push([opcode,value]);}return commands;}
test('capture config enables only 8-bit group and full post-trigger sample count',()=>{
 const cfg=logicConfiguration({rate:1e6,count:4096},62500000),cmd=commands(cfg);
 assert.ok(cmd.some(([c,v])=>c===0x82&&v===0x38));assert.ok(cmd.some(([c,v])=>c===0x81&&v===0x03ff03ff));assert.equal(cmd.at(-1)[0],1);assert.equal(cfg.count,4096);
 assert.throws(()=>logicConfiguration({rate:1e6,count:4097},62500000));assert.throws(()=>logicConfiguration({rate:1e6,count:262144},62500000));
});
test('rising and falling triggers use opposite stage values on selected pin',()=>{
 for(const [trigger,first,last] of [['rising',0,8],['falling',8,0]]){const cmd=commands(logicConfiguration({rate:1e6,count:1024,trigger,pin:3},62500000));assert.ok(cmd.some(([c,v])=>c===0xc0&&v===8));assert.ok(cmd.some(([c,v])=>c===0xc1&&v===first));assert.ok(cmd.some(([c,v])=>c===0xc4&&v===8));assert.ok(cmd.some(([c,v])=>c===0xc5&&v===last));}
});
function fakePort(){let controller;const events=[];return {events,readable:new ReadableStream({start(c){controller=c;}}),writable:new WritableStream({write(value){events.push([...value]);}}),send:bytes=>controller.enqueue(Uint8Array.from(bytes)),open:async()=>events.push('open'),setSignals:async signals=>events.push(signals.dataTerminalReady?'DTR on':'DTR off'),close:async()=>events.push('close')};}
test('binary transport reassembles chunks, retains surplus bytes and rejects concurrent reads',async()=>{
 const p=fakePort(),link=new BinaryPort();await link.open(p);assert.deepEqual(p.events,['open','DTR on']);const read=link.readExact(4);await assert.rejects(link.readExact(1),/pending/);p.send([1,2]);p.send([3,4,5]);assert.deepEqual([...await read],[1,2,3,4]);assert.deepEqual([...await link.readExact(1)],[5]);await link.close();assert.ok(p.events.includes('DTR off'));
});
test('binary read timeout and cancellation reject instead of hanging',async()=>{
 const p=fakePort(),link=new BinaryPort();await link.open(p);await assert.rejects(link.readExact(1,10),/timed out/);const pending=assert.rejects(link.readExact(10),/cancelled/);await link.close();await pending;
});
test('SUMP ID and big-endian metadata parse across packet boundaries',async()=>{
 const p=fakePort(),link=new BinaryPort();await link.open(p);const identify=identifySump(link);
 const meta=[...new TextEncoder().encode('1ALS'),1,...new TextEncoder().encode('Bus Pirate 5'),0,0x21,0,2,0,0,0x23,3,0xb9,0xac,0xa0,0x40,8,0x41,2,0];
 p.send(meta.slice(0,7));p.send(meta.slice(7));const m=await identify;assert.equal(m.name,'Bus Pirate 5');assert.equal(m.memory,131072);assert.equal(m.maxRate,62500000);assert.equal(m.channels,8);await link.close();
});
test('SUMP rejects an unexpected ID',async()=>{const p=fakePort(),link=new BinaryPort();await link.open(p);const identify=identifySump(link);p.send([0,1,2,3]);await assert.rejects(identify,/Not a SUMP/);await link.close();});
test('wire samples become chronological CSV and transition-based VCD',()=>{
 const c={kind:'logic',samples:chronologicalSamples([3,1,0]),rate:1e6};assert.deepEqual([...c.samples],[0,1,3]);assert.match(captureCSV(c),/0.000001,1,0,0/);const vcd=captureVCD(c);assert.match(vcd,/#1000\n1a/);assert.match(vcd,/#2000\n1b/);assert.match(vcd,/#3000\n$/);
 const csv=captureCSV({kind:'scope',points:[{t:.125,adc:[3300,1000,0,0,0,0,0,0]}]});assert.match(csv,/0.125,3.3,1,0/);
});
