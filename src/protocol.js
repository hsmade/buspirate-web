export function bytes(value) {
  const tokens = value.trim().split(/[\s,]+/).filter(Boolean);
  return tokens.map(t => { if (!/^(0x[\da-f]+|0b[01]+|\d+)$/i.test(t)) throw Error(`Invalid byte: ${t}. Use 0xFF, 0b1010 or decimal.`); const n=Number(t); if(n<0||n>255) throw Error(`Byte out of range: ${t}`); return `0x${n.toString(16).padStart(2,'0')}`; });
}
export function transaction({mode,address,data,count,read}) {
  const n=Number(count); if(!Number.isInteger(n)||n<1||n>255) throw Error('Read length must be 1–255 bytes.');
  const values=bytes(data);
  if(mode==='I2C') { const a=Number(address); if(!Number.isInteger(a)||a<0x08||a>0x77) throw Error('Use a 7-bit I²C address between 0x08 and 0x77.'); const w=`0x${(a<<1).toString(16)}`,r=`0x${((a<<1)|1).toString(16)}`; return read ? (values.length?`[ ${w} ${values.join(' ')} [ ${r} r:${n} ]`:`[ ${r} r:${n} ]`) : `[ ${w} ${values.join(' ')} ]`; }
  return `[ ${values.join(' ')}${read?` r:${n}`:''} ]`;
}
// Stateful ANSI cleaner: incomplete escape sequences may span USB packets.
export class TerminalText {
  pending='';
  push(chunk) { let s=this.pending+chunk; this.pending=''; s=s.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g,''); s=s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,''); const i=s.lastIndexOf('\x1b'); if(i>=0){this.pending=s.slice(i);s=s.slice(0,i);} return s.replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''); }
}
export class SerialConnection {
  constructor(onText,onClose) { this.onText=onText;this.onClose=onClose;this.port=null;this.reader=null;this.writer=null;this.closing=false; }
  async connect() { if(this.port) return; if(!navigator.serial) throw Error('Web Serial is unavailable. Open in desktop Chrome or Edge using a secure context.'); const port=await navigator.serial.requestPort(); await port.open({baudRate:115200});try{await port.setSignals({dataTerminalReady:true});}catch(e){await port.close().catch(()=>{});throw e;}this.port=port;this.closing=false; this.writer=port.writable.getWriter();this.readTask=this.read(); }
  async read() { const decoder=new TextDecoder();try { this.reader=this.port.readable.getReader();while(!this.closing){const {value,done}=await this.reader.read();if(done)break;this.onText(decoder.decode(value,{stream:true}));}}catch(e){if(!this.closing)this.onText(`\nConnection error: ${e.message}\n`);}finally{this.reader?.releaseLock();this.reader=null;if(!this.closing) await this.disconnect();} }
  async write(text) { if(!this.writer||this.closing)throw Error('Connect to your Bus Pirate first.');await this.writer.write(new TextEncoder().encode(text)); }
  async disconnect() { if(this.closing)return;this.closing=true;try{await this.reader?.cancel();if(this.writer){await this.writer.close().catch(()=>{});this.writer.releaseLock();this.writer=null;}await this.port?.close();}finally{this.port=null;this.onClose();} }
}
