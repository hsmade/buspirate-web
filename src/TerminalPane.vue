<script setup>
import {ref,onMounted,onBeforeUnmount,watch,nextTick} from 'vue';
import {Terminal} from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
const props=defineProps({visible:Boolean,connected:Boolean});
const emit=defineEmits(['data']);
const host=ref();let terminal,subscription,observer;const queued=[];
// Match the official Tera Term profile. Keep the logical grid constant even on
// narrow screens: firmware sizes its pinned status toolbar from cursor reports.
function write(data){if(terminal)terminal.write(data);else queued.push(data);}
function clear(){terminal?.reset();}
function refresh(){terminal?.refresh(0,terminal.rows-1);}
function focus(){terminal?.focus();}
defineExpose({write,clear,focus});
onMounted(()=>{
 terminal=new Terminal({cols:80,rows:24,fontSize:16,lineHeight:1.2,
  fontFamily:'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  cursorBlink:true,cursorStyle:'block',scrollback:5000,convertEol:false,
  screenReaderMode:true,allowProposedApi:false,
  theme:{background:'#14251e',foreground:'#e4eee6',cursor:'#dcf1bd',selectionBackground:'#59765f99',
   black:'#17251d',red:'#f07970',green:'#98d590',yellow:'#f1d38a',blue:'#91bfff',magenta:'#dca5ee',cyan:'#8edbd7',white:'#e4eee6',
   brightBlack:'#94a69a',brightRed:'#ff9d93',brightGreen:'#b4eda8',brightYellow:'#ffe5a7',brightBlue:'#b4d2ff',brightMagenta:'#efc3ff',brightCyan:'#b0f2ed',brightWhite:'#ffffff'}
 });
 // This includes automatic DSR/CPR terminal replies, not just keyboard input.
 // Do not echo locally: Bus Pirate owns line editing and echoes input itself.
 subscription=terminal.onData(data=>{if(props.connected)emit('data',data);});
 terminal.open(host.value);
 for(const data of queued.splice(0))terminal.write(data);
 observer=new ResizeObserver(()=>{if(props.visible)refresh();});observer.observe(host.value);
});
watch(()=>props.visible,async visible=>{if(visible){await nextTick();refresh();}});
onBeforeUnmount(()=>{observer?.disconnect();subscription?.dispose();terminal?.dispose();});
</script>
<template><div class="terminal-scroll"><div ref="host" class="vt-terminal" aria-label="Bus Pirate VT100 terminal"></div></div></template>
<style scoped>
.terminal-scroll{overflow-x:auto;background:#14251e;padding:18px;max-width:100%;}
.vt-terminal{width:800px;min-height:462px;}
.vt-terminal :deep(.xterm){padding:0;}
.vt-terminal :deep(.xterm-viewport){background:#14251e;}
</style>
