<script setup>
import {ref,shallowRef,computed,watch,onBeforeUnmount} from 'vue';
import {Play,Square,Cable,Download,SlidersHorizontal} from 'lucide-vue-next';
import {StatusMonitor} from './bpio.js';
import {BinaryPort,identifySump,logicConfiguration,chronologicalSamples,captureCSV,captureVCD} from './capture-protocol.js';
import WaveformView from './WaveformView.vue';
const props=defineProps({kind:String,active:Boolean,terminalPort:Object,terminalConnected:Boolean,preparePort:Function});
const emit=defineEmits(['owned','status','setup']);
const connected=ref(false),connecting=ref(false),running=ref(false),error=ref(''),state=ref('Disconnected'),metadata=ref(null),rate=ref(1000000),depth=ref(4096),trigger=ref('none'),triggerPin=ref(0),timeout=ref(30),scopeRate=ref(10),duration=ref(10),channel=ref(0),voltsDiv=ref(1),offset=ref(2.5),zoom=ref(1),position=ref(0),channels=ref([0,1,2,3,4,5,6,7]),scopeCapture=shallowRef(null),logicCapture=shallowRef(null);
let transport=null,scope=null,scopePoints=[],startTime=0,stopTimer=null,session=0,closing=null;
const capture=computed(()=>props.kind==='scope'?scopeCapture.value:logicCapture.value);
const samples=computed(()=>capture.value?.kind==='logic'?capture.value.samples.length:capture.value?.points.length||0);
const effective=computed(()=>{const c=scopeCapture.value;if(!c||c.points.length<2)return 0;const p=c.points;return (p.length-1)/(p.at(-1).t-p[0].t);});
const timing=computed(()=>{try{if(!metadata.value)return null;return logicConfiguration({rate:Number(rate.value),count:Number(depth.value),trigger:trigger.value,pin:Number(triggerPin.value)},metadata.value.maxRate,metadata.value.memory);}catch(e){return {error:e.message};}});
const validScope=computed(()=>Number.isFinite(Number(scopeRate.value))&&scopeRate.value>=1&&scopeRate.value<=50&&Number.isFinite(Number(duration.value))&&duration.value>=1&&duration.value<=600);
function number(n){return n>=1e6?(n/1e6).toFixed(3)+' MHz':n>=1000?(n/1000).toFixed(3)+' kHz':n.toFixed(2)+' Hz';}
function record(s){emit('status',s);if(!running.value)return;scopePoints.push({t:(performance.now()-startTime)/1000,adc:[...s.adc]});if(scopePoints.length>10000)scopePoints.shift();scopeCapture.value={kind:'scope',points:[...scopePoints],requestedRate:Number(scopeRate.value),timestampSource:'host response arrival',startedAt:scopeCapture.value?.startedAt||new Date().toISOString()};}
async function connect(){
 if(connecting.value||connected.value)return;connecting.value=true;error.value='';if(closing)await closing;const token=++session;const kind=props.kind;emit('owned',true);
 try{
  const selected=await props.preparePort();if(token!==session||!props.active){emit('owned',false);return;}
  const port=selected||await navigator.serial.requestPort();if(port===props.terminalPort)throw Error('Choose the binary CDC port, not the terminal.');
  emit('owned',true);state.value='Connecting';
  if(kind==='logic'){
   const link=new BinaryPort();transport=link;await link.open(port);
   if(token!==session||!props.active){await link.close();return;}
   state.value='Identifying SUMP';metadata.value=await identifySump(link);
  }else{
   scope=new StatusMonitor(record,s=>{if(s!=='connected'&&s!=='disconnected'){error.value=s;stop();}if(s==='disconnected'){connected.value=false;emit('owned',false);}});
   await scope.connect(props.terminalPort,port);
  }
  if(token!==session||!props.active){await disconnect();return;}
  connected.value=true;state.value='Ready';
 }catch(e){error.value=e.message;await disconnect();}
 finally{connecting.value=false;}
}
function stop(){running.value=false;clearTimeout(stopTimer);if(scope?.connected)scope.setRate(1);state.value=connected.value?'Stopped':'Disconnected';}
async function disconnect(){
 if(closing)return closing;
 ++session;stop();
 const link=transport,monitor=scope;transport=null;scope=null;connected.value=false;
 const task=(async()=>{if(link)await link.close();if(monitor)await monitor.disconnect();})();
 closing=task;
 try{await task;}finally{state.value='Disconnected';emit('owned',false);closing=null;}
}

