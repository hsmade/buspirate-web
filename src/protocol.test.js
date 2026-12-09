import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bytes,transaction,TerminalText,SerialConnection} from './protocol.js';
test('bytes reject malformed and out-of-range values',()=>{assert.deepEqual(bytes('0xff, 42 0b10'),['0xff','0x2a','0x02']);for(const x of ['256','-1','ff','0xZZ','1e2'])assert.throws(()=>bytes(x));});
test('I2C register read uses shifted address and repeated start',()=>assert.equal(transaction({mode:'I2C',address:'0x50',data:'0',count:8,read:true}),'[ 0xa0 0x00 [ 0xa1 r:8 ]'));
test('I2C direct read and writes use correct address direction',()=>{assert.equal(transaction({mode:'I2C',address:'0x50',data:'',count:1,read:true}),'[ 0xa1 r:1 ]');assert.equal(transaction({mode:'I2C',address:'0x50',data:'1',count:1,read:false}),'[ 0xa0 0x01 ]');});
test('reserved addresses and invalid read lengths are rejected',()=>{for(const address of ['0','0x78','bad'])assert.throws(()=>transaction({mode:'I2C',address,data:'',count:1,read:true}));for(const count of [0,256,1.5])assert.throws(()=>transaction({mode:'SPI',data:'0',count,read:true}));});
test('ANSI sequences split across serial packets are stripped',()=>{const t=new TerminalText();assert.equal(t.push('Hi\x1b[3'),'Hi');assert.equal(t.push('2mZ>\x1b[0m'),'Z>');});
test('serial rejects writes while disconnected',async()=>{const s=new SerialConnection(()=>{},()=>{});await assert.rejects(s.write('W 5\r'),/Connect/);});
