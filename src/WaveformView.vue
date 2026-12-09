<script setup>
import {ref,computed,watch,onMounted,onBeforeUnmount} from 'vue';
const props=defineProps({capture:Object,channel:Number,zoom:Number,position:Number,voltsDiv:Number,offset:Number,channels:Array});
const canvas=ref(),hover=ref(null),cursorA=ref(null),cursorB=ref(null);let observer,width=900,height=400;
const colors=['#e77870','#edb660','#f4dd80','#a4d28d','#84bdf0','#c8a4ec','#d4b7a0','#b8c5c0'];
const span=computed(()=>{
 const c=props.capture;if(!c)return {start:0,end:1};
 const base=c.kind==='logic'?0:(c.points[0]?.t||0);
 const full=c.kind==='logic'?c.samples.length/c.rate:Math.max((c.points.at(-1)?.t||base)-base,.001);
 const duration=full/props.zoom,start=base+(full-duration)*props.position/100;
 return {start,end:start+duration};
});
const measure=computed(()=>cursorA.value!==null&&cursorB.value!==null?Math.abs(cursorB.value-cursorA.value):null);
function formatTime(s){return Math.abs(s)<.001?(s*1e6).toFixed(2)+' µs':Math.abs(s)<1?(s*1000).toFixed(2)+' ms':s.toFixed(3)+' s';}
function draw(){
 if(!canvas.value)return;const ctx=canvas.value.getContext('2d');const dpr=window.devicePixelRatio||1;width=canvas.value.clientWidth;height=props.capture?.kind==='logic'?400:340;
 canvas.value.width=Math.round(width*dpr);canvas.value.height=height*dpr;ctx.scale(dpr,dpr);ctx.fillStyle='#13271f';ctx.fillRect(0,0,width,height);
 const left=64,right=width-18,top=28,bottom=height-32,w=right-left,h=bottom-top;
 ctx.font='11px ui-monospace, monospace';ctx.lineWidth=1;
 for(let i=0;i<=10;i++){const x=left+w*i/10;ctx.strokeStyle='#294437';ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();if(i%2===0){ctx.fillStyle='#adc4b0';ctx.fillText(formatTime(span.value.start+(span.value.end-span.value.start)*i/10),Math.min(x-15,width-75),height-10);}}
 for(let i=0;i<=8;i++){const y=top+h*i/8;ctx.strokeStyle='#294437';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();}
 const c=props.capture;if(!c){ctx.fillStyle='#bad0be';ctx.font='14px system-ui';ctx.fillText('Connect the binary port and capture a signal.',left+18,top+h/2);return;}
 const x=t=>left+(t-span.value.start)/(span.value.end-span.value.start)*w;
 if(c.kind==='logic'){
  const first=Math.max(0,Math.floor(span.value.start*c.rate)),last=Math.min(c.samples.length,Math.ceil(span.value.end*c.rate));
  for(let pin=0;pin<8;pin++){
   const yLow=top+(pin+1)*h/8-8,yHigh=yLow-h/8+17;ctx.fillStyle=colors[pin];ctx.fillText('IO'+pin,12,(yHigh+yLow)/2+4);
   if(!props.channels.includes(pin))continue;
   ctx.save();ctx.beginPath();ctx.rect(left,top,w,h);ctx.clip();ctx.strokeStyle=colors[pin];ctx.lineWidth=1.5;ctx.beginPath();let previous=null;
   if(last-first<=w*3){for(let i=first;i<last;i++){const high=(c.samples[i]>>pin)&1,y=high?yHigh:yLow,px=x(i/c.rate);if(previous===null)ctx.moveTo(px,y);else if(high!==previous){ctx.lineTo(px,previous?yHigh:yLow);ctx.lineTo(px,y);}ctx.lineTo(x((i+1)/c.rate),y);previous=high;}}
   else {for(let px=0;px<w;px++){const a=Math.max(first,Math.floor((span.value.start+(px/w)*(span.value.end-span.value.start))*c.rate)),b=Math.min(last,Math.ceil((span.value.start+((px+1)/w)*(span.value.end-span.value.start))*c.rate));let lo=1,hi=0;for(let i=a;i<b;i++){const v=(c.samples[i]>>pin)&1;lo&=v;hi|=v;}const yy=hi?yHigh:yLow;if(previous===null)ctx.moveTo(left+px,yy);ctx.lineTo(left+px,yy);if(hi!==lo){ctx.lineTo(left+px,yLow);ctx.moveTo(left+px,yy);}previous=hi;}}
   ctx.stroke();ctx.restore();
  }
 }else{
  const vTop=props.offset+props.voltsDiv*4,y=v=>top+(vTop-v)/(props.voltsDiv*8)*h;
  for(let i=0;i<=8;i+=2){ctx.fillStyle='#adc4b0';ctx.fillText((vTop-i*props.voltsDiv).toFixed(2)+'V',4,top+h*i/8+4);}
  ctx.fillStyle=colors[props.channel];ctx.fillText('IO'+props.channel+' · host-timed ADC samples',left+8,17);
  ctx.save();ctx.beginPath();ctx.rect(left,top,w,h);ctx.clip();ctx.strokeStyle=colors[props.channel];ctx.lineWidth=1.7;ctx.beginPath();let first=true;
  for(const p of c.points){if(p.t<span.value.start||p.t>span.value.end)continue;const px=x(p.t),py=y(p.adc[props.channel]/1000);if(first){ctx.moveTo(px,py);first=false;}else ctx.lineTo(px,py);}
  ctx.stroke();if(c.points.length<200){ctx.fillStyle=colors[props.channel];for(const p of c.points){if(p.t<span.value.start||p.t>span.value.end)continue;ctx.fillRect(x(p.t)-2,y(p.adc[props.channel]/1000)-2,4,4);}}ctx.restore();
 }
 for(const [t,color,label] of [[cursorA.value,'#f3d48b','A'],[cursorB.value,'#a8c9fa','B'],[hover.value,'#b3c2b7','']]){if(t===null||t<span.value.start||t>span.value.end)continue;ctx.strokeStyle=color;ctx.setLineDash(label?[]:[3,3]);ctx.beginPath();ctx.moveTo(x(t),top);ctx.lineTo(x(t),bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=color;ctx.fillText(label,x(t)+4,top+12);}
}
function point(event){const r=canvas.value.getBoundingClientRect();const fraction=Math.max(0,Math.min(1,(event.clientX-r.left-64)/(r.width-82)));return span.value.start+fraction*(span.value.end-span.value.start);}
function click(e){const t=point(e);if(e.shiftKey||(cursorA.value!==null&&cursorB.value===null))cursorB.value=t;else{cursorA.value=t;cursorB.value=null;}}
function resetCursors(){cursorA.value=null;cursorB.value=null;}
watch(()=>[props.capture,props.channel,props.zoom,props.position,props.voltsDiv,props.offset,props.channels,hover.value,cursorA.value,cursorB.value],draw,{deep:false,flush:'post'});
onMounted(()=>{observer=new ResizeObserver(draw);observer.observe(canvas.value);draw();});onBeforeUnmount(()=>observer?.disconnect());
</script>
<template><div class="waveform"><canvas ref="canvas" role="img" :aria-label="capture?.kind==='logic'?'Eight-channel digital capture waveform':'Analog voltage waveform'" @pointermove="hover=point($event)" @pointerleave="hover=null" @click="click">Waveform data can be exported as CSV.</canvas><div class="wave-footer"><span>{{hover!==null?'Time '+formatTime(hover):'Click to place A, then B. Shift-click moves B.'}}</span><span v-if="measure!==null">Δt {{formatTime(measure)}}<template v-if="measure>0"> · 1/Δt {{(1/measure).toFixed(2)}} Hz</template></span><button class="text-button" @click="resetCursors">Clear cursors</button></div></div></template>
<style scoped>
.waveform{border:1px solid #2c4939;border-radius:9px;overflow:hidden;background:#13271f;margin:20px 0;}canvas{display:block;width:100%;height:auto;min-width:0;cursor:crosshair;touch-action:pan-y;}.wave-footer{display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:12px 16px;font:12px ui-monospace,monospace;color:#c5d6c7;border-top:1px solid #2c4939;}.wave-footer button{font-size:12px;color:#c7e4b7;}
</style>