async function start(){
 error.value='';zoom.value=1;position.value=0;
 if(props.kind==='scope'){
  if(!validScope.value){error.value='Choose 1–50 samples/s and a duration of 1–600 seconds.';return;}
  scopePoints=[];scopeCapture.value=null;startTime=performance.now();running.value=true;state.value='Recording voltage snapshots';scope.setRate(Number(scopeRate.value));scope.retry();stopTimer=setTimeout(stop,Number(duration.value)*1000);return;
 }
 const cfg=timing.value;
 if(!cfg||cfg.error){error.value=cfg?.error||'Connect and identify the SUMP device first.';return;}
 if(!Number.isFinite(Number(timeout.value))||timeout.value<1||timeout.value>120){error.value='Trigger timeout must be 1–120 seconds.';return;}
 running.value=true;state.value=trigger.value==='none'?'Sampling / receiving':'Armed / waiting for trigger';
 const link=transport,token=session;
 try{
  // Register the read before arming so immediate captures cannot be missed.
  const read=link.readExact(cfg.count,Number(timeout.value)*1000+cfg.count/cfg.actualRate*1000);
  const write=link.write(cfg.bytes);
  const [wire]=await Promise.all([read,write]);
  if(token!==session)return;
  logicCapture.value={kind:'logic',samples:chronologicalSamples(wire),rate:cfg.actualRate,requestedRate:Number(rate.value),trigger:cfg.trigger,triggerPin:cfg.pin,startedAt:new Date().toISOString(),device:metadata.value};state.value='Capture complete';
 }catch(e){if(token===session){error.value=e.message;await disconnect();}}
 finally{if(token===session)running.value=false;}
}
async function cancel(){if(props.kind==='logic')await disconnect();else stop();}
function exportFile(type){const c=capture.value;if(!c)return;const text=type==='vcd'?captureVCD(c):type==='csv'?captureCSV(c):JSON.stringify({...c,samples:c.samples?Array.from(c.samples):undefined},null,2);const url=URL.createObjectURL(new Blob([text],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download=`buspirate-${c.kind}.${type}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function toggleChannel(i){channels.value=channels.value.includes(i)?channels.value.filter(p=>p!==i):[...channels.value,i];}
watch(()=>[props.active,props.kind],async([active],[wasActive])=>{if(!active||wasActive)await disconnect();});
onBeforeUnmount(()=>disconnect());
</script>
<template><section class="capture-view"><div class="capture-connect panel"><div><span class="mini-tag">{{kind==='logic'?'SUMP · HARDWARE-TIMED':'BPIO2 · VOLTAGE SNAPSHOTS'}}</span><h2>{{kind==='logic'?'Eight channels. One timeline.':'Watch voltages change over time.'}}</h2><p v-if="kind==='logic'">Select <b>SUMP logic analyzer</b> using the terminal’s binmode menu, then connect the second port. The pin monitor releases that port automatically. All captured samples follow the trigger.</p><p v-else>Select <b>BPIO2 flatbuffer interface</b>. This scope records ADC snapshots over USB, with configurable polling and actual host timestamps. It is intended for slow signals; it does not stream the native 500 ksample/s scope buffer.</p><p v-if="kind==='logic'" class="capture-power">Firmware behavior: opening SUMP while in HiZ (or without a terminal connection) enables a 3.3 V supply. Check the target wiring and reference before connecting.</p></div><div class="capture-connection-actions"><button class="secondary" :disabled="!terminalConnected||connecting||running" @click="disconnect().then(()=>$emit('setup'))">Set binary interface…</button><button class="primary" :disabled="connecting" @click="connected?disconnect():connect()"><Cable :size="16"/>{{connecting?'Connecting…':connected?'Disconnect capture port':'Connect capture port'}}</button></div></div>
<div v-if="error" class="alert" role="alert">{{error}}</div>
<section class="panel capture-controls"><div class="capture-state"><h3><SlidersHorizontal :size="17"/>Capture settings</h3><span :class="['mini-tag',{recording:running}]">{{state}}</span></div><fieldset :disabled="running||connecting"><div v-if="kind==='logic'" class="capture-fields"><label>Requested sample rate (Hz)<input v-model.number="rate" type="number" min="1" :max="metadata?.maxRate||100000000" step="1"></label><label>Samples<select v-model.number="depth"><option v-for="n in [1024,4096,16384,65536,131072].filter(n=>!metadata||n<=metadata.memory)" :value="n">{{n.toLocaleString()}}</option></select></label><label>Trigger<select v-model="trigger"><option value="none">Immediate</option><option value="rising">Rising edge</option><option value="falling">Falling edge</option><option value="high">High level</option><option value="low">Low level</option></select></label><label v-if="trigger!=='none'">Trigger channel<select v-model.number="triggerPin"><option v-for="n in 8" :value="n-1">IO{{n-1}}</option></select></label><label>Trigger wait timeout (s)<input v-model.number="timeout" type="number" min="1" max="120"></label></div><div v-else class="capture-fields"><label>Requested polling rate (samples/s)<input v-model.number="scopeRate" type="number" min="1" max="50"></label><label>Record duration (seconds)<input v-model.number="duration" type="number" min="1" max="600"></label></div></fieldset>
<div v-if="kind==='logic'&&metadata" class="capture-details">{{metadata.name}} · {{metadata.channels}} channels · {{(metadata.memory/1024).toFixed(0)}} Ki samples · Hardware ceiling {{number(metadata.maxRate)}}<br><span v-if="timing?.error" role="alert">{{timing.error}}</span><span v-else-if="timing">Calculated sampling rate {{number(timing.actualRate)}} · Window {{(timing.count/timing.actualRate*1000).toFixed(3)}} ms. Rates account for this firmware’s divider quantization; they are not frequency measurements.</span></div><p v-if="kind==='scope'" class="capture-details">Effective recorded rate: <b>{{effective.toFixed(2)}} samples/s</b>. USB latency makes timing irregular. Lower the rate for less bus overhead. Recording retains the latest 10,000 snapshots; the pin monitor receives these same readings.</p><div class="actions"><button class="primary" :disabled="!connected||running||connecting||(kind==='logic'&&(!timing||timing.error))||(kind==='scope'&&!validScope)" @click="start"><Play :size="15"/>{{kind==='logic'?'Capture':'Record'}}</button><button class="secondary" :disabled="!running" @click="cancel"><Square :size="14"/>{{kind==='logic'?'Cancel & release port':'Stop'}}</button><button class="secondary" :disabled="!samples" @click="exportFile('csv')"><Download :size="14"/>CSV</button><button v-if="kind==='logic'" class="secondary" :disabled="!samples" @click="exportFile('vcd')">VCD</button><button class="secondary" :disabled="!samples" @click="exportFile('json')">JSON + settings</button></div></section>
<WaveformView :capture="capture" :channel="Number(channel)" :zoom="Number(zoom)" :position="Number(position)" :volts-div="Number(voltsDiv)||1" :offset="Number(offset)||0" :channels="channels"/>
<section class="panel capture-display"><div class="capture-state"><h3>Display & measurements</h3><span>{{samples.toLocaleString()}} {{kind==='logic'?'samples':'snapshots'}}</span></div><div v-if="kind==='logic'" class="channel-buttons"><button v-for="i in 8" :class="{selected:channels.includes(i-1)}" :aria-pressed="channels.includes(i-1)" @click="toggleChannel(i-1)">IO{{i-1}}</button></div><div class="capture-fields"><label v-if="kind==='scope'">Trace<select v-model.number="channel"><option v-for="i in 8" :value="i-1">IO{{i-1}}</option></select></label><label v-if="kind==='scope'">Voltage scale (V/div)<select v-model.number="voltsDiv"><option v-for="v in [.05,.1,.2,.5,1,2]" :value="v">{{v}}</option></select></label><label v-if="kind==='scope'">Center voltage (V)<input v-model.number="offset" type="number" min="-10" max="10" step="0.1"></label><label>Zoom · {{zoom}}×<input v-model.number="zoom" type="range" min="1" max="64" step="1"></label><label>Pan · {{position}}%<input v-model.number="position" type="range" min="0" max="100" step="1"></label></div><p class="capture-details">{{kind==='logic'?'IO0–IO7 are acquired together. USB bytes arrive newest first and are reversed into chronological order. Capture data stays available when changing views.':'All eight pin voltages are retained; choose a trace to inspect. ADC pin measurements are sequential snapshots, not simultaneous high-speed samples.'}} Click the graph twice to measure an interval with cursors A and B. Close the capture port before switching binary modes; leaving this view releases it automatically.</p></section></section></template>
<style scoped>
.capture-connect{display:flex;align-items:flex-start;gap:25px;justify-content:space-between;margin-bottom:20px;}.capture-connect h2{font-size:23px;margin:17px 0 12px;letter-spacing:-.4px;}.capture-connect p{font-size:13px;margin:0 0 10px;max-width:740px;color:#526b57;}.capture-connect .capture-power{font-size:12px;color:#825921;background:#fbf6e8;padding:10px 13px;border-radius:6px;}.capture-connection-actions{display:flex;flex-direction:column;gap:10px;min-width:175px;}.capture-connection-actions button{font-size:12px;}.capture-state{display:flex;align-items:center;justify-content:space-between;gap:15px;}.capture-state h3{display:flex;align-items:center;gap:9px;margin:0;}.capture-state>span:not(.mini-tag){font-size:12px;color:#586e57;}.capture-fields{display:flex;flex-wrap:wrap;gap:16px;}.capture-fields label{flex:1;min-width:145px;margin:20px 0;font-size:12px;}.capture-fields input,.capture-fields select{font-size:14px;}.capture-controls fieldset{margin:0;padding:0;border:0;min-width:0;}.capture-controls fieldset:disabled{opacity:.6;}.capture-details{font-size:12px;line-height:1.9;color:#586d54;margin:10px 0 20px;}.capture-details [role=alert]{color:#a03928;}.capture-controls .actions button{font-size:12px;}.mini-tag.recording{background:#dcecd0;color:#315820;}.channel-buttons{display:flex;gap:9px;flex-wrap:wrap;margin-top:20px;}.channel-buttons button{background:#f1f4ee;color:#52664c;border:1px solid #d5dece;padding:9px 13px;font:12px monospace;}.channel-buttons button.selected{background:#2d543b;color:white;border-color:#2d543b;}@media(max-width:850px){.capture-connect{flex-direction:column;}.capture-connection-actions{flex-direction:row;flex-wrap:wrap;}.capture-fields label{min-width:120px;}.capture-state{flex-wrap:wrap;}.capture-connect h2{font-size:20px;}}
</style>
