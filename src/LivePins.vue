<script setup>
import {ref,computed,watch,onBeforeUnmount} from 'vue';
import {Activity,Pause,Play,Cable} from 'lucide-vue-next';
import {StatusMonitor} from './bpio.js';
const props=defineProps(['terminalPort','terminalConnected','locked','externalStatus']);defineEmits(['setup']);
const status=ref(null),state=ref('disconnected'),open=ref(false),paused=ref(false),busy=ref(false),now=ref(Date.now()),active=ref(false),error=ref('');
const monitor=new StatusMonitor(s=>{status.value=s;state.value='connected';},s=>{state.value=s;active.value=monitor.connected;paused.value=monitor.paused;if(s==='connected')error.value='';else if(s!=='disconnected')error.value=s;});
const clock=setInterval(()=>now.value=Date.now(),500);
const externalActive=computed(()=>props.locked&&props.externalStatus&&props.externalStatus===status.value);
const fresh=computed(()=>(externalActive.value||(active.value&&!paused.value))&&status.value&&now.value-status.value.time<3500);
watch(()=>props.externalStatus,s=>{if(s&&props.locked)status.value=s;});
async function releasePort(){const port=monitor.port;await monitor.disconnect();return port;}
defineExpose({releasePort});
const colors=['#dd493e','#e89839','#f1cb45','#65a75b','#489cd3','#8b68c7','#a18a70','#8d949c'];
async function connect(){busy.value=true;error.value='';try{await monitor.connect(props.terminalPort);active.value=true;paused.value=false;}catch(e){error.value=e.message;}finally{busy.value=false;}}
function toggle(){if(paused.value){monitor.retry();}else{monitor.paused=true;paused.value=true;}}
onBeforeUnmount(()=>{clearInterval(clock);monitor.disconnect();});
</script>
<template><section class="live-panel"><div class="live-heading"><button class="live-title" @click="open=!open"><Activity :size="17"/><b>Live pin monitor</b><span :class="['dot',{online:fresh}]"></span><span>{{fresh?(externalActive?'LIVE · CAPTURE':'LIVE · 1 Hz'):locked?'MONITOR PAUSED · CAPTURE':status?'STALE / PAUSED':'AWAITING BINARY PORT'}}</span></button><div class="actions"><button v-if="active" class="text-button" @click="toggle"><component :is="paused?Play:Pause" :size="13"/>{{paused?'Retry / resume':'Pause'}}</button><button class="secondary" :disabled="busy||locked" @click="active?monitor.disconnect():connect()"><Cable :size="13"/>{{locked?'Binary port in capture view':busy?'Connecting…':active?'Disconnect monitor':'Connect second port'}}</button></div></div><div v-if="error" class="alert" role="alert">{{error}}</div><div v-if="(open||!status)&&!locked" class="live-instructions">Select <b>BPIO2 flatbuffer interface</b> in the terminal’s <button class="text-button" :disabled="!terminalConnected" @click="$emit('setup')">binmode menu</button>, then connect the other CDC port here. Both ports stay open together. Status requests only read hardware; pause during timing-sensitive work. Use ports belonging to the same board.</div><div v-if="status" :class="['live-values',{'is-stale':!fresh}]"><div class="live-supply"><small>VOUT / VREF</small><strong>{{(status.mv/1000).toFixed(2)}} <em>V</em></strong><span>{{status.ma}} mA · PSU {{status.psu?'ON':'OFF'}}</span><span :class="{fault:status.fuse}">{{status.fuse?'⚠ SUPPLY FAULT':`Limit ${status.setMa} mA`}}</span></div><div v-for="(mv,i) in status.adc" :key="i" class="live-pin"><div><i :style="{background:colors[i]}"></i><b>IO{{i}}</b><span>{{status.direction&(1<<i)?'OUT':'IN'}}</span></div><strong>{{(mv/1000).toFixed(2)}}<em> V</em></strong><span class="pin-role">{{status.labels[i+1]||'—'}}</span><span :class="['logic-level',{high:status.value&(1<<i)}]">{{status.value&(1<<i)?'HIGH':'LOW'}}</span></div></div><div v-if="status" class="live-meta"><span>{{status.mode}} · Pull-ups {{status.pullups?'ON':'OFF'}} · BP {{status.hardware}}</span><span>{{fresh?'Latest sample':`Last sample ${Math.max(0,Math.floor((now-status.time)/1000))}s ago`}} · Reported direction & level</span></div></section></template>
<style scoped>
.live-panel{position:sticky;top:0;z-index:20;border:1px solid #c9d6c6;background:#fff;border-radius:9px;margin-bottom:26px;box-shadow:0 5px 16px #183d2612;overflow:hidden;}
.live-heading{padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;}
.live-title{background:none;color:#294c35;justify-content:flex-start;padding:0;gap:10px;font-size:15px;}
.live-title>span:last-child{font-size:11px;letter-spacing:.5px;color:#4f664e;}
.live-heading .secondary{padding:9px 12px;font-size:12px;}
.live-heading .text-button{font-size:12px;color:#365b3d;}
.live-instructions{font-size:12px;line-height:1.7;color:#4d6249;border-top:1px solid #dfe7d9;padding:12px 18px;background:#f6f9f2;}
.live-instructions .text-button{font-size:12px;font-weight:650;}
.live-values{display:grid;grid-template-columns:130px repeat(8,minmax(94px,1fr));border-top:1px solid #dce5d6;overflow-x:auto;}
.live-values.is-stale{background:#f2f4f0;}
.live-values.is-stale strong{color:#59675b;}
.live-pin,.live-supply{padding:16px 10px;border-right:1px solid #dce5d6;display:flex;flex-direction:column;gap:8px;}
.live-pin>div{display:flex;gap:6px;align-items:center;}
.live-pin i{height:8px;width:8px;border-radius:50%;box-shadow:0 0 0 1px #0002;}
.live-pin b{font-size:13px;}
.live-pin div>span{font-size:10px;color:#4c6048;margin-left:auto;font-weight:600;}
.live-values strong{font:600 24px ui-monospace,monospace;color:#1f432b;white-space:nowrap;}
.live-values em{font-size:13px;font-style:normal;color:#4e6546;}
.pin-role{font-size:13px;font-weight:600;color:#3b5c35;min-height:16px;}
.logic-level{font:600 11px monospace;color:#354b30;background:#e6ecdf;width:fit-content;padding:4px 8px;border-radius:4px;}
.logic-level.high{color:#205129;background:#d7edce;}
.live-supply{background:#eff5e8;}
.live-supply small{font-size:11px;font-weight:650;letter-spacing:.4px;color:#435f38;}
.live-supply>span{font-size:12px;color:#425a38;}
.live-supply .fault{color:#a12718;font-weight:700;}
.live-meta{display:flex;justify-content:space-between;gap:10px;font-size:11px;color:#4b6145;padding:11px 18px;border-top:1px solid #dfe7d9;background:#f9fbf6;}
@media(max-width:1150px){.live-heading{flex-wrap:wrap;}.live-meta{flex-wrap:wrap;}}
@media(max-width:520px){.live-title>span:last-child{font-size:10px;}.live-title{font-size:13px;gap:7px;}.live-heading{padding:12px;gap:10px;}.live-heading .actions{width:100%;}.live-instructions{padding:10px 12px;font-size:11px;}.live-meta{font-size:10px;padding:9px 12px;}}
</style>
