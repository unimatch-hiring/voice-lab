var ve=Object.defineProperty;var me=(s,t,e)=>t in s?ve(s,t,{enumerable:!0,configurable:!0,writable:!0,value:e}):s[t]=e;var l=(s,t,e)=>me(s,typeof t!="symbol"?t+"":t,e);import{s as we,m as ge}from"./index-DTnUNE5s.js";const be="/voice-lab/assets/raccoon-BD55Uf1X.bin",xe="/voice-lab/assets/fur-sJfx3HWB.webp",ye="/voice-lab/assets/suit-CEoBIf7y.webp",S=16,B=20;async function ce(s,t){const e=await fetch(s,{signal:t});if(!e.ok)throw new Error(`character asset: ${e.status}`);return e}async function Q(s,t){const e=await(await ce(s,t)).blob();return createImageBitmap(e,{colorSpaceConversion:"none"})}function Re(s){const t=new DataView(s).getUint32(0,!0);return{...JSON.parse(new TextDecoder().decode(new Uint8Array(s,4,t))),buffers:s.slice(4+t)}}async function Le(s){const t=async()=>{const a=(await ce(be,s)).body.pipeThrough(new DecompressionStream("gzip"));return Re(await new Response(a).arrayBuffer())},[e,o,i]=await Promise.all([t(),Q(xe,s),Q(ye,s)]);return{...e,fur:o,suit:i}}function X(s){return()=>{s=s+1831565813|0;let t=Math.imul(s^s>>>15,1|s);return t=t+Math.imul(t^t>>>7,61|t)^t,((t^t>>>14)>>>0)/4294967296}}function Ae(s,t){const{vertex:e,vertices:o,index:i,indices:r}=s.parts.head,a=new DataView(s.buffers,e,o*S),c=new Uint16Array(s.buffers,i,r),d=s.range/32767,_=(y,E)=>a.getInt16(y*S+E*2,!0)*d,b=y=>a.getUint8(y*S+6),k=r/3,q=new Float32Array(k);let P=0;for(let y=0;y<k;y++){const[E,L,R]=[c[y*3],c[y*3+1],c[y*3+2]];if(b(E)&&b(L)&&b(R)){const M=[0,1,2].map(u=>_(L,u)-_(E,u)),n=[0,1,2].map(u=>_(R,u)-_(E,u)),f=Math.hypot(M[1]*n[2]-M[2]*n[1],M[2]*n[0]-M[0]*n[2],M[0]*n[1]-M[1]*n[0]),v=(b(E)+b(L)+b(R))/3,x=a.getInt8(E*S+10)/127,h=_(E,1)<-.75?.15:1;P+=f*(.8+2.2*Math.exp(-v/32))*Math.min(1,Math.max(.12,.65+x))*h}q[y]=P}const z=X(20),F=new ArrayBuffer(t*B),I=new DataView(F);for(let y=0;y<t;y++){const E=z()*P;let L=0,R=k-1;for(;L<R;){const u=L+R>>1;q[u]<E?L=u+1:R=u}const M=[c[L*3],c[L*3+1],c[L*3+2]];let n=z(),f=z();n+f>1&&([n,f]=[1-n,1-f]);const v=[1-n-f,n,f],x=u=>M.reduce((m,p,Y)=>m+u(p)*v[Y],0),h=y*B;for(let u=0;u<3;u++)I.setInt16(h+u*2,x(m=>a.getInt16(m*S+u*2,!0)),!0),I.setInt8(h+8+u,x(m=>a.getInt8(m*S+8+u))),I.setInt8(h+12+u,x(m=>a.getInt8(m*S+12+u)));I.setUint8(h+6,x(b)),I.setUint8(h+7,x(u=>a.getUint8(u*S+7)));for(let u=0;u<4;u++)I.setUint8(h+16+u,z()*256)}return F}function Ee(s){const t=X(3);return Float32Array.from({length:s*4},t)}function ke(){const s=X(7),t=[];for(const e of[-1,1]){for(let o=0;o<11;o++){const i=o%3,r=Math.floor(o/3)/3,a=.185+.065*r+.02*s(),c=-.03-.045*i+.015*s(),d=.985-.2*r-.55*(a-.16),_=.22-.27*i+.18*(s()-.5),b=[e*1,_,.1-.35*r+.2*(s()-.5)],k=Math.hypot(...b);t.push(e*a,c,d,b[0]/k,b[1]/k,b[2]/k,.42+.34*s())}for(let o=0;o<2;o++){const i=[e*.55,.8,.35-.1*o],r=Math.hypot(...i);t.push(e*(.27+.06*o),.6,.66,i[0]/r,i[1]/r,i[2]/r,.2)}}return new Float32Array(t)}const Se=250,_e=12e3,Ie=350,Me=60,Te=.03;class ze{constructor(t){l(this,"interruptions",0);l(this,"level",0);l(this,"open",new Set);l(this,"hasDetector",!1);l(this,"voiceAt",-1/0);l(this,"askedAt",null);l(this,"playbackEndedAt",-1/0);l(this,"release");this.release=t.on(e=>this.apply(e))}get heard(){return this.hasDetector?this.level:Math.min(1,this.level*6)}at(t,e){if(e==="failed")return"troubled";if(e==="off")return"resting";if(this.open.has("playback"))return"speaking";if(this.open.has("vad")||t-this.voiceAt<Ie)return"hearing";if(this.askedAt!==null){const o=t-this.askedAt;if(o>=Se&&o<_e)return"thinking"}return"listening"}apply(t){switch(t.type){case"audio-level":this.level=t.rms,!this.hasDetector&&this.open.has("stt")&&t.rms>Te&&(this.voiceAt=t.at);break;case"turn-start":this.askedAt=null;break;case"stt-result":this.askedAt=performance.now(),this.voiceAt=-1/0;break;case"stage-start":this.open.add(t.stage),t.stage==="vad"?this.hasDetector=!0:t.stage==="stt"&&t.at-this.playbackEndedAt<Me?this.interrupted(t.at):t.stage==="llm"?this.askedAt??(this.askedAt=t.at):t.stage==="playback"&&(this.askedAt=null);break;case"stage-end":this.open.delete(t.stage),t.stage==="vad"&&(this.voiceAt=t.at),t.stage==="playback"&&(this.open.has("vad")?this.interrupted(t.at):this.playbackEndedAt=t.at);break}}interrupted(t){this.interruptions+=1,this.voiceAt=t,this.playbackEndedAt=-1/0}}const ee=[{hair:1,density:2},{hair:.6,density:1.6},{hair:.35,density:1.25}],Fe=24,Oe=45,qe=150,Pe=1e3,Ne=3,De=1500;class Ge{constructor(t){l(this,"fps",0);l(this,"frames",0);l(this,"spent",0);this.level=t}get quality(){return ee[this.level]}frame(t){if(t>De)return this.frames=this.spent=0,"keep";if(this.frames+=1,this.spent+=t,this.spent<Pe||this.frames<Ne)return"keep";const e=this.spent/this.frames;return this.fps=1e3/e,this.frames=this.spent=0,e>qe?"stop":e<=Fe?"keep":this.level<ee.length-1?(this.level+=1,"lower"):e>Oe?"stop":"keep"}}const W={yaw:0,pitch:0,roll:0,push:0,sway:0,twist:0,lean:0,shoulderL:0,shoulderR:0,breath:.3,jaw:0,round:0,wide:0,upperLip:0,press:0,smileL:.25,smileR:.25,lidL:1,lidR:1,squint:.1,gazeX:0,gazeY:0,pupil:.45,browInL:0,browOutL:0,browInR:0,browOutR:0,earSwivelL:0,earFoldL:0,earSwivelR:0,earFoldR:0,sniff:0,glow:1,dragX:0,dragY:0};class j{constructor(t,e,o=1){l(this,"velocity",0);this.value=t,this.speed=e,this.damping=o}to(t,e){const o=Math.max(1,Math.ceil(e/.008)),i=e/o;for(let r=0;r<o;r++)this.velocity+=(this.speed*this.speed*(t-this.value)-2*this.damping*this.speed*this.velocity)*i,this.value+=this.velocity*i;return this.value}}const O=(s,t,e,o)=>t+(s-t)*Math.exp(-o/e),A=(s,t,e)=>Math.min(e,Math.max(t,s)),C=(s,t,e)=>{const o=A((e-s)/(t-s),0,1);return o*o*(3-2*o)},w=(s,t)=>C(0,t,s)*(1-C(t,1,s)),Ce={resting:{lidL:.8,lidR:.8,smileL:.4,smileR:.34,squint:.12,pupil:.5,glow:.8,earSwivelL:.1,earSwivelR:.12,pitch:.01},listening:{lidL:.9,lidR:.9,smileL:.5,smileR:.44,squint:.14,pupil:.62,glow:1,push:.03,lean:.01,browInL:.12,browInR:.1,browOutL:.1,browOutR:.05,earSwivelL:-.06,earSwivelR:-.06,earFoldL:-.06,earFoldR:-.06},hearing:{lidL:.94,lidR:.94,smileL:.36,smileR:.3,squint:.16,pupil:.74,glow:1.12,push:.07,lean:.022,browInL:.26,browInR:.18,browOutL:.24,browOutR:.08,earSwivelL:-.16,earSwivelR:-.16,earFoldL:-.12,earFoldR:-.12},thinking:{lidL:.82,lidR:.74,smileL:.62,smileR:.24,press:.4,squint:.34,pupil:.42,glow:1,push:-.03,lean:-.012,pitch:-.05,browInL:.42,browOutL:.62,browInR:-.42,browOutR:-.12,earSwivelL:.1,earFoldL:.02,earSwivelR:.46,earFoldR:.2},speaking:{lidL:.88,lidR:.88,smileL:.48,smileR:.42,squint:.16,pupil:.58,glow:1.05,push:.02,browInL:.08,browInR:.08,browOutL:.1,browOutR:.08,earSwivelL:.06,earSwivelR:.08},troubled:{lidL:.7,lidR:.72,smileL:-.22,smileR:-.1,squint:.1,pupil:.5,glow:.35,push:-.02,lean:-.008,pitch:.05,roll:-.06,browInL:.72,browInR:.62,browOutL:-.3,browOutR:-.22,earSwivelL:.34,earSwivelR:.3,earFoldL:.46,earFoldR:.4,shoulderL:-.012,shoulderR:-.012}},Ue={AI:{jaw:.78,round:0,wide:.3,upperLip:.25,press:0},L:{jaw:.5,round:0,wide:.55,upperLip:.3,press:0},O:{jaw:.56,round:.95,wide:0,upperLip:0,press:0},FV:{jaw:.2,round:0,wide:.4,upperLip:.55,press:.8},MBP:{jaw:.1,round:.2,wide:0,upperLip:0,press:1}},te=.1,Ve=.5,oe=.42,ue={roll:[5.5,.85],push:[5,1],sway:[2.4,.95],twist:[2.8,.9],lean:[3.2,.95],shoulderL:[6,.9],shoulderR:[5.4,.9],squint:[9,1],smileL:[7,.95],smileR:[6.2,.95],press:[16,1],pupil:[3.2,1],glow:[7,1],browInL:[15,.75],browOutL:[13,.75],browInR:[14,.78],browOutR:[12,.78],earSwivelL:[14,.55],earFoldL:[15,.55],earSwivelR:[13,.55],earFoldR:[14,.55]},se=Object.keys(ue);class Be{constructor(t=Math.random){l(this,"pose",{...W});l(this,"springs",Object.fromEntries(se.map(t=>[t,new j(W[t],...ue[t])])));l(this,"yaw",new j(0,7.5,.86));l(this,"pitch",new j(0,8.5,.8));l(this,"dragX",new j(0,13,.32));l(this,"dragY",new j(0,13,.32));l(this,"mood","resting");l(this,"moodAge",0);l(this,"seenInterruptions",null);l(this,"gestures",[]);l(this,"time",0);l(this,"aim",{x:0,y:0});l(this,"look",{x:0,y:0});l(this,"onVisitor",!0);l(this,"nextLook",1.2);l(this,"side",1);l(this,"nextBlink",1.6);l(this,"blinkAge",1/0);l(this,"blinkDepth",1);l(this,"blinkAgain",!1);l(this,"lungs",.3);l(this,"breathAge",0);l(this,"breathLength",4.2);l(this,"nextShift",3);l(this,"stand",{sway:0,twist:0,shoulderL:0,shoulderR:0});l(this,"nextFlick",4);l(this,"nextSniff",7);l(this,"jaw",0);l(this,"lips",{round:0,wide:0,upperLip:0,press:0});l(this,"loud",0);l(this,"slow",0);l(this,"quiet",0);l(this,"nextBeat",0);l(this,"carriage",{yaw:0,roll:0,pitch:0});l(this,"heardSlow",0);l(this,"spokenFor",0);l(this,"silentFor",0);l(this,"nextNod",0);l(this,"nextAttend",0);l(this,"lidL",.8);l(this,"lidR",.8);this.random=t}update(t,e){this.time+=t,this.moodAge+=t,e.mood!==this.mood&&this.turnTo(e.mood),this.seenInterruptions!==null&&e.interruptions>this.seenInterruptions&&this.startle(),this.seenInterruptions=e.interruptions,this.listen(e,t),this.speak(e,t),this.fidget(t),this.aimEyes(t);const o=this.compose(t),i=this.pose;for(const r of se)i[r]=this.springs[r].to(o[r],t);return this.turnHead(o,t),this.blink(o,t),this.breathe(e,t),i.jaw=this.jaw,i.round=this.lips.round,i.wide=this.lips.wide,i.upperLip=this.lips.upperLip,i.press=A(Math.max(this.lips.press,i.press),0,1),i.sniff=o.sniff,i.pupil=A(i.pupil,0,1),i.glow=Math.max(0,i.glow),i}between(t,e){return t+(e-t)*this.random()}play(t,e){this.gestures.push({age:0,length:t,at:e})}turnTo(t){const e=this.mood;this.mood=t,this.moodAge=0,this.gestures=this.gestures.filter(o=>o.age/o.length>.4),this.nextLook=this.time+this.between(.05,.25),e==="resting"&&t!=="troubled"?(this.lookAtVisitor(2.5),this.flashBrows(.8),this.nod(.11,.62)):t==="thinking"?this.side=this.random()<.72?this.side:-this.side:t==="speaking"?(this.quickBreath(),e==="thinking"&&this.flashBrows(.45),this.random()<.6&&this.triggerBlink()):t==="listening"&&e==="speaking"?(this.lookAtVisitor(3),this.play(.9,o=>({pitch:-.045*w(o,.4),browInL:.35*w(o,.35),browInR:.3*w(o,.4)}))):t==="troubled"&&(this.aim={x:.1,y:-.26},this.onVisitor=!1,this.nextLook=this.time+1.5,this.play(1.5,o=>{const i=w(o,.35);return{shoulderL:.055*i,shoulderR:.048*i,roll:-.05*i}}))}startle(){this.lookAtVisitor(2.2),this.play(.95,t=>{const e=w(t,.11),o=w(A((t-.28)/.72,0,1),.4);return{push:-.16*e+.03*o,pitch:-.13*e+.1*o,roll:.07*o*this.side,browInL:.85*e,browOutL:.75*e,browInR:.8*e,browOutR:.8*e,lidL:.1*e,lidR:.1*e,earFoldL:.85*e,earFoldR:.72*e,earSwivelL:.4*e,earSwivelR:.35*e,shoulderL:.03*e,shoulderR:.026*e,press:.9*e,glow:.7*e}}),this.nextBlink=Math.min(this.nextBlink,this.time+.2)}nod(t,e,o=!1){this.play(o?e*1.7:e,i=>{const r=w(o?A(i*1.75,0,1):i,.38),a=o?.55*w(A((i-.46)/.54,0,1),.38):0;return{pitch:t*(r+a),squint:.1*(r+a),smileL:.1*r,smileR:.12*r}})}flashBrows(t){const e=this.random()<.5;this.play(.55,o=>({browInL:t*w(o,e?.28:.38),browOutL:t*.8*w(o,e?.3:.42),browInR:t*w(o,e?.38:.28),browOutR:t*.8*w(o,e?.42:.3)}))}flickEar(){const t=this.random()<.5,e=this.random()<.4?2:1;this.play(.26*e,o=>{const i=w(o*e%1,.3);return t?{earSwivelL:.75*i,earFoldL:.45*i}:{earSwivelR:.75*i,earFoldR:.45*i}})}listen({heard:t,mood:e},o){const i=e==="hearing";if(this.heardSlow=O(this.heardSlow,t,.4,o),i&&t>this.heardSlow*1.5+.08&&this.random()<o*5){const a=this.random();this.play(.34,c=>({earSwivelL:-.24*w(c,.25+.2*a),earSwivelR:-.24*w(c,.45-.2*a),earFoldL:-.1*w(c,.3),earFoldR:-.1*w(c,.4)})),this.random()<.3&&this.nod(.06,.4)}i&&this.time>this.nextAttend&&this.attend(),i&&t>.05?(this.spokenFor+=o,this.silentFor=0):this.silentFor+=o;const r=e==="hearing"||e==="listening";if(r&&this.spokenFor>1.1&&this.silentFor>.16&&this.time>this.nextNod){const a=this.spokenFor>4;this.random()<(a?.95:.7)&&this.nod(this.between(.13,.2),this.between(.5,.72),a&&this.random()<.6),this.nextNod=this.time+this.between(1.8,4.2),this.spokenFor=0}r||(this.spokenFor=0)}attend(){this.nextAttend=this.time+this.between(1.8,4.2),this.side=this.random()<.65?-this.side:this.side,this.carriage={yaw:-this.side*this.between(.02,.09),roll:this.side*this.between(.04,.13),pitch:this.between(-.02,.05)}}speak({voice:t,shape:e},o){const i=t===null?0:A((t-te)/(Ve-te),0,1),r=Ue[e],a=i>0?r.jaw*(.22+.78*Math.sqrt(i))*C(0,.12,i):0;this.jaw=O(this.jaw,a,a>this.jaw?.03:.042,o),this.jaw<.004&&(this.jaw=0);const c=C(0,.15,i);for(const d of["round","wide","upperLip","press"])this.lips[d]=O(this.lips[d],r[d]*c,d==="press"?.035:.055,o);this.loud=O(this.loud,i,.05,o),this.slow=O(this.slow,i,.55,o),this.quiet=i>.04?0:this.quiet+o,this.mood==="speaking"&&(this.quiet>.22&&this.quiet-o<=.22&&this.newPhrase(),this.loud>this.slow*1.28+.07&&this.time>this.nextBeat&&(this.beat(A((this.loud-this.slow)*2.2,.3,1)),this.nextBeat=this.time+this.between(.42,1.05)))}newPhrase(){const t=this.random()<.5?-1:1;this.carriage={yaw:t*this.between(.03,.15),roll:t*this.between(-.03,.1),pitch:this.between(-.03,.03)},this.quickBreath(),this.random()<.45&&this.triggerBlink()}beat(t){const e=this.random(),o=(this.random()<.5?-1:1)*t;this.play(this.between(.34,.5),i=>({pitch:.085*t*w(i,.32),roll:e>.6?.055*o*w(i,.4):0,yaw:e>.8?.05*o*w(i,.4):0})),e<.38?this.flashBrows(.35+.45*t):e>.85&&this.play(.7,i=>({[o>0?"shoulderR":"shoulderL"]:.04*t*w(i,.35)}))}fidget(t){if(this.time>this.nextShift){this.nextShift=this.time+this.between(4.5,11);const e=this.stand.sway>0?-1:1,o=this.mood==="hearing"?.5:1;this.stand={sway:e*this.between(.015,.055)*o,twist:-e*this.between(0,.06)*o,shoulderL:this.between(-.012,.014),shoulderR:this.between(-.012,.014)}}this.time>this.nextFlick&&(this.nextFlick=this.time+this.between(3.5,10),this.flickEar()),this.time>this.nextSniff&&(this.nextSniff=this.time+this.between(8,18),(this.mood==="resting"||this.mood==="listening"||this.mood==="thinking")&&this.play(.75,e=>({sniff:Math.sin(e*Math.PI*6)**2*(1-e),pitch:-.02*w(e,.3)})));for(const e of this.gestures)e.age+=t;this.gestures=this.gestures.filter(e=>e.age<e.length)}lookAtVisitor(t){this.onVisitor=!0,this.aim={x:this.between(-.02,.02),y:this.between(-.02,.025)},this.nextLook=this.time+t}lookAway(t,e,o){Math.hypot(t-this.aim.x,e-this.aim.y)>.24&&this.random()<.6&&this.triggerBlink(),this.onVisitor=!1,this.aim={x:t,y:e},this.nextLook=this.time+o}chooseLook(){const t=this.random()<.5?-1:1,e=this.random();switch(this.mood){case"thinking":return this.moodAge>1.4&&!this.onVisitor&&e<.22?this.lookAtVisitor(this.between(.5,.9)):(e>.8&&(this.side=-this.side),this.lookAway(this.side*this.between(.3,.58),this.between(.26,.5),this.between(.7,1.7)));case"speaking":return this.onVisitor&&e<.42?this.lookAway(t*this.between(.16,.42),this.between(-.14,.16),this.between(.4,1)):this.lookAtVisitor(this.between(1.3,3.4));case"hearing":case"listening":return this.onVisitor&&e<.16?this.lookAway(t*this.between(.12,.3),this.between(-.16,.05),this.between(.35,.8)):this.lookAtVisitor(this.between(1.1,3.2));case"troubled":return this.onVisitor&&e<.5?this.lookAway(t*this.between(.05,.2),this.between(-.28,-.16),this.between(.8,1.6)):this.lookAtVisitor(this.between(1.8,3.4));case"resting":return this.onVisitor&&e<.62?this.lookAway(t*this.between(.2,.62),this.between(-.16,.2),this.between(1,2.6)):this.lookAtVisitor(this.between(1.6,4))}}aimEyes(t){this.time>this.nextLook&&this.chooseLook(),this.look.x=O(this.look.x,this.aim.x,.022,t),this.look.y=O(this.look.y,this.aim.y,.022,t)}compose(t){const e={...W,sniff:0},o=i=>{for(const r in i)e[r]+=i[r]};Object.assign(e,Ce[this.mood]),o(this.stand),this.mood==="speaking"?(o(this.carriage),o({glow:.75*this.loud,squint:.1*this.loud,twist:this.carriage.yaw*.3})):this.mood==="thinking"?(o({roll:.1*this.side,twist:.05*this.side,glow:.28*Math.sin(this.moodAge*2.4)}),this.side<0&&([e.browInL,e.browInR]=[e.browInR,e.browInL],[e.browOutL,e.browOutR]=[e.browOutR,e.browOutL],[e.smileL,e.smileR]=[e.smileR,e.smileL],[e.earSwivelL,e.earSwivelR]=[e.earSwivelR,e.earSwivelL])):this.mood==="hearing"&&(o(this.carriage),o({glow:.4*this.heardSlow}));for(const i of this.gestures)o(i.at(A(i.age/i.length,0,1)));return e}turnHead(t,e){const{pose:o}=this,i=this.onVisitor?.55:.46,r=this.time,a=.01*Math.sin(r*.71)+.007*Math.sin(r*1.27+1.3),c=.008*Math.sin(r*.53+.7)+.005*Math.sin(r*1.61),d=this.yaw.value,_=this.pitch.value;o.yaw=this.yaw.to(t.yaw+this.aim.x*i+a,e),o.pitch=this.pitch.to(t.pitch-this.aim.y*i*.8+c,e),o.gazeX=A(this.look.x-o.yaw-o.twist*.5,-oe,oe),o.gazeY=A(this.look.y+o.pitch,-.34,.4);const b=A((o.yaw-d)/Math.max(e,.001),-4,4),k=A((o.pitch-_)/Math.max(e,.001),-4,4);o.dragX=A(this.dragX.to(-b*.1,e),-.22,.22),o.dragY=A(this.dragY.to(k*.08-.01,e),-.2,.2)}triggerBlink(){this.nextBlink=Math.min(this.nextBlink,this.time+.02)}blink(t,e){if(this.blinkAge+=e,this.time>this.nextBlink&&this.blinkAge>.3){this.blinkAge=0,this.blinkDepth=this.random()<.14?.62:1;const c=!this.blinkAgain&&this.random()<.13;this.blinkAgain=c;const d=this.mood==="hearing"?1.35:this.mood==="troubled"?1.2:1;this.nextBlink=this.time+(c?.34:this.between(1.7,5.2)*d)}const o=this.mood==="troubled"?1.6:1,i=c=>{const d=c/o;return d<0?0:d<.07?C(0,.07,d):d<.1?1:1-C(.1,.27,d)},{pose:r}=this,a=r.gazeY*.55;this.lidL=O(this.lidL,t.lidL,.07,e),this.lidR=O(this.lidR,t.lidR,.075,e),r.lidL=A((this.lidL+a)*(1-this.blinkDepth*i(this.blinkAge)),0,1.08),r.lidR=A((this.lidR+a)*(1-this.blinkDepth*i(this.blinkAge-.012)),0,1.08)}quickBreath(){this.breathAge=0,this.breathLength=1.1}breathe({voice:t},e){this.breathAge+=e;let o;if(this.mood==="speaking"&&t!==null)o=this.breathAge<.35?1:Math.max(.15,.95-this.breathAge*.22);else{this.breathAge>this.breathLength&&(this.breathAge=0,this.breathLength=this.between(3.4,5)*(this.mood==="troubled"?1.25:1));const i=this.breathAge/this.breathLength;o=i<.4?C(0,.4,i):1-C(.42,.95,i)}this.lungs=O(this.lungs,o,.16,e),this.pose.breath=this.lungs,this.pose.shoulderL+=.014*this.lungs,this.pose.shoulderR+=.014*this.lungs}}const T=9,G=-.04,$=[.308,.388,.5],de=.135,g=s=>s.toFixed(4),Ye=`
uniform vec4 uTorso;   // sway, twist, lean, breath
uniform vec2 uShoulder;
uniform mat3 uHead;
uniform float uPush;
uniform vec4 uMouth;   // jaw, round, wide, upper lip
uniform vec4 uSmile;   // left, right, press, sniff
uniform vec4 uBrow;    // inner left, outer left, inner right, outer right
uniform vec4 uEar;     // swivel left, fold left, swivel right, fold right
uniform float uCheek;
uniform float uAspect, uZoom, uLift;

const vec3 NECK = vec3(0.0, -0.28, -0.12);
const vec3 HINGE = vec3(0.0, 0.02, 0.14);

float mouthLine(float ax) { return -0.172 + 0.55 * ax * ax; }
float blob(vec3 p, vec3 c, float r) { vec3 d = (p - c) / r; return exp(-dot(d, d)); }

/**
 * Share of the jaw's turn a point takes. Along the lips it is a clean cut that closes
 * towards the corners, where both lips take half: that is what makes the opening a mouth
 * and not a drawer.
 */
float jawShare(vec3 p) {
  float ax = abs(p.x);
  float below = mouthLine(min(ax, 0.3)) - p.y;
  float cut = smoothstep(0.220, 0.070, ax) * smoothstep(0.48, 0.62, p.z);
  float share = mix(smoothstep(-0.17, 0.17, below), step(0.0, below), cut);
  return share * smoothstep(0.10, 0.52, p.z) * smoothstep(0.62, 0.40, ax) * smoothstep(-0.62, -0.36, p.y);
}

vec3 face(vec3 p) {
  float side = p.x < 0.0 ? -1.0 : 1.0, ax = abs(p.x);
  vec3 q = p;
  float jaw = jawShare(p);
  float line = p.y - mouthLine(min(ax, 0.3));
  float lips = exp(-line * line / 0.006) * smoothstep(0.42, 0.20, ax) * smoothstep(0.50, 0.70, p.z);

  // at rest the lips meet: the sculpt has a gap there to be cut along
  q.y += (line < 0.0 ? 0.0135 : -0.0095) * exp(-line * line / 0.003) * smoothstep(0.50, 0.70, p.z) * smoothstep(0.240, 0.222, ax) * (1.0 - uMouth.x);
  float smile = side < 0.0 ? uSmile.x : uSmile.y;
  float corner = blob(p, vec3(side * 0.250, -0.145, 0.78), 0.135);
  q.x += side * corner * (0.050 * uMouth.z + 0.028 * smile - 0.070 * uMouth.y);
  q.y += corner * (0.095 * smile - 0.012 * uMouth.z);
  q.z += corner * (0.045 * uMouth.y - 0.025 * smile);
  q.z += lips * (0.055 * uMouth.y - 0.030 * uSmile.z * jaw);
  q.y += lips * jaw * 0.022 * uSmile.z;
  q.y += (1.0 - jaw) * lips * (0.034 * uMouth.w + 0.010 * uMouth.x) * smoothstep(0.0, 0.12, ax + 0.05);
  // round lips narrow the whole opening
  q.x -= p.x * 0.20 * uMouth.y * lips;

  float cheek = blob(p, vec3(side * 0.40, 0.13, 0.56), 0.20);
  q += cheek * (0.045 * uCheek + 0.030 * smile) * vec3(side * 0.3, 1.0, 0.35);

  float inner = blob(p, vec3(side * 0.17, 0.62, 0.60), 0.135);
  float outer = blob(p, vec3(side * 0.43, 0.60, 0.50), 0.155);
  vec2 brow = side < 0.0 ? uBrow.xy : uBrow.zw;
  q.y += 0.115 * (inner * brow.x + outer * brow.y);
  q.x -= side * inner * 0.030 * max(-brow.x, 0.0);
  q.z += 0.020 * inner * max(-brow.x, 0.0);

  float tip = blob(p, vec3(0.0, 0.03, 1.10), 0.20);
  q.y += tip * 0.022 * uSmile.w;
  q.x += tip * 0.010 * uSmile.w;

  // the jaw last, so that everything above rides on it
  float turn = 0.40 * uMouth.x * jaw;
  float c = cos(turn), s = sin(turn);
  vec3 r = q - HINGE;
  q = HINGE + vec3(r.x, c * r.y - s * r.z, s * r.y + c * r.z);
  q.x -= p.x * 0.10 * uMouth.x * jaw;

  // only what stands clear of the skull turns, the scalp under it stays round
  float clear = length((vec3(ax, p.y, p.z) - vec3(0.0, 0.44, -0.08)) / vec3(0.77, 0.55, 0.70)) - 1.0;
  float ear = smoothstep(0.10, 0.40, clear) * smoothstep(0.62, 0.74, p.y) * smoothstep(0.30, 0.44, ax);
  if (ear > 0.0) {
    vec2 set = (side < 0.0 ? uEar.xy : uEar.zw) * ear;
    vec3 root = vec3(side * 0.55, 0.78, -0.08);
    // a flattened ear also slides down the side of the head
    vec3 e = q - root - vec3(-side * 0.02, 0.09, 0.03) * max(set.y, 0.0);
    float a = side * set.x, ca = cos(a), sa = sin(a);
    e.xz = vec2(ca * e.x + sa * e.z, -sa * e.x + ca * e.z);
    float f = -side * set.y * 0.75, cf = cos(f), sf = sin(f);
    e.xy = vec2(cf * e.x - sf * e.y, sf * e.x + cf * e.y);
    float b = -set.y * 0.55, cb = cos(b), sb = sin(b);
    e.yz = vec2(cb * e.y - sb * e.z, sb * e.y + cb * e.z);
    q = root + e;
  }
  return q;
}

vec3 head(vec3 q, float share) {
  vec3 turned = uHead * (q - NECK) + NECK + vec3(0.0, 0.0, uPush);
  return mix(q, turned, share);
}

vec3 torso(vec3 q) {
  float chest = blob(q, vec3(0.0, -1.15, 0.25), 0.85);
  q.z += chest * 0.050 * uTorso.w;
  q.y += 0.020 * uTorso.w * smoothstep(-1.9, -0.9, q.y);
  float reach = smoothstep(0.35, 0.95, abs(q.x)) * smoothstep(-0.05, -0.45, q.y);
  q.y += reach * (q.x < 0.0 ? uShoulder.x : uShoulder.y);
  // the feet are far below the frame, so the body leans about a point under it
  float roll = -uTorso.x * 0.42, c = cos(roll), s = sin(roll);
  q.y += 2.6; q.xy = vec2(c * q.x - s * q.y, s * q.x + c * q.y); q.y -= 2.6;
  c = cos(uTorso.y); s = sin(uTorso.y);
  q.xz = vec2(c * q.x + s * q.z, -s * q.x + c * q.z);
  q.y += 2.6; c = cos(uTorso.z); s = sin(uTorso.z);
  q.yz = vec2(c * q.y - s * q.z, s * q.y + c * q.z); q.y -= 2.6;
  return q;
}

float headShare(vec3 p) { return smoothstep(-0.78, -0.34, p.y); }
vec3 pose(vec3 p) { return torso(head(face(p), headShare(p))); }

vec4 lens(vec3 p) {
  float depth = ${g(T)} - p.z;
  vec2 xy = vec2(p.x, p.y - ${g(G)}) * ${g(300/512*T)};
  xy = xy * uZoom + vec2(0.0, uLift) * depth;
  return vec4(xy.x / uAspect, xy.y, (depth - 9.0) / 4.0 * depth, depth);
}
vec2 portrait(vec3 p) {
  float k = ${g(T*300/1024)} / (${g(T)} - p.z);
  return vec2(0.502 + p.x * k, 0.5 - (p.y - ${g(G)}) * k);
}
`,Z=`
uniform sampler2D uFurMap;
vec3 coat(vec3 p, vec2 at) {
  vec3 c = texture(uFurMap, at).rgb;
  c *= mix(0.50, 1.80, smoothstep(0.09, 0.42, dot(c, vec3(0.33))));
  // the throat is dark, whatever pale chin the portrait has in front of it
  float throat = smoothstep(-0.22, -0.38, p.y) * smoothstep(0.60, 0.44, p.z) * smoothstep(0.62, 0.48, abs(p.x));
  c = mix(c, vec3(0.017, 0.012, 0.011), throat * 0.94);
  float lip = abs(p.y - (-0.172 + 0.55 * p.x * p.x)) + 0.5 * smoothstep(0.195, 0.250, abs(p.x)) + step(p.z, 0.55);
  return c * mix(0.07, 1.0, smoothstep(0.016, 0.042, lip));
}
`,He=`
uniform float uGlow;
const vec3 KEY = vec3(-0.2700, 0.4900, 0.8288);
const vec3 KEY_COLOR = vec3(1.00, 0.93, 0.85);
const vec3 RIM_L = vec3(-0.7970, 0.4210, -0.4330);
const vec3 RIM_R = vec3(0.7900, 0.3700, -0.4890);
const vec3 RIM_COLOR = vec3(0.80, 0.91, 1.00);
const vec3 GLOW = vec3(0.25, 0.85, 1.00);

vec3 sky(vec3 d) {
  return mix(vec3(0.16, 0.14, 0.14), vec3(0.46, 0.50, 0.58), 0.5 + 0.5 * d.y);
}
float softbox(vec3 r, vec3 c, float size, float edge) {
  return smoothstep(size - edge, size + edge, dot(r, c));
}
/** What a mirror would see: two strips behind, a window in front. */
vec3 studio(vec3 r) {
  return sky(r) * 0.35 + KEY_COLOR * 2.6 * softbox(r, KEY, 0.90, 0.06)
    + RIM_COLOR * 3.0 * (softbox(r, RIM_L, 0.86, 0.10) + softbox(r, RIM_R, 0.86, 0.10));
}
vec3 develop(vec3 c) {
  c = max(c, 0.0);
  c = c * (1.0 + c * 0.18) / (1.0 + c * 0.55);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`,J=`#version 300 es
precision highp float;
precision highp int;
`,U=J+Ye,V=J+`out vec4 color;
`+He,je=U+`
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aFur;
layout(location = 2) in vec4 aNormal;
uniform float uRange, uPart;
out vec3 vPos, vNormal, vRest; out vec2 vFur; out float vInside;
void main() {
  vec3 p = aPos * uRange, m = aNormal.xyz;
  vec3 q = p;
  // tongue and lower teeth sit on the jaw, upper teeth on the skull
  if (uPart > 1.5) {
    float jaw = uPart < 3.5 ? 1.0 : 0.0;
    float turn = 0.40 * uMouth.x * jaw, c = cos(turn), s = sin(turn);
    if (uPart < 2.5) { q.y += 0.045 * uMouth.x * smoothstep(0.55, 0.95, p.z) * (1.0 - uMouth.y); q.x *= 1.0 - 0.25 * uMouth.y; }
    vec3 r = q - HINGE;
    q = HINGE + vec3(r.x, c * r.y - s * r.z, s * r.y + c * r.z);
    vNormal = vec3(m.x, c * m.y - s * m.z, s * m.y + c * m.z);
    q = torso(head(q, 1.0));
    vNormal = uHead * vNormal;
  } else {
    float e = 0.01;
    vec3 t = normalize(cross(m, abs(m.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), b = cross(m, t);
    q = pose(p);
    vec3 n1 = cross(pose(p + t * e) - q, pose(p + b * e) - q);
    vNormal = normalize(dot(n1, n1) > 1e-14 ? n1 : m);
  }
  vPos = q; vRest = p; vFur = aFur; vInside = aNormal.w;
  gl_Position = lens(q);
}`,Ke=V+`
in vec3 vPos, vNormal, vRest; in vec2 vFur; in float vInside;
${Z}
uniform float uPart, uOpen;
vec2 portrait(vec3 p) {
  float k = ${g(T*300/1024)} / (${g(T)} - p.z);
  return vec2(0.502 + p.x * k, 0.5 - (p.y - ${g(G)}) * k);
}
void main() {
  vec3 nn = normalize(vNormal), v = normalize(vec3(0.0, ${g(G)}, ${g(T)}) - vPos);
  vec3 base; float gloss = 0.0, tight = 40.0, ao = vFur.y;
  if (uPart < 0.5) {
    base = coat(vRest, portrait(vRest));
    base *= mix(0.55, 0.95, smoothstep(0.06, 0.0, vFur.x));
    if (vInside > 0.5) { base = vec3(0.10, 0.018, 0.018) * smoothstep(0.02, 0.30, uOpen) * smoothstep(0.210, 0.130, abs(vRest.x)); ao *= mix(0.25, 1.0, smoothstep(0.45, 0.95, vRest.z)); gloss = 0.10; }
    float lip = abs(vRest.y - (-0.172 + 0.55 * vRest.x * vRest.x));
    float onLip = smoothstep(0.030, 0.008, lip) * smoothstep(0.250, 0.205, abs(vRest.x)) * step(0.64, vRest.z);
    base = mix(base, vec3(0.020, 0.012, 0.012), onLip * 0.92); gloss = max(gloss, onLip * 0.16);
  } else if (uPart < 1.5) {
    float grain = noise(vRest.xy * 190.0) * 0.6 + noise(vRest.xy * 90.0 + 7.0) * 0.4;
    nn = normalize(nn + (vec3(noise(vRest.xy * 150.0), noise(vRest.yx * 150.0 + 3.0), 0.5) - 0.5) * 0.14);
    base = vec3(0.022, 0.017, 0.017) * (0.7 + 0.6 * grain); gloss = 0.36; tight = 26.0;
  } else if (uPart < 2.5) {
    float groove = smoothstep(0.012, 0.0, abs(vRest.x));
    base = vec3(0.46, 0.13, 0.12) * (1.0 - 0.35 * groove) * (0.85 + 0.3 * noise(vRest.xz * 110.0));
    gloss = 0.22; ao *= smoothstep(0.42, 0.90, vRest.z) * 0.9 + 0.05;
  } else {
    base = vec3(0.68, 0.61, 0.50); gloss = 0.35; tight = 70.0; ao *= 0.35 + 0.35 * uOpen;
  }
  float wrap = max((dot(nn, KEY) + 0.25) / 1.25, 0.0);
  vec3 light = sky(nn) * ao + KEY_COLOR * 1.15 * wrap * ao;
  light += RIM_COLOR * 0.9 * (max(dot(nn, RIM_L), 0.0) + max(dot(nn, RIM_R), 0.0)) * step(uPart, 1.5);
  vec3 h = normalize(KEY + v);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(nn, v), 0.0), 5.0);
  vec3 c = base * light + gloss * ao * (KEY_COLOR * pow(max(dot(nn, h), 0.0), tight) * 1.7 + studio(reflect(-v, nn)) * (0.10 + fres * 0.5));
  color = vec4(develop(c), 1.0);
}`,We=U+`
layout(location = 0) in vec3 aRoot;
layout(location = 1) in vec2 aFur;
layout(location = 2) in vec4 aNormal;
layout(location = 3) in vec4 aFlow;
layout(location = 4) in vec4 aRand;
uniform float uRange, uWidth;
uniform vec3 uDrag;
${Z}
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim;
void main() {
  float row = float(gl_VertexID >> 1), along = row / 4.0;
  float edge = gl_VertexID == 8 ? 0.0 : (gl_VertexID % 2 == 0 ? -1.0 : 1.0);
  vec3 p = aRoot * uRange, m = aNormal.xyz;
  float len = aFur.x * 0.255 * (0.62 + 0.62 * aRand.x);
  float fluff = smoothstep(0.03, 0.16, aFur.x * 0.255);
  // the ruff hangs in locks, not in an even brush
  len *= 1.0 + 0.32 * smoothstep(0.13, 0.24, aFur.x * 0.255) * sin(p.y * 41.0 + 4.0 * sin(p.x * 13.0 + p.z * 9.0));
  vec3 across = cross(m, aFlow.xyz);
  // tufts: neighbours lean the same way
  float tuft = sin(p.x * 31.0 + p.y * 17.0) * 0.5 + sin(p.y * 37.0 - p.z * 23.0) * 0.5;
  vec3 comb = normalize(aFlow.xyz + across * ((aRand.y - 0.5) * 0.75 + tuft * 0.30));
  vec3 rise = normalize(m * mix(0.55, 0.95, fluff) + comb * 0.75);
  vec3 fall = normalize(m * mix(0.10, 0.34, aRand.z) + comb);

  vec3 root = pose(p);
  float e = 0.02;
  vec3 up = normalize(pose(p + rise * e) - root), out_ = normalize(pose(p + fall * e) - root);
  float bend = along * along;
  vec3 lag = uDrag * len * 5.0;
  vec3 q = root + (up * (along - 0.5 * bend) + out_ * bend * 0.62) * len + lag * bend;
  vec3 tangent = normalize(up * (1.0 - along) + out_ * 1.24 * along + lag / max(len, 0.01) * 2.0 * along);
  vec3 v = normalize(vec3(0.0, ${g(G)}, ${g(T)}) - q);
  vec3 sideways = normalize(cross(tangent, v));
  float width = uWidth * (0.75 + 0.5 * aRand.w) * (1.0 - 0.85 * along * along) * mix(0.75, 1.15, fluff);
  q += sideways * edge * width;

  // a long hair ends where the portrait shows another colour: that is how the ruff gets its pale fringe
  vec3 end = p + (rise * 0.4 + fall * 0.6) * len;
  vec3 base = mix(coat(p, portrait(p)), coat(p, portrait(end)), along * along * fluff * 0.85);
  float grey = dot(base, vec3(0.3, 0.6, 0.1));
  base *= mix(0.72, 1.36, aRand.w * aRand.w + 0.15 * tuft);
  // guard hairs: here and there a dark or a pale one
  base = mix(base, vec3(grey) * 1.9 + 0.05, step(0.93, aRand.x) * 0.45);
  base *= mix(0.42, 1.16, smoothstep(0.0, 0.75, along));
  vColor = base; vTangent = tangent; vNormal = normalize(pose(p + m * e) - root); vPos = q; vAlong = along; vAo = aFur.y;
  // the cheeks stand between the lamps behind and the muzzle
  vRim = 1.0 - 0.88 * smoothstep(0.58, 0.34, abs(p.x)) * smoothstep(0.34, 0.06, p.y);
  vRim *= mix(0.55, 1.0, fluff);
  // skin stretched by a folded ear turns to the lamps behind, the hair lying on it does not
  float fold = max(p.x < 0.0 ? uEar.y : uEar.w, 0.0);
  vRim *= 1.0 - min(fold * 1.6, 0.92) * smoothstep(0.62, 0.80, p.y) * smoothstep(0.74, 0.56, abs(p.x)) * smoothstep(0.22, 0.36, abs(p.x));
  gl_Position = lens(q);
}`,ie=V+`
in vec3 vColor, vTangent, vNormal, vPos; in float vAlong, vAo, vRim;
float strand(vec3 t, vec3 l, vec3 v, float power) {
  float th = dot(t, normalize(l + v));
  return pow(max(1.0 - th * th, 0.0), power);
}
void main() {
  vec3 t = normalize(vTangent), nn = normalize(vNormal), v = normalize(vec3(0.0, ${g(G)}, ${g(T)}) - vPos);
  float ao = mix(vAo * vAo, 1.0, 0.25 * vAlong);
  float lit = max((dot(nn, KEY) + 0.35) / 1.35, 0.0);
  float across = sqrt(max(1.0 - dot(t, KEY) * dot(t, KEY), 0.0));
  vec3 c = vColor * (sky(nn) * 0.95 * ao + KEY_COLOR * 1.30 * lit * mix(0.55, 1.0, across) * ao);
  c += KEY_COLOR * (0.010 + vColor * 0.62) * strand(normalize(t + nn * 0.12), KEY, v, 34.0) * lit * ao * vAlong;
  // light from behind shines through the tips: this is what separates fur from the backdrop
  float thin = pow(1.0 - max(dot(nn, v), 0.0), 3.4) * vAlong;
  float left = max(dot(nn, RIM_L) + 0.30, 0.0), right = max(dot(nn, RIM_R) + 0.30, 0.0);
  c += RIM_COLOR * (vColor * 2.2 + 0.20) * thin * (left * left + right * right) * 7.5 * vRim;
  // the collar lights the throat
  float near = smoothstep(-0.12, -0.66, vPos.y) * smoothstep(0.15, 0.62, abs(vPos.x));
  c += GLOW * near * uGlow * (vColor * 1.6 + 0.012);
  color = vec4(develop(c), 1.0);
}`,$e=U+`
layout(location = 0) in vec2 aGrid;
uniform vec3 uCentre; uniform mat3 uFrame;
out vec3 vLocal, vPos;
void main() {
  float a = aGrid.x * 1.45, b = aGrid.y * 1.45;
  vec3 d = vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b));
  vLocal = d;
  vPos = torso(head(uCentre + uFrame * d * ${g(de)}, 1.0));
  gl_Position = lens(vPos);
}`,Xe=V+`
in vec3 vLocal, vPos;
uniform vec3 uCentre; uniform mat3 uFrame, uHeadF;
uniform vec4 uLook;  // gaze x, gaze y, pupil, side
uniform vec2 uLids;  // margins, as elevation angles
void main() {
  vec3 d = normalize(vLocal);
  vec3 v = normalize(vec3(0.0, ${g(G)}, ${g(T)}) - vPos);
  vec3 lv = normalize(transpose(uHeadF * uFrame) * v);
  float cx = cos(uLook.x), sx = sin(uLook.x), cy = cos(uLook.y), sy = sin(uLook.y);
  vec3 axis = vec3(sx * cy, sy, cx * cy);
  vec3 right = normalize(cross(vec3(0, 1, 0), axis)), up = cross(axis, right);
  // refraction: walk from the surface to the iris plane along a bent ray
  float dome = 0.71;
  vec3 into = normalize(-lv - d * 0.45);
  float reach = clamp((dot(d, axis) - dome) / max(-dot(into, axis), 0.25), 0.0, 0.4);
  vec3 hit = dot(d, axis) > dome ? d + into * reach : d;
  vec2 iris = vec2(dot(hit, right), dot(hit, up));
  float r = length(iris), rim = 0.70, angle = atan(iris.y, iris.x);
  float pupil = mix(0.18, 0.42, uLook.z);
  float fibre = noise(vec2(angle * 9.0 + 20.0, r * 5.0)) * 0.6 + noise(vec2(angle * 26.0 + 60.0, r * 9.0)) * 0.4;
  float t = clamp((r - pupil) / (rim - pupil), 0.0, 1.0);
  vec3 iriscolor = mix(vec3(0.105, 0.026, 0.019), vec3(0.040, 0.009, 0.009), smoothstep(0.05, 0.85, t));
  iriscolor *= 0.62 + 0.85 * fibre;
  iriscolor *= 0.70 + 0.95 * smoothstep(0.35, -0.55, dot(normalize(iris + 1e-4), vec2(-0.35, 0.93))) ;
  iriscolor *= smoothstep(1.02, 0.80, t);
  float soft = 0.02 + fwidth(r);
  vec3 white = vec3(0.085, 0.060, 0.056) * (1.0 - 0.45 * smoothstep(0.75, 1.0, length(d.xy)));
  vec3 base = mix(iriscolor, white, smoothstep(rim - soft, rim + soft, r));
  base = mix(vec3(0.004), base, smoothstep(pupil - soft, pupil + soft, r));
  // the upper lid shades what is under it
  float elevation = atan(d.y, max(d.z, 0.05));
  float shade = smoothstep(uLids.x + 0.02, uLids.x - 0.42, elevation) * 0.80 + 0.20;
  float corner = smoothstep(0.92, 0.45, abs(d.x));
  vec3 nn = normalize(uHeadF * uFrame * d);
  vec3 c = base * (sky(nn) + KEY_COLOR * 1.5 * max(dot(nn, KEY) * 0.6 + 0.4, 0.0)) * shade * mix(0.35, 1.0, corner);
  // The spark of attention. A true reflection would slide over the pupil as the head turns
  // and blind the eye, so it mostly travels with the iris, the way animators cheat it.
  vec2 window = (iris - vec2(-0.235, 0.265) + 0.22 * uLook.xy) / vec2(0.135, 0.125);
  float spark = smoothstep(1.18, 0.78, pow(pow(abs(window.x), 4.0) + pow(abs(window.y), 4.0), 0.25));
  c += KEY_COLOR * 1.7 * spark * smoothstep(uLids.x + 0.05, uLids.x - 0.10, elevation) * step(0.0, dot(d, axis));
  c += vec3(0.75, 0.88, 1.0) * 0.10 * smoothstep(0.15, 0.03, length(iris - vec2(0.26, -0.30)));
  c += RIM_COLOR * 0.10 * pow(1.0 - max(dot(nn, v), 0.0), 3.0);
  // wet line along the lower lid
  c += vec3(0.5) * smoothstep(0.055, 0.015, abs(elevation - uLids.y - 0.035)) * corner * 0.30;
  color = vec4(develop(c), 1.0);
}`,fe=`
uniform vec3 uCentre; uniform mat3 uFrame;
uniform vec2 uLids; uniform float uUpper;
/** A point of the lid in the eye's own frame: across -1…1, from the root 0 to the edge 1. */
vec3 lid(vec2 at) {
  float a = at.x * 1.02;
  float almond = pow(max(1.0 - pow(abs(at.x), 2.4), 0.0), 0.85);
  float margin = mix(-0.16 - 0.10 * almond, uUpper > 0.5 ? uLids.x : uLids.y, almond);
  float theta = mix(uUpper > 0.5 ? 1.75 : -1.65, margin, at.y);
  float radius = ${g(de)} * (1.055 + 0.050 * sin(at.y * 3.1416) + 0.018 * at.y);
  return vec3(sin(a), cos(a) * sin(theta), cos(a) * cos(theta)) * radius;
}
`,Ze=U+fe+`
layout(location = 0) in vec2 aGrid; // as in lid(), then past 1 the rolled edge
out vec3 vPos, vNormal; out vec2 vGrid;
void main() {
  float roll = max(aGrid.y - 1.0, 0.0);
  vec3 p = lid(vec2(aGrid.x, min(aGrid.y, 1.0)));
  p *= 1.0 - roll * 0.10;
  vNormal = uHead * uFrame * normalize(normalize(p) + vec3(0.0, (uUpper > 0.5 ? -0.8 : 0.8) * roll, 0.0));
  vPos = torso(head(uCentre + uFrame * p, 1.0));
  vGrid = aGrid;
  gl_Position = lens(vPos);
}`,Je=U+Z+fe+`
layout(location = 0) in vec4 aSeed;
uniform float uWidth;
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim;
void main() {
  float along = float(gl_VertexID >> 1) / 4.0;
  float edge = gl_VertexID == 8 ? 0.0 : (gl_VertexID % 2 == 0 ? -1.0 : 1.0);
  vec2 at = vec2(aSeed.x * 2.1 - 1.05, 0.10 + 0.88 * aSeed.y);
  vec3 p = lid(at), out_ = normalize(p);
  vec3 down = normalize(lid(at + vec2((aSeed.x - 0.5) * 0.25 + (aSeed.z - 0.5) * 0.2, 0.05)) - p);
  float len = 0.050 + 0.035 * aSeed.w;
  // the last row leans out over the eye: lashes
  float lash = smoothstep(0.90, 0.97, at.y) * uUpper;
  vec3 t = normalize(down * mix(1.0, 0.5, lash) + out_ * mix(0.30, 0.9, lash));
  vec3 q = p + (t * along - out_ * 0.25 * along * along) * len;
  vPos = torso(head(uCentre + uFrame * q, 1.0));
  vTangent = uHead * uFrame * t;
  // lit like the brow around it, not like the ball underneath
  vNormal = uHead * uFrame * normalize(out_ + vec3(0.0, 0.1, 1.2));
  vPos += normalize(cross(vTangent, vec3(0.0, 0.0, 1.0))) * edge * uWidth * (1.0 - 0.8 * along);
  vec3 rest = uCentre + uFrame * p;
  vColor = coat(rest, portrait(rest)) * mix(0.42, 0.95, aSeed.z * aSeed.z) * mix(0.5, 1.15, along) * mix(1.0, 0.25, lash);
  vAlong = along * 0.5; vAo = 0.85; vRim = 0.2;
  gl_Position = lens(vPos);
}`,Qe=V+`
in vec3 vPos, vNormal; in vec2 vGrid;
uniform float uUpper;
uniform vec3 uLidColor;
void main() {
  vec3 nn = normalize(vNormal), v = normalize(vec3(0.0, ${g(G)}, ${g(T)}) - vPos);
  float hair = noise(vec2(vGrid.x * 60.0 + vGrid.y * 5.0, vGrid.y * 7.0));
  vec3 base = uLidColor * (0.7 + 0.5 * hair);
  float edge = smoothstep(0.86, 0.97, vGrid.y);
  base = mix(base, vec3(0.012, 0.008, 0.008), edge);
  float lit = max((dot(nn, KEY) + 0.3) / 1.3, 0.0);
  vec3 c = base * (sky(nn) + KEY_COLOR * 1.4 * lit);
  c += KEY_COLOR * 0.02 * pow(max(dot(nn, normalize(KEY + v)), 0.0), 24.0);
  color = vec4(develop(c), 1.0);
}`,et=U+`
layout(location = 0) in vec3 aRoot;
layout(location = 1) in vec4 aSpan; // direction, length
uniform float uWidth; uniform vec3 uDrag;
out float vAlong;
void main() {
  float along = float(gl_VertexID >> 1) / 8.0, edge = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec3 d = aSpan.xyz;
  vec3 p = aRoot + d * aSpan.w * along;
  vec3 root = torso(head(face(aRoot), 1.0));
  vec3 dir = mat3(1.0) * (torso(head(face(aRoot) + d * 0.05, 1.0)) - root) / 0.05;
  vec3 q = root + dir * aSpan.w * along;
  q += vec3(0.0, -0.16, -0.10) * aSpan.w * along * along + uDrag * 1.1 * along * along;
  vec3 v = vec3(0.0, 0.0, 1.0);
  q += normalize(cross(dir, v)) * edge * uWidth * (1.0 - 0.8 * along);
  vAlong = along;
  gl_Position = lens(q);
}`,tt=V+`
in float vAlong;
void main() { color = vec4(develop(mix(vec3(0.30, 0.28, 0.27), vec3(0.62, 0.68, 0.74), vAlong)), 1.0) * mix(0.85, 0.25, vAlong); }`,ot=U+`
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
uniform float uRange;
out vec2 vUv; out vec3 vNormal, vPos;
void main() {
  vec3 p = aPos * uRange;
  vUv = aUv; vNormal = aNormal;
  vPos = torso(p);
  gl_Position = lens(vPos);
}`,st=V+`
in vec2 vUv; in vec3 vNormal, vPos;
uniform sampler2D uSuitMap; uniform float uLamp;
void main() {
  vec3 nn = normalize(vNormal), v = normalize(vec3(0.0, ${g(G)}, ${g(T)}) - vPos);
  if (uLamp > 0.5) { color = vec4(mix(vec3(0.30, 0.86, 0.97), vec3(0.92, 1.0, 1.0), clamp(uGlow * 0.55, 0.0, 1.0)) * min(0.55 + 0.45 * uGlow, 1.0), 1.0); return; }
  // the light is baked; only what slides along the outline as the body turns is live
  float edge = pow(1.0 - max(dot(nn, v), 0.0), 3.0) * smoothstep(0.95, 1.25, abs(vPos.x));
  vec3 c = texture(uSuitMap, vUv).rgb * (1.0 + 0.5 * edge);
  c += RIM_COLOR * edge * 0.9 * (max(dot(nn, RIM_L), 0.0) + max(dot(nn, RIM_R), 0.0));
  c = clamp(c, 0.0, 1.0);
  color = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
}`,it=U+`
uniform vec3 uCentre; uniform vec3 uSpan; // half width, half height, angle
out vec2 vAt;
void main() {
  vec2 at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vAt = at;
  vec2 o = at * uSpan.xy;
  float c = cos(uSpan.z), s = sin(uSpan.z);
  gl_Position = lens(torso(uCentre + vec3(c * o.x - s * o.y, s * o.x + c * o.y, 0.0)));
}`,nt=V+`
in vec2 vAt; uniform float uStrength;
void main() {
  float f = max(1.0 - dot(vAt, vAt), 0.0);
  color = vec4(GLOW * f * f * f * uStrength * uGlow, 0.0);
}`,rt=J+`
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
  gl_Position = vec4(vAt, 0.9999, 1.0);
}`,at=V+`
in vec2 vAt;
const vec3 BACK = vec3(0.150, 0.175, 0.202), EDGE = vec3(0.045, 0.052, 0.062);
void main() {
  float d = length((vAt - vec2(0.0, 0.10)) * vec2(0.92, 1.0));
  vec3 c = mix(BACK, EDGE, smoothstep(0.05, 1.25, d));
  color = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0 + uGlow * 0.0, 1.0);
}`,ne=64e3,lt=1.05,ht=-.012,re=24,ae=700,ct=24,ut=10;function le(s,t,e){const[o,i,r,a,c,d]=[Math.cos(s),Math.sin(s),Math.cos(t),Math.sin(t),Math.cos(e),Math.sin(e)];return new Float32Array([o*c+i*a*d,r*d,-i*c+o*a*d,-o*d+i*a*c,r*c,i*d+o*a*c,i*r,-a,o*r])}function D(s,t,e){const o=s.createProgram();for(const[i,r]of[[s.VERTEX_SHADER,t],[s.FRAGMENT_SHADER,e]]){const a=s.createShader(i);s.shaderSource(a,r),s.compileShader(a),s.attachShader(o,a),s.deleteShader(a)}return s.linkProgram(o),{id:o,at:{}}}function dt(s,t){if(!s.getProgramParameter(t.id,s.LINK_STATUS)){const o=(s.getAttachedShaders(t.id)??[]).map(i=>s.getShaderInfoLog(i));throw new Error(`character shader: ${s.getProgramInfoLog(t.id)} ${o.join(" ")}`)}const e=s.getProgramParameter(t.id,s.ACTIVE_UNIFORMS);for(let o=0;o<e;o++){const{name:i}=s.getActiveUniform(t.id,o);t.at[i]=s.getUniformLocation(t.id,i)}}function he(s,t){const e=s.createTexture();return s.bindTexture(s.TEXTURE_2D,e),s.texImage2D(s.TEXTURE_2D,0,s.SRGB8_ALPHA8,s.RGBA,s.UNSIGNED_BYTE,t),s.generateMipmap(s.TEXTURE_2D),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_MIN_FILTER,s.LINEAR_MIPMAP_LINEAR),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_WRAP_S,s.CLAMP_TO_EDGE),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_WRAP_T,s.CLAMP_TO_EDGE),e}function ft(s,t,e){const o=[],i=[];for(let r=0;r<=t;r++)for(let a=0;a<=s;a++)if(o.push(...e(a/s,r/t)),a<s&&r<t){const c=r*(s+1)+a;i.push(c,c+1,c+s+1,c+1,c+s+2,c+s+1)}return{points:new Float32Array(o),faces:new Uint16Array(i)}}function pt(s,t){const e=s.getContext("webgl2",{antialias:!0,alpha:!1,failIfMajorPerformanceCaveat:!0});if(!e)throw new Error("no WebGL2");const o={backdrop:D(e,rt,at),skin:D(e,je,Ke),hair:D(e,We,ie),eye:D(e,$e,Xe),lid:D(e,Ze,Qe),lash:D(e,Je,ie),whisker:D(e,et,tt),suit:D(e,ot,st),glow:D(e,it,nt)};Object.values(o).forEach(n=>dt(e,n));const i=(n,f)=>{e.bindBuffer(n,e.createBuffer()),e.bufferData(n,f,e.STATIC_DRAW)},r=(n,f,v,x,h,u,m=0)=>{e.enableVertexAttribArray(n),e.vertexAttribPointer(n,f,v,x,h,u),e.vertexAttribDivisor(n,m)},a=n=>{const f=e.createVertexArray();return e.bindVertexArray(f),n(),e.bindVertexArray(null),f},c=n=>{const f=t.parts[n];return{count:f.indices,vao:a(()=>{i(e.ARRAY_BUFFER,new Uint8Array(t.buffers,f.vertex,f.vertices*S)),r(0,3,e.SHORT,!0,S,0),n==="suit"||n==="lights"?(r(1,3,e.BYTE,!0,S,8),r(2,2,e.UNSIGNED_SHORT,!0,S,12)):(r(1,2,e.UNSIGNED_BYTE,!0,S,6),r(2,4,e.BYTE,!0,S,8)),i(e.ELEMENT_ARRAY_BUFFER,new Uint16Array(t.buffers,f.index,f.indices))})}},d=Object.fromEntries(Object.keys(t.parts).map(n=>[n,c(n)])),_=a(()=>{i(e.ARRAY_BUFFER,Ae(t,ne)),r(0,3,e.SHORT,!0,B,0,1),r(1,2,e.UNSIGNED_BYTE,!0,B,6,1),r(2,4,e.BYTE,!0,B,8,1),r(3,4,e.BYTE,!0,B,12,1),r(4,4,e.UNSIGNED_BYTE,!0,B,16,1)}),b=ke(),k=a(()=>{i(e.ARRAY_BUFFER,b),r(0,3,e.FLOAT,!1,28,0,1),r(1,4,e.FLOAT,!1,28,12,1)}),q=(n,f,v)=>{const{points:x,faces:h}=ft(n,f,v);return{count:h.length,vao:a(()=>{i(e.ARRAY_BUFFER,x),r(0,2,e.FLOAT,!1,8,0),i(e.ELEMENT_ARRAY_BUFFER,h)})}},P=q(re,re,(n,f)=>[n*2-1,f*2-1]),z=q(ct,ut,(n,f)=>[n*2-1,f*1.25]),F=a(()=>{i(e.ARRAY_BUFFER,Ee(ae)),r(0,4,e.FLOAT,!1,16,0,1)}),I=e.createVertexArray(),y=he(e,t.fur),E=he(e,t.suit);let L=1,R=s.width;return{draw:n=>{const f=le(n.yaw,n.pitch,-n.roll),v=({id:m,at:p})=>(e.useProgram(m),e.uniform4f(p.uTorso,n.sway,n.twist,n.lean,n.breath),e.uniform2f(p.uShoulder,n.shoulderL,n.shoulderR),e.uniformMatrix3fv(p.uHead,!1,f),e.uniformMatrix3fv(p.uHeadF,!1,f),e.uniform1f(p.uPush,n.push),e.uniform4f(p.uMouth,n.jaw,n.round,n.wide,n.upperLip),e.uniform4f(p.uSmile,n.smileL,n.smileR,n.press,n.sniff),e.uniform4f(p.uBrow,n.browInL,n.browOutL,n.browInR,n.browOutR),e.uniform4f(p.uEar,n.earSwivelL,n.earFoldL,n.earSwivelR,n.earFoldR),e.uniform1f(p.uCheek,n.squint),e.uniform1f(p.uAspect,1),e.uniform1f(p.uZoom,lt),e.uniform1f(p.uLift,ht),e.uniform1f(p.uGlow,n.glow),e.uniform1f(p.uRange,t.range),e.uniform3f(p.uDrag,n.dragX,n.dragY,0),e.uniform1i(p.uFurMap,0),e.uniform1i(p.uSuitMap,1),p),x=({vao:m,count:p})=>{e.bindVertexArray(m),e.drawElements(e.TRIANGLES,p,e.UNSIGNED_SHORT,0)};e.viewport(0,0,R,R),e.enable(e.DEPTH_TEST),e.depthMask(!0),e.disable(e.BLEND),e.clear(e.DEPTH_BUFFER_BIT),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,y),e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D,E);let h=v(o.suit);e.uniform1f(h.uLamp,0),x(d.suit),e.uniform1f(h.uLamp,1),x(d.lights),h=v(o.skin),e.uniform1f(h.uOpen,n.jaw),["head","nose","tongue","lower","upper"].forEach((m,p)=>{e.uniform1f(h.uPart,p),x(d[m])}),h=v(o.hair);const u=Math.round(ne*L);e.uniform1f(h.uWidth,Math.max(.0048/Math.sqrt(L),1.15/R)),e.bindVertexArray(_),e.drawArraysInstanced(e.TRIANGLE_STRIP,0,9,u);for(const m of[-1,1]){const p=m<0?n.lidL:n.lidR,Y=le(m*.09,-.02,m*-.1),K=[-.16+.7*p,-.16-(.46-.3*n.squint)*Math.min(p,1)],H=N=>{e.uniform3f(N.uCentre,m*$[0],$[1],$[2]),e.uniformMatrix3fv(N.uFrame,!1,Y),e.uniform2f(N.uLids,K[0],K[1])};h=v(o.eye),H(h),e.uniform4f(h.uLook,n.gazeX+m*.015,n.gazeY,n.pupil,m),x(P),h=v(o.lid),H(h),e.uniform3f(h.uLidColor,.022,.015,.013);for(const N of[0,1])e.uniform1f(h.uUpper,N),x(z);h=v(o.lash),H(h),e.uniform1f(h.uWidth,Math.max(.0042,1.15/R)),e.bindVertexArray(F);for(const N of[0,1])e.uniform1f(h.uUpper,N),e.drawArraysInstanced(e.TRIANGLE_STRIP,0,9,ae)}h=v(o.backdrop),e.bindVertexArray(I),e.depthFunc(e.LEQUAL),e.drawArrays(e.TRIANGLES,0,3),e.enable(e.BLEND),e.depthMask(!1),e.blendFunc(e.ONE,e.ONE_MINUS_SRC_ALPHA),h=v(o.whisker),e.uniform1f(h.uWidth,Math.max(.0035,1.7/R)),e.bindVertexArray(k),e.drawArraysInstanced(e.TRIANGLE_STRIP,0,18,b.length/7),e.blendFunc(e.ONE,e.ONE),h=v(o.glow),e.bindVertexArray(I);for(const[m,p,Y,K,H,N,pe]of t.glows)e.uniform3f(h.uCentre,m,p,Y),e.uniform3f(h.uSpan,K,H,N),e.uniform1f(h.uStrength,pe),e.drawArrays(e.TRIANGLE_STRIP,0,4);e.bindVertexArray(null)},setDetail:n=>{L=n},resize:n=>{R=s.width=s.height=n},dispose:()=>{var n;return(n=e.getExtension("WEBGL_lose_context"))==null?void 0:n.loseContext()}}}const vt=.05;async function gt(s,{source:t,status:e,bus:o},i,r){const a=await Le(i);i.throwIfAborted();const c=pt(s,a);a.fur.close(),a.suit.close();const d=new ze(o),_=new Be,b=new Ge(matchMedia("(pointer: coarse)").matches?1:0);let k="resting",q=0,P=performance.now(),z=!0,F=!1;const I=()=>{c.setDetail(b.quality.hair);const v=Math.min(devicePixelRatio||1,b.quality.density);c.resize(Math.max(64,Math.round(s.clientWidth*v)))},y=()=>{F||(F=!0,cancelAnimationFrame(q),d.release(),n.disconnect(),f.disconnect(),s.removeEventListener("webglcontextlost",L),c.dispose())},E=v=>{F||(y(),r(v))},L=()=>E("the browser took the WebGL context away"),R=(v,x)=>{k=d.at(x,e());const h=t(),u=_.update(v,{mood:k,interruptions:d.interruptions,voice:h&&ge(h),shape:h?we(h):"MBP",heard:d.heard});z&&c.draw(u)},M=()=>{if(F)return;q=requestAnimationFrame(M);const v=performance.now(),x=v-P;P=v;const h=z?b.frame(x):"keep";if(h==="stop")return E("too slow on this device");h==="lower"&&I();try{R(Math.min(x/1e3,vt),v)}catch(u){E(u instanceof Error?u.message:String(u))}},n=new ResizeObserver(()=>{F||(I(),R(0,performance.now()))}),f=new IntersectionObserver(([v])=>{z=v.isIntersecting});return s.addEventListener("webglcontextlost",L),I(),R(0,P),n.observe(s),f.observe(s),q=requestAnimationFrame(M),{get mood(){return k},get fps(){return b.fps},dispose:y}}export{gt as openStage};
