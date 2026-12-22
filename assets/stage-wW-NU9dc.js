var Ke=Object.defineProperty;var je=(o,e,t)=>e in o?Ke(o,e,{enumerable:!0,configurable:!0,writable:!0,value:t}):o[e]=t;var h=(o,e,t)=>je(o,typeof e!="symbol"?e+"":e,t);import{c as P,s as Q,F as ne,S as J,a as Ht,b as Xe,e as Rt,m as W,d as et,r as $,f as U,g as it,h as We,l as zt,i as Te,u as q,j as at,k as Et,n as $e,o as Se,p as ft,q as Pt,t as Ze,B as At,v as vt,T as ae,w as Qe,x as Je}from"./index-BzOz1F7y.js";const qt={yaw:0,pitch:0,roll:0,push:0,crane:0,sway:0,twist:0,lean:0,shoulderL:0,shoulderR:0,breath:.3,jaw:0,round:0,wide:0,upperLip:0,press:0,smileL:.25,smileR:.25,lidL:1,lidR:1,squint:.1,gazeX:0,gazeY:0,pupil:.45,browInL:0,browOutL:0,browInR:0,browOutR:0,earSwivelL:0,earFoldL:0,earSwivelR:0,earFoldR:0,sniff:0,glow:1,dragX:0,dragY:0,dragZ:0};class tt{constructor(e,t,s=1){h(this,"velocity",0);this.value=e,this.speed=t,this.damping=s}to(e,t){const s=Math.max(1,Math.ceil(t/.008)),i=t/s;for(let n=0;n<s;n++)this.velocity+=(this.speed*this.speed*(e-this.value)-2*this.damping*this.speed*this.velocity)*i,this.value+=this.velocity*i;return this.value}}const st=(o,e,t,s)=>e+(o-e)*Math.exp(-s/t),z=(o,e)=>Q(0,e,o)*(1-Q(e,1,o)),to={resting:{lidL:.8,lidR:.8,smileL:.4,smileR:.34,squint:.12,pupil:.5,glow:.8,earSwivelL:.1,earSwivelR:.12,pitch:.01},listening:{lidL:.9,lidR:.9,smileL:.5,smileR:.44,squint:.14,pupil:.62,glow:1,push:.03,lean:.01,browInL:.12,browInR:.1,browOutL:.1,browOutR:.05,earSwivelL:-.06,earSwivelR:-.06,earFoldL:-.06,earFoldR:-.06},hearing:{lidL:.94,lidR:.94,smileL:.36,smileR:.3,squint:.16,pupil:.74,glow:1.12,push:.07,lean:.022,browInL:.26,browInR:.18,browOutL:.24,browOutR:.08,earSwivelL:-.16,earSwivelR:-.16,earFoldL:-.12,earFoldR:-.12},thinking:{lidL:.82,lidR:.74,smileL:.62,smileR:.24,press:.4,squint:.34,pupil:.42,glow:1,push:-.03,lean:-.012,pitch:-.05,browInL:.42,browOutL:.62,browInR:-.42,browOutR:-.12,earSwivelL:.1,earFoldL:.02,earSwivelR:.46,earFoldR:.2},speaking:{lidL:.88,lidR:.88,smileL:.48,smileR:.42,squint:.16,pupil:.58,glow:1.05,push:.02,browInL:.08,browInR:.08,browOutL:.1,browOutR:.08,earSwivelL:.06,earSwivelR:.08},troubled:{lidL:.7,lidR:.72,smileL:-.22,smileR:-.1,squint:.1,pupil:.5,glow:.35,push:-.02,lean:-.008,pitch:.05,roll:-.06,browInL:.72,browInR:.62,browOutL:-.3,browOutR:-.22,earSwivelL:.34,earSwivelR:.3,earFoldL:.46,earFoldR:.4,shoulderL:-.012,shoulderR:-.012}},eo={AI:{jaw:.78,round:0,wide:.3,upperLip:.25,press:0},L:{jaw:.5,round:0,wide:.55,upperLip:.3,press:0},O:{jaw:.56,round:.95,wide:0,upperLip:0,press:0},FV:{jaw:.2,round:0,wide:.4,upperLip:.55,press:.8},MBP:{jaw:.1,round:.2,wide:0,upperLip:0,press:1}},re=.1,oo=.5,le=.42,ke={roll:[5.5,.85],push:[5,1],sway:[2.4,.95],twist:[2.8,.9],lean:[3.2,.95],shoulderL:[6,.9],shoulderR:[5.4,.9],squint:[9,1],smileL:[7,.95],smileR:[6.2,.95],press:[16,1],pupil:[3.2,1],glow:[7,1],browInL:[15,.75],browOutL:[13,.75],browInR:[14,.78],browOutR:[12,.78],earSwivelL:[14,.55],earFoldL:[15,.55],earSwivelR:[13,.55],earFoldR:[14,.55]},he=Object.keys(ke);class so{constructor(e=Math.random){h(this,"pose",{...qt});h(this,"phrases",0);h(this,"beats",0);h(this,"force",0);h(this,"springs",Object.fromEntries(he.map(e=>[e,new tt(qt[e],...ke[e])])));h(this,"yaw",new tt(0,7.5,.86));h(this,"pitch",new tt(0,8.5,.8));h(this,"dragX",new tt(0,13,.32));h(this,"dragY",new tt(0,13,.32));h(this,"mood","resting");h(this,"moodAge",0);h(this,"seenInterruptions",null);h(this,"gestures",[]);h(this,"time",0);h(this,"aim",{x:0,y:0});h(this,"look",{x:0,y:0});h(this,"onVisitor",!0);h(this,"nextLook",1.2);h(this,"side",1);h(this,"nextBlink",1.6);h(this,"blinkAge",1/0);h(this,"blinkDepth",1);h(this,"blinkAgain",!1);h(this,"lungs",.3);h(this,"breathAge",0);h(this,"breathLength",4.2);h(this,"nextShift",3);h(this,"stand",{sway:0,twist:0,shoulderL:0,shoulderR:0});h(this,"nextFlick",4);h(this,"nextSniff",7);h(this,"jaw",0);h(this,"lips",{round:0,wide:0,upperLip:0,press:0});h(this,"loud",0);h(this,"slow",0);h(this,"quiet",0);h(this,"nextBeat",0);h(this,"carriage",{yaw:0,roll:0,pitch:0});h(this,"heardSlow",0);h(this,"spokenFor",0);h(this,"silentFor",0);h(this,"nextNod",0);h(this,"nextAttend",0);h(this,"lidL",.8);h(this,"lidR",.8);this.random=e}update(e,t,s=null){const n=s&&(t.mood==="thinking"||t.mood==="resting")?{...t,mood:"listening"}:t;s&&this.lookAtVisitor(.4),this.time+=e,this.moodAge+=e,n.mood!==this.mood&&this.turnTo(n.mood),this.seenInterruptions!==null&&n.interruptions>this.seenInterruptions&&this.startle(),this.seenInterruptions=n.interruptions,this.listen(n,e),this.speak(n,e),this.fidget(e),this.aimEyes(e);const a=this.compose(s==null?void 0:s.face),r=this.pose;for(const l of he)r[l]=this.springs[l].to(a[l],e);this.turnHead(a,e),this.blink(a,e),this.breathe(n,e),r.jaw=this.jaw,r.round=this.lips.round,r.wide=this.lips.wide,r.upperLip=this.lips.upperLip,r.press=P(Math.max(this.lips.press,r.press),0,1),r.sniff=a.sniff,r.pupil=P(r.pupil,0,1),r.glow=Math.max(0,r.glow);for(const[l,u]of Object.entries((s==null?void 0:s.jolt)??{}))r[l]=l==="jaw"||l==="wide"?Math.max(r[l],u):r[l]+u;return r}between(e,t){return e+(t-e)*this.random()}play(e,t){this.gestures.push({age:0,length:e,at:t})}turnTo(e){const t=this.mood;this.mood=e,this.moodAge=0,this.gestures=this.gestures.filter(s=>s.age/s.length>.4),this.nextLook=this.time+this.between(.05,.25),t==="resting"&&e!=="troubled"?(this.lookAtVisitor(2.5),this.flashBrows(.8),this.nod(.11,.62)):e==="thinking"?this.side=this.random()<.72?this.side:-this.side:e==="speaking"?(this.quickBreath(),this.phrases+=1,t==="thinking"&&this.flashBrows(.45),this.random()<.6&&this.triggerBlink()):e==="listening"&&t==="speaking"?(this.lookAtVisitor(3),this.play(.9,s=>({pitch:-.045*z(s,.4),browInL:.35*z(s,.35),browInR:.3*z(s,.4)}))):e==="troubled"&&(this.aim={x:.1,y:-.26},this.onVisitor=!1,this.nextLook=this.time+1.5,this.play(1.5,s=>{const i=z(s,.35);return{shoulderL:.055*i,shoulderR:.048*i,roll:-.05*i}}))}startle(){this.lookAtVisitor(2.2),this.play(.95,e=>{const t=z(e,.11),s=z(P((e-.28)/.72,0,1),.4);return{push:-.16*t+.03*s,pitch:-.13*t+.1*s,roll:.07*s*this.side,browInL:.85*t,browOutL:.75*t,browInR:.8*t,browOutR:.8*t,lidL:.1*t,lidR:.1*t,earFoldL:.85*t,earFoldR:.72*t,earSwivelL:.4*t,earSwivelR:.35*t,shoulderL:.03*t,shoulderR:.026*t,press:.9*t,glow:.7*t}}),this.nextBlink=Math.min(this.nextBlink,this.time+.2)}nod(e,t,s=!1){this.play(s?t*1.7:t,i=>{const n=z(s?P(i*1.75,0,1):i,.38),a=s?.55*z(P((i-.46)/.54,0,1),.38):0;return{pitch:e*(n+a),squint:.1*(n+a),smileL:.1*n,smileR:.12*n}})}flashBrows(e){const t=this.random()<.5;this.play(.55,s=>({browInL:e*z(s,t?.28:.38),browOutL:e*.8*z(s,t?.3:.42),browInR:e*z(s,t?.38:.28),browOutR:e*.8*z(s,t?.42:.3)}))}flickEar(){const e=this.random()<.5,t=this.random()<.4?2:1;this.play(.26*t,s=>{const i=z(s*t%1,.3);return e?{earSwivelL:.75*i,earFoldL:.45*i}:{earSwivelR:.75*i,earFoldR:.45*i}})}listen({heard:e,mood:t},s){const i=t==="hearing";if(this.heardSlow=st(this.heardSlow,e,.4,s),i&&e>this.heardSlow*1.5+.08&&this.random()<s*5){const a=this.random();this.play(.34,r=>({earSwivelL:-.24*z(r,.25+.2*a),earSwivelR:-.24*z(r,.45-.2*a),earFoldL:-.1*z(r,.3),earFoldR:-.1*z(r,.4)})),this.random()<.3&&this.nod(.06,.4)}i&&this.time>this.nextAttend&&this.attend(),i&&e>.05?(this.spokenFor+=s,this.silentFor=0):this.silentFor+=s;const n=t==="hearing"||t==="listening";if(n&&this.spokenFor>1.1&&this.silentFor>.16&&this.time>this.nextNod){const a=this.spokenFor>4;this.random()<(a?.95:.7)&&this.nod(this.between(.13,.2),this.between(.5,.72),a&&this.random()<.6),this.nextNod=this.time+this.between(1.8,4.2),this.spokenFor=0}n||(this.spokenFor=0)}attend(){this.nextAttend=this.time+this.between(1.8,4.2),this.side=this.random()<.65?-this.side:this.side,this.carriage={yaw:-this.side*this.between(.02,.09),roll:this.side*this.between(.04,.13),pitch:this.between(-.02,.05)}}speak({voice:e,shape:t},s){const i=e===null?0:P((e-re)/(oo-re),0,1),n=eo[t],a=i>0?n.jaw*(.22+.78*Math.sqrt(i))*Q(0,.12,i):0;this.jaw=st(this.jaw,a,a>this.jaw?.03:.042,s),this.jaw<.004&&(this.jaw=0);const r=Q(0,.15,i);for(const l of["round","wide","upperLip","press"])this.lips[l]=st(this.lips[l],n[l]*r,l==="press"?.035:.055,s);this.loud=st(this.loud,i,.05,s),this.slow=st(this.slow,i,.55,s),this.quiet=i>.04?0:this.quiet+s,this.mood==="speaking"&&(this.quiet>.22&&this.quiet-s<=.22&&this.newPhrase(),this.loud>this.slow*1.28+.07&&this.time>this.nextBeat&&(this.beat(P((this.loud-this.slow)*2.2,.3,1)),this.nextBeat=this.time+this.between(.42,1.05)))}newPhrase(){this.phrases+=1;const e=this.random()<.5?-1:1;this.carriage={yaw:e*this.between(.03,.15),roll:e*this.between(-.03,.1),pitch:this.between(-.03,.03)},this.quickBreath(),this.random()<.45&&this.triggerBlink()}beat(e){this.beats+=1,this.force=e;const t=this.random(),s=(this.random()<.5?-1:1)*e;this.play(this.between(.34,.5),i=>({pitch:.085*e*z(i,.32),roll:t>.6?.055*s*z(i,.4):0,yaw:t>.8?.05*s*z(i,.4):0})),t<.38?this.flashBrows(.35+.45*e):t>.85&&this.play(.7,i=>({[s>0?"shoulderR":"shoulderL"]:.04*e*z(i,.35)}))}fidget(e){if(this.time>this.nextShift){this.nextShift=this.time+this.between(4.5,11);const t=this.stand.sway>0?-1:1,s=this.mood==="hearing"?.5:1;this.stand={sway:t*this.between(.015,.055)*s,twist:-t*this.between(0,.06)*s,shoulderL:this.between(-.012,.014),shoulderR:this.between(-.012,.014)}}this.time>this.nextFlick&&(this.nextFlick=this.time+this.between(3.5,10),this.flickEar()),this.time>this.nextSniff&&(this.nextSniff=this.time+this.between(8,18),(this.mood==="resting"||this.mood==="listening"||this.mood==="thinking")&&this.play(.75,t=>({sniff:Math.sin(t*Math.PI*6)**2*(1-t),pitch:-.02*z(t,.3)})));for(const t of this.gestures)t.age+=e;this.gestures=this.gestures.filter(t=>t.age<t.length)}lookAtVisitor(e){this.onVisitor=!0,this.aim={x:this.between(-.02,.02),y:this.between(-.02,.025)},this.nextLook=this.time+e}lookAway(e,t,s){Math.hypot(e-this.aim.x,t-this.aim.y)>.24&&this.random()<.6&&this.triggerBlink(),this.onVisitor=!1,this.aim={x:e,y:t},this.nextLook=this.time+s}chooseLook(){const e=this.random()<.5?-1:1,t=this.random();switch(this.mood){case"thinking":return this.moodAge>1.4&&!this.onVisitor&&t<.22?this.lookAtVisitor(this.between(.5,.9)):(t>.8&&(this.side=-this.side),this.lookAway(this.side*this.between(.3,.58),this.between(.26,.5),this.between(.7,1.7)));case"speaking":return this.onVisitor&&t<.42?this.lookAway(e*this.between(.16,.42),this.between(-.14,.16),this.between(.4,1)):this.lookAtVisitor(this.between(1.3,3.4));case"hearing":case"listening":return this.onVisitor&&t<.16?this.lookAway(e*this.between(.12,.3),this.between(-.16,.05),this.between(.35,.8)):this.lookAtVisitor(this.between(1.1,3.2));case"troubled":return this.onVisitor&&t<.5?this.lookAway(e*this.between(.05,.2),this.between(-.28,-.16),this.between(.8,1.6)):this.lookAtVisitor(this.between(1.8,3.4));case"resting":return this.onVisitor&&t<.62?this.lookAway(e*this.between(.2,.62),this.between(-.16,.2),this.between(1,2.6)):this.lookAtVisitor(this.between(1.6,4))}}aimEyes(e){this.time>this.nextLook&&this.chooseLook(),this.look.x=st(this.look.x,this.aim.x,.022,e),this.look.y=st(this.look.y,this.aim.y,.022,e)}compose(e){const t={...qt,sniff:0},s=i=>{for(const n in i)t[n]+=i[n]};Object.assign(t,to[this.mood]),s(this.stand),this.mood==="speaking"?(s(this.carriage),s({glow:.75*this.loud,squint:.1*this.loud,twist:this.carriage.yaw*.3})):this.mood==="thinking"?(s({roll:.1*this.side,twist:.05*this.side,glow:.28*Math.sin(this.moodAge*2.4)}),this.side<0&&([t.browInL,t.browInR]=[t.browInR,t.browInL],[t.browOutL,t.browOutR]=[t.browOutR,t.browOutL],[t.smileL,t.smileR]=[t.smileR,t.smileL],[t.earSwivelL,t.earSwivelR]=[t.earSwivelR,t.earSwivelL])):this.mood==="hearing"&&(s(this.carriage),s({glow:.4*this.heardSlow}));for(const i of this.gestures)s(i.at(P(i.age/i.length,0,1)));return e&&s(e),t}turnHead(e,t){const{pose:s}=this,i=this.onVisitor?.55:.46,n=this.time,a=.01*Math.sin(n*.71)+.007*Math.sin(n*1.27+1.3),r=.008*Math.sin(n*.53+.7)+.005*Math.sin(n*1.61),l=this.yaw.value,u=this.pitch.value;s.yaw=this.yaw.to(e.yaw+this.aim.x*i+a,t),s.pitch=this.pitch.to(e.pitch-this.aim.y*i*.8+r,t),s.gazeX=P(this.look.x-s.yaw-s.twist*.5,-le,le),s.gazeY=P(this.look.y+s.pitch,-.34,.4);const p=P((s.yaw-l)/Math.max(t,.001),-4,4),v=P((s.pitch-u)/Math.max(t,.001),-4,4);s.dragX=P(this.dragX.to(-p*.1,t),-.22,.22),s.dragY=P(this.dragY.to(v*.08-.01,t),-.2,.2)}triggerBlink(){this.nextBlink=Math.min(this.nextBlink,this.time+.02)}blink(e,t){if(this.blinkAge+=t,this.time>this.nextBlink&&this.blinkAge>.3){this.blinkAge=0,this.blinkDepth=this.random()<.14?.62:1;const r=!this.blinkAgain&&this.random()<.13;this.blinkAgain=r;const l=this.mood==="hearing"?1.35:this.mood==="troubled"?1.2:1;this.nextBlink=this.time+(r?.34:this.between(1.7,5.2)*l)}const s=this.mood==="troubled"?1.6:1,i=r=>{const l=r/s;return l<0?0:l<.07?Q(0,.07,l):l<.1?1:1-Q(.1,.27,l)},{pose:n}=this,a=n.gazeY*.55;this.lidL=st(this.lidL,e.lidL,.07,t),this.lidR=st(this.lidR,e.lidR,.075,t),n.lidL=P((this.lidL+a)*(1-this.blinkDepth*i(this.blinkAge)),0,1.08),n.lidR=P((this.lidR+a)*(1-this.blinkDepth*i(this.blinkAge-.012)),0,1.08)}quickBreath(){this.breathAge=0,this.breathLength=1.1}breathe({voice:e},t){this.breathAge+=t;let s;if(this.mood==="speaking"&&e!==null)s=this.breathAge<.35?1:Math.max(.15,.95-this.breathAge*.22);else{this.breathAge>this.breathLength&&(this.breathAge=0,this.breathLength=this.between(3.4,5)*(this.mood==="troubled"?1.25:1));const i=this.breathAge/this.breathLength;s=i<.4?Q(0,.4,i):1-Q(.42,.95,i)}this.lungs=st(this.lungs,s,.16,t),this.pose.breath=this.lungs,this.pose.shoulderL+=.014*this.lungs,this.pose.shoulderR+=.014*this.lungs}}const io=.3,no=.12,ce=.05;class ao{constructor(){h(this,"home",[-ne,ne]);h(this,"feet",[this.planted(0),this.planted(1)])}planted(e){return{x:this.home[e],z:Ht,turn:J.footLTurn,up:0,roll:0,step:null}}away(e){const{x:t,z:s,turn:i}=this.feet[e];return Math.hypot(t-this.home[e],s-Ht)+.2*Math.abs(i-J.footLTurn)}get atHome(){return this.feet.every((e,t)=>!e.step&&this.away(t)<ce)}take(e){[{x:e.footLX,z:e.footLZ,turn:e.footLTurn,up:e.footLUp,roll:e.footLRoll},{x:e.footRX,z:e.footRZ,turn:e.footRTurn,up:e.footRUp,roll:e.footRRoll}].forEach((s,i)=>{const n=s.up>.005||Math.abs(s.roll)>.02;Object.assign(this.feet[i],s,n?{step:{from:s,age:0}}:{up:0,roll:0,step:null})})}update(e,t){if(this.feet.forEach((u,p)=>this.move(u,p,e)),!t||this.feet.some(u=>u.step))return;const s=this.away(0)>this.away(1)?0:1;if(this.away(s)<ce)return;const{x:i,z:n,turn:a,up:r,roll:l}=this.feet[s];this.feet[s].step={from:{x:i,z:n,turn:a,up:r,roll:l},age:0}}move(e,t,s){if(!e.step)return;const{from:i}=e.step;e.step.age+=s;const n=Math.min(1,e.step.age/io),{share:a,height:r}=Xe(n);e.x=i.x+(this.home[t]-i.x)*a,e.z=i.z+(Ht-i.z)*a,e.turn=i.turn+(J.footLTurn-i.turn)*a;const l=(1-n)**2;e.up=i.up*l+no*r*(i.up>.005?.4:1),e.roll=i.roll*l+.4*r*(1-n),n>=1&&(e.step=null)}get pose(){const[e,t]=this.feet;return{footLX:e.x,footLZ:e.z,footLTurn:e.turn,footLUp:e.up,footLRoll:e.roll,footRX:t.x,footRZ:t.z,footRTurn:t.turn,footRUp:t.up,footRRoll:t.roll}}}const d={hips:[0,-2.02,-.12],belly:[0,-1.72,-.12],chest:[0,-1.38,-.14],collarbone:[.3,-.95,-.12],shoulder:[.8,-1.03,-.14],elbow:[1.1606,-1.4583,-.1287],wrist:[1.4415,-1.8595,-.0284],hip:[.34,-2.16,-.1],knee:[.4,-2.77,-.02],ankle:[.42,-3.35,-.12],ball:[.46,-3.55,.2],heel:[.42,-3.6,-.36],tail:[0,-2.04,-.62]},Vt=[[[1.5705,-2.035,.1119],[1.6285,-2.143,.1686]],[[1.5946,-2.0538,.0541],[1.6661,-2.1759,.0945]],[[1.5952,-2.0588,-.0102],[1.6661,-2.1798,.0082]],[[1.5785,-2.0542,-.0724],[1.6341,-2.1531,-.0784]],[[1.4528,-1.9265,.097],[1.4751,-1.9939,.2036]]],ro=4,kt=[-.8185,-.5745,-.0064],Qt=-3.6,Ft=[0,-1.72,-.08],Y={hips:0,belly:1,chest:2,collarbone:3,upperArm:4,forearm:5,cuff:6,hand:7,finger:8,thigh:18,shin:19,foot:20,toe:21,otherCollarbone:22},Fe=23,_=(o,e)=>et($(o.turn,e),o.shift),B=(o,e,t)=>({turn:o,shift:U(t,$(o,e))}),gt=(o,e)=>[o[0]*e,o[1],o[2]],Dt=(o,e)=>Pt(U(o,e)),lo=Dt(d.shoulder,d.elbow),ho=Dt(d.elbow,d.wrist),Me=Dt(d.hip,d.knee),Ie=Dt(d.knee,d.ankle),co=Me+Ie,ct={out:.8,fore:.62,z:-.08,top:-.95,bottom:-2.35},ue=.04;function uo([o,e,t]){const s=Math.max(Math.hypot(o/ct.out,(t-ct.z)/ct.fore),.05),i=1+ue*Math.log1p(Math.exp((s-1)/ue)),a=1+Q(ct.bottom,ct.bottom+.15,e)*(1-Q(ct.top-.15,ct.top,e))*(i/s-1);return[o*a,e,ct.z+(t-ct.z)*a]}function K(o,e,{turn:t,shift:s}){const i=e*8;o[i]=t[0],o[i+1]=t[1],o[i+2]=t[2],o[i+3]=t[3],o[i+4]=.5*(s[0]*t[3]+s[1]*t[2]-s[2]*t[1]),o[i+5]=.5*(s[1]*t[3]+s[2]*t[0]-s[0]*t[2]),o[i+6]=.5*(s[2]*t[3]+s[0]*t[1]-s[1]*t[0]),o[i+7]=-.5*(s[0]*t[0]+s[1]*t[1]+s[2]*t[2])}function pe(o,e,t){const s=e.shrug*1.7+.42*Q(-1.25,-.2,e.hand[1]),i=.3*Q(.35,.95,e.hand[2]),n=W(it([0,0,1],o*s),it([0,1,0],-o*i)),a=gt(d.collarbone,o);return B(W(t.turn,n),a,_(t,a))}function po(o,e,t,s,i){const n=R=>gt(R,e),a=_(i,n(d.shoulder)),r=_(s,n(uo(t.hand))),l=q(U(r,a)),u=$($e($(s.turn,[0,-1,0]),l),$(s.turn,n([.42,0,-.91]))),p=$(it(l,e*t.elbow),u),{middle:v,end:w,hinge:b}=Te(a,r,lo,ho,p,.09),E=q(U(v,a)),k=q(U(w,v)),L=n(q(U(d.elbow,d.shoulder))),y=n(q(U(d.wrist,d.elbow))),T=at(y,L);K(o,Y.upperArm,B(Et(L,T,E,b),n(d.shoulder),a)),K(o,Y.forearm,B(Et(y,T,k,b),n(d.elbow),v));const F=Se($(s.turn,n(t.palm)),k),M=Et(y,n(kt),k,F);K(o,Y.cuff,B(M,n(d.wrist),w));const A=B(W(it(at(k,F),t.flex),M),n(d.wrist),w);K(o,Y.hand,A);const I=at(y,n(kt));return Vt.forEach(([R,D],O)=>{const N=O===ro,x=t.grip*(O===0?1-t.point:1),c=q(U(n(D),n(R))),f=N?q(at(c,et(ft(n(kt),.75),ft(U(n(Vt[2][0]),n(R)),2)))):I,G=N?.35:(1.5-O)*.16,C=W(it(n(kt),-e*t.spread*G),it(f,x*(N?.75:1.35))),H=W(C,it(f,x*(N?.8:1.55))),Z=B(W(A.turn,C),n(R),_(A,n(R)));K(o,Y.finger+2*O,Z),K(o,Y.finger+2*O+1,B(W(A.turn,H),n(D),_(Z,n(D))))}),{shoulder:a,elbow:v,wrist:w,knuckles:_(A,n(Vt[2][1]))}}function Jt(o,e){const t=Rt(o*e.turn,0,0),s=Rt(o*e.turn,e.roll,0),i=gt(d.ball,o),n=B(t,i,[e.at[0],e.at[1]+i[1],e.at[2]]);if(e.roll>=0)return B(s,i,_(n,i));const a=gt(d.heel,o);return B(s,a,_(n,a))}function fo(o,e,t,s,i){const n=O=>gt(O,e),a=_(i,n(d.hip)),r=Jt(e,t),l=B(W(i.turn,Rt(e*.12,s.legNod,0)),n(d.ankle),et(a,$(i.turn,n([s.legOut,s.legUp,s.legFore])))),u=We(r.turn,l.turn,s.air),p=zt(_(r,n(d.ankle)),_(l,n(d.ankle)),s.air),v=et($(r.turn,[0,.15,1]),$(i.turn,n([.12,0,1]))),w=zt(v,$(i.turn,n([.16,.5,1])),s.air),{middle:b,end:E,hinge:k}=Te(a,p,Me,Ie,w),L=q(U(b,a)),y=q(U(E,b)),T=n(q(U(d.knee,d.hip))),F=n(q(U(d.ankle,d.knee))),M=at(F,T);K(o,Y.thigh,B(Et(T,M,L,k),n(d.hip),a)),K(o,Y.shin,B(Et(F,M,y,k),n(d.knee),b));const A=B(u,n(d.ankle),E);K(o,Y.foot,A);const I=Math.max(t.roll,0)*(1-s.air),R=W(u,it([1,0,0],-I)),D=_(A,n(d.ball));return K(o,Y.toe,B(R,n(d.ball),D)),{hip:a,knee:b,ankle:E,ball:D,heel:_(A,n(d.heel))}}function mo(o,e){let t=0;return e.forEach((s,i)=>{const n=i?1:-1,a=_(o,gt(d.hip,n)),r=_(s,gt(d.ankle,n)),l=Math.hypot(a[0]-r[0],a[2]-r[2]),u=Math.sqrt(Math.max((co*.996)**2-l*l,0));t=Math.max(t,a[1]-r[1]-u)}),t}function fe(o){const e=Rt(o.turn,o.flip,o.tilt),t=W(e,Rt(o.hipTurn,o.hipNod,o.hipRoll)),s=[Ft[0]+o.x,Ft[1]+o.lift,Ft[2]+o.z];let i=B(t,d.hips,et(s,$(e,U(d.hips,Ft))));const n={at:[o.footLX,o.footLUp,o.footLZ],turn:o.footLTurn,roll:o.footLRoll},a={at:[o.footRX,o.footRUp,o.footRZ],turn:o.footRTurn,roll:o.footRRoll},r=mo(i,[Jt(-1,n),Jt(1,a)])*(1-P(o.air*4,0,1));i={turn:i.turn,shift:et(i.shift,[0,-r,0])};const l=Rt(o.twist/2,o.bend/2,o.side/2),u=B(W(i.turn,l),d.belly,_(i,d.belly)),p=B(W(u.turn,l),d.chest,_(u,d.chest)),v={hand:[o.handLOut,o.handLUp,o.handLFore],elbow:o.elbowL,palm:[o.palmLOut,o.palmLUp,o.palmLFore],flex:o.flexL,grip:o.gripL,point:o.pointL,spread:o.spreadL,shrug:o.shrugL},w={hand:[o.handROut,o.handRUp,o.handRFore],elbow:o.elbowR,palm:[o.palmROut,o.palmRUp,o.palmRFore],flex:o.flexR,grip:o.gripR,point:o.pointR,spread:o.spreadR,shrug:o.shrugR},b=pe(-1,v,p),E=pe(1,w,p),k=(T,F,M,A,I)=>{const R=new Float32Array(Fe*8);return K(R,Y.hips,i),K(R,Y.belly,u),K(R,Y.chest,p),K(R,Y.collarbone,A),K(R,Y.otherCollarbone,I),{out:R,limbs:{...po(R,T,F,p,A),...fo(R,T,M,o,i)}}},L=k(-1,v,n,b,E),y=k(1,w,a,E,b);return{hips:i,chest:p,left:L.out,right:y.out,joints:{left:L.limbs,right:y.limbs}}}const nt=10,Lt=[[0,0,0],[.05,-.16,-.17],[.14,-.37,-.29],[.29,-.58,-.34],[.5,-.74,-.33],[.75,-.78,-.29],[.97,-.68,-.25],[1.12,-.48,-.22],[1.18,-.23,-.2],[1.14,.01,-.19]],vo=Lt.slice(1).map((o,e)=>Pt(U(o,Lt[e]))),Yt=1/120,go=.965,wo=-9e-4,xo=o=>.085*Math.pow(1-o/nt,1.6)+.006,de=.16;class Ro{constructor(e){h(this,"nodes");h(this,"sides",Lt.map(()=>[1,0,0]));h(this,"before");h(this,"left",0);h(this,"root");this.root=e,this.nodes=Lt.map((t,s)=>this.wanted(s,e,0,0)),this.before=[...this.nodes],this.frame()}update(e,t,s,i){const n=this.root,a=this.left;this.left+=e;const r=Math.floor(this.left/Yt);for(let l=1;l<=r;l++){const u=Math.min(1,Math.max(0,(l*Yt-a)/Math.max(e,1e-6)));this.step(n,t,u,s,i)}this.left-=r*Yt,this.root=t,this.nodes[0]=_(t,d.tail),this.frame()}wanted(e,t,s,i){const n=e/(nt-1),a=W(it([0,1,0],i*(.35+.65*n)),it([0,0,1],s*(.4+.6*n)));return _(t,et(d.tail,$(a,Lt[e])))}step(e,t,s,i,n){const{nodes:a,before:r}=this;a[0]=zt(_(e,d.tail),_(t,d.tail),s);for(let l=1;l<nt;l++){const u=zt(this.wanted(l,e,i,n),this.wanted(l,t,i,n),s),p=ft(U(a[l],r[l]),go);r[l]=a[l],a[l]=et(et(et(a[l],p),[0,wo,0]),ft(U(u,a[l]),xo(l)))}for(let l=0;l<3;l++)for(let u=1;u<nt;u++){const p=U(a[u],a[u-1]),v=p[1]===0&&Pt(p)===0?0:1-vo[u-1]/Pt(p),w=ft(p,v);u===1?a[1]=U(a[1],w):(a[u-1]=et(a[u-1],ft(w,.35)),a[u]=U(a[u],ft(w,.65))),a[u][1]<Qt+de&&(a[u]=[a[u][0],Qt+de,a[u][2]])}}frame(){const{nodes:e,sides:t}=this;let s=[1,0,0];for(let i=0;i<nt;i++){const n=q(U(e[Math.min(i+1,nt-1)],e[Math.max(i-1,0)]));i===0&&Math.abs(Ze(s,n))>.9&&(s=at(n,[0,1,0])),s=Se(s,n),t[i]=s}}}const Mt=vt({handOut:1,handUp:-1.88,handFore:.24,palmOut:-1,palmUp:0,palmFore:-.2}),bo={resting:{},listening:vt({handOut:1.04,handUp:-1.9,handFore:.2}),hearing:{...vt({handOut:.3,handUp:-1.72,handFore:.66,palmOut:-.6,palmUp:.35,palmFore:-.75,grip:.42,elbow:.18}),handRFore:.72,handRUp:-1.66,bend:.05},thinking:{handROut:.24,handRUp:-.84,handRFore:.8,palmROut:-.55,palmRUp:.45,palmRFore:-.7,gripR:.58,flexR:.45,elbowR:-.1,handLOut:.74,handLUp:-1.78,handLFore:.34,palmLOut:-1,palmLUp:-.1,palmLFore:-.3,gripL:.45,elbowL:.45,side:.05,bend:-.03},troubled:{...vt({handOut:1,handUp:-1.93,handFore:.26,grip:.2}),bend:.13,lift:-.09,tailUp:-.35}},yo=vt({handOut:1.18,handUp:-1.42,handFore:.5,palmOut:.1,palmUp:1,palmFore:.35,grip:.12,spread:.6,elbow:.05,shrug:.05}),Kt=[vt({handOut:.84,handUp:-1.5,handFore:.64,palmOut:-.35,palmUp:.85,palmFore:.3,grip:.16,spread:.3}),{...Mt,handROut:.72,handRUp:-1.2,handRFore:.76,palmROut:-.65,palmRUp:.55,palmRFore:.35,gripR:.14,spreadR:.3},{...Mt,handLOut:.72,handLUp:-1.2,handLFore:.76,palmLOut:-.65,palmLUp:.55,palmLFore:.35,gripL:.14,spreadL:.3},vt({handOut:.46,handUp:-1.42,handFore:.8,palmOut:-1,palmUp:.12,palmFore:.1,grip:.18}),{...Mt,handROut:.16,handRUp:-1.36,handRFore:.7,palmROut:-.1,palmRUp:.05,palmRFore:-1,gripR:.1,elbowR:.15},Mt],Eo=1.7,me=o=>/^hand/.test(o)?[7.2,.82]:/^(palm|flex|elbow)/.test(o)?[7.5,.95]:/^(grip|point|spread)/.test(o)?[9,1]:[3.4,.95],ve=At.filter(o=>!o.startsWith("foot")&&!o.startsWith("leg")&&!["flip","turn","tilt","air","z"].includes(o));class Lo{constructor(e){h(this,"pose",{...J});h(this,"springs",new Map(ve.map(e=>[e,new tt(J[e],...me(e))])));h(this,"time",0);h(this,"mood","resting");h(this,"age",0);h(this,"phrases",0);h(this,"beats",0);h(this,"gesture",0);h(this,"gestureAge",0);this.random=e}reset(){this.springs=new Map(ve.map(e=>[e,new tt(J[e],...me(e))])),Object.assign(this.pose,J)}update(e,t,s,i){this.time+=e,this.age=t===this.mood?this.age+e:0,this.mood=t,this.gestureAge+=e;const n=i.beats!==this.beats&&t==="speaking";i.phrases!==this.phrases||n&&this.gestureAge>Eo?this.another():n&&this.stroke(i.force),this.phrases=i.phrases,this.beats=i.beats;const a={...J,...this.attitude()};this.shiftWeight(a,s);for(const[r,l]of this.springs)this.pose[r]=l.to(a[r],e);return this.pose}another(){this.gesture=(this.gesture+1+Math.floor(this.random()*(Kt.length-1)))%Kt.length,this.gestureAge=0}attitude(){return this.mood==="speaking"?Kt[this.gesture]:this.mood==="troubled"&&this.age<1.5?yo:bo[this.mood]}stroke(e){for(const t of["handLUp","handRUp"])this.springs.get(t).velocity-=1.5*e;for(const t of["handLFore","handRFore"])this.springs.get(t).velocity+=.6*e}shiftWeight(e,t){const s=this.time;e.x+=t.sway*2.6,e.lift-=Math.abs(t.sway)*.25,e.hipRoll-=t.sway*1.5,e.side+=t.sway*2.4,e.twist+=t.twist*1.2,e.hipTurn-=t.twist*.4,e.bend+=t.lean*2.4,e.shrugL+=t.shoulderL,e.shrugR+=t.shoulderR,e.handLUp+=.012*Math.sin(s*.9)+.02*t.breath,e.handRUp+=.012*Math.sin(s*.8+1.7)+.02*t.breath,e.handLFore+=.015*Math.sin(s*.7+.4),e.handRFore+=.015*Math.sin(s*.6+2.1);const i=this.mood==="hearing"?.05:this.mood==="troubled"?.03:this.mood==="speaking"?.2:.14;e.tailSide+=i*(Math.sin(s*1.3)+.5*Math.sin(s*2.9+1)),e.tailUp+=.06*Math.sin(s*.8)}}const ge={x:0,y:-1.1,height:5.6,width:3.3,orbit:0},Ao={x:0,y:-.53,height:3.95,width:2.75,orbit:0},we={x:0,y:-1.2,height:5.4,width:3.3,orbit:0},_o={x:0,y:-1.21,height:5.1,width:3.1,orbit:0},To=6,jt=11,So=.25,Oe=new Set(At.filter(o=>o.startsWith("foot"))),ko=At.filter(o=>!Oe.has(o));class Fo{constructor(e=Math.random,t=!1,s){h(this,"performer");h(this,"stance");h(this,"feet",new ao);h(this,"tail");h(this,"playing",null);h(this,"next",null);h(this,"shown",{...J});h(this,"speed",Xt());h(this,"rest",Xt());h(this,"restSpeed",Xt());h(this,"skeleton",fe(J));h(this,"head",_(this.skeleton.chest,xe));h(this,"lag",[new tt(0,14,.38),new tt(0,14,.38),new tt(0,14,.38)]);h(this,"camera");h(this,"talkedAgo",1/0);h(this,"heardFor",0);h(this,"wasHearing",!1);this.random=e,this.alwaysWhole=t,this.reports=s;const i=t?we:ge;this.camera=Object.keys(i).map(n=>[n,new tt(i[n],3.6,1)]),this.performer=new so(e),this.stance=new Lo(e),this.tail=new Ro(this.skeleton.hips)}get trick(){var e;return((e=this.playing)==null?void 0:e.name)??null}get body(){return this.shown}play(e){this.next=e,this.playing&&(this.playing.leaving=!0)}stop(){var e;this.next&&((e=this.reports)==null||e.dropped()),this.next=null,this.playing&&(this.playing.leaving=!0)}update(e,t){var a,r,l,u;this.mind(t,e);const s=this.perform(e),i=this.playing,n=this.performer.update(e,t,i?{face:(r=(a=i.trick).face)==null?void 0:r.call(a,i.t),jolt:(u=(l=i.trick).jolt)==null?void 0:u.call(l,i.t)}:null);return this.settle(s??this.standing(e,t.mood,n),e),this.skeleton=fe(this.shown),this.tail.update(e,this.skeleton.hips,this.shown.tailUp,this.shown.tailSide),this.fling(n,e),{pose:n,body:this.skeleton,tail:this.tail,shot:this.frame(t.mood,e)}}mind({mood:e},t){e==="troubled"&&this.stop();const s=e==="hearing";this.heardFor=s?this.heardFor+t:0,s||(this.wasHearing=!1),this.playing?s&&!this.wasHearing&&this.heardFor>So&&this.stop():this.wasHearing=s}perform(e){var s;const t=this.playing;if(t){t.t+=e;const[i,n]=t.trick.committed??[1/0,1/0],a=t.t<i||t.t>=n,r=t.t>=t.trick.seconds;(r||t.leaving&&a)&&(this.leave(),(s=this.reports)==null||s.ended(t.name,r?"finished":"interrupted"))}return!this.playing&&this.next&&this.feet.atHome&&this.begin(this.next),this.playing?this.playing.trick.body(this.playing.t):null}begin(e){var t;this.next=null,this.playing={name:e,trick:ae[e],t:0,leaving:!1},this.turnTo({...J,...this.playing.trick.body(0)}),(t=this.reports)==null||t.began(e)}leave(){this.playing=null,this.shown.flip-=Math.PI*2*Math.round(this.shown.flip/(Math.PI*2)),this.shown.turn-=Math.PI*2*Math.round(this.shown.turn/(Math.PI*2)),this.feet.take(this.shown),this.stance.reset(),this.turnTo(this.stance.pose)}turnTo(e){for(const t of ko)this.rest[t]=this.shown[t]-e[t],this.restSpeed[t]=this.speed[t]}standing(e,t,s){const i=this.stance.update(e,t,s,this.performer);return this.feet.update(e,this.playing===null),{...i,...this.feet.pose}}settle(e,t){const s=Math.exp(-jt*t);for(const i of At){const n=e[i]??J[i],a=this.shown[i];if(Oe.has(i)){this.shown[i]=n;continue}const[r,l]=[this.rest[i],this.restSpeed[i]],u=l+jt*r;this.rest[i]=(r+u*t)*s,this.restSpeed[i]=(l-jt*u*t)*s,this.shown[i]=n+this.rest[i],t>0&&(this.speed[i]=(this.shown[i]-a)/t)}}fling(e,t){const s=_(this.skeleton.chest,xe),i=Math.max(0,e.pitch-.1);e.crane=.62*i,e.push+=.45*i;const n=ft(U(s,this.head),1/Math.max(t,.004));this.head=s;const[a,r,l]=n.map((u,p)=>P(this.lag[p].to(P(-u*.02,-.13,.13),t),-.17,.17));e.dragX=P(e.dragX+a,-.24,.24),e.dragY=P(e.dragY+r,-.24,.24),e.dragZ=l,e.earFoldL=P(e.earFoldL-r*3.2,-.3,1),e.earFoldR=P(e.earFoldR-r*2.8,-.3,1)}frame(e,t){var v,w,b,E;const s=e==="speaking"||e==="thinking"||e==="hearing";this.talkedAgo=s?0:this.talkedAgo+t;const i=s||e==="listening"&&this.talkedAgo<To,{playing:n,next:a}=this,r=n?(w=(v=n.trick).shot)==null?void 0:w.call(v,n.t):a?(E=(b=ae[a]).shot)==null?void 0:E.call(b,0):null,[l,u]=this.alwaysWhole?[we,_o]:[ge,Ao],p=n||a?{...l,...r}:i?u:l;return Object.fromEntries(this.camera.map(([k,L])=>[k,L.to(p[k],t)]))}}const xe=[0,.4,0],Xt=()=>Object.fromEntries(At.map(o=>[o,0])),Mo="/voice-lab/assets/raccoon-CQRAHDE0.bin",Io="/voice-lab/assets/fur-sJfx3HWB.webp",Oo="/voice-lab/assets/suit-NJ85kgI4.webp",zo="/voice-lab/assets/suit-normal-Df0f36vw.webp",Po="/voice-lab/assets/suit-gloss-wQbAY0VY.webp",Uo=["torso","arm","hand","leg","boot","torsoLights","armLights"],V=16,mt=20;async function ze(o,e){const t=await fetch(o,{signal:e});if(!t.ok)throw new Error(`character asset: ${t.status}`);return t}async function It(o,e){const t=await(await ze(o,e)).blob();return createImageBitmap(t,{colorSpaceConversion:"none"})}function No(o){const e=new DataView(o).getUint32(0,!0);return{...JSON.parse(new TextDecoder().decode(new Uint8Array(o,4,e))),buffers:o.slice(4+e)}}async function Do(o){const e=async()=>{const l=(await ze(Mo,o)).body.pipeThrough(new DecompressionStream("gzip"));return No(await new Response(l).arrayBuffer())},[t,s,i,n,a]=await Promise.all([e(),It(Io,o),It(Oo,o),It(zo,o),It(Po,o)]);return{...t,fur:s,suit:i,bump:n,gloss:a}}function Ct(o){return()=>{o=o+1831565813|0;let e=Math.imul(o^o>>>15,1|o);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}}function Co(o,e){const{vertex:t,vertices:s,index:i,indices:n}=o.parts.head,a=new DataView(o.buffers,t,s*V),r=new Uint16Array(o.buffers,i,n),l=o.range/32767,u=(y,T)=>a.getInt16(y*V+T*2,!0)*l,p=y=>a.getUint8(y*V+6),v=n/3,w=new Float32Array(v);let b=0;for(let y=0;y<v;y++){const[T,F,M]=[r[y*3],r[y*3+1],r[y*3+2]];if(p(T)&&p(F)&&p(M)){const A=[0,1,2].map(x=>u(F,x)-u(T,x)),I=[0,1,2].map(x=>u(M,x)-u(T,x)),R=Math.hypot(A[1]*I[2]-A[2]*I[1],A[2]*I[0]-A[0]*I[2],A[0]*I[1]-A[1]*I[0]),D=(p(T)+p(F)+p(M))/3,O=a.getInt8(T*V+10)/127,N=u(T,1)<-.75?.15:1;b+=R*(.8+2.2*Math.exp(-D/32))*Math.min(1,Math.max(.3,.65+O))*N}w[y]=b}const E=Ct(20),k=new ArrayBuffer(e*mt),L=new DataView(k);for(let y=0;y<e;y++){const T=E()*b;let F=0,M=v-1;for(;F<M;){const x=F+M>>1;w[x]<T?F=x+1:M=x}const A=[r[F*3],r[F*3+1],r[F*3+2]];let I=E(),R=E();I+R>1&&([I,R]=[1-I,1-R]);const D=[1-I-R,I,R],O=x=>A.reduce((c,f,G)=>c+x(f)*D[G],0),N=y*mt;for(let x=0;x<3;x++)L.setInt16(N+x*2,O(c=>a.getInt16(c*V+x*2,!0)),!0),L.setInt8(N+8+x,O(c=>a.getInt8(c*V+8+x))),L.setInt8(N+12+x,O(c=>a.getInt8(c*V+12+x)));L.setUint8(N+6,O(p)),L.setUint8(N+7,O(x=>a.getUint8(x*V+7)));for(let x=0;x<4;x++)L.setUint8(N+16+x,E()*256)}return k}function Bo(o){const e=Ct(11),t=[];for(let s=0;s<o;s++)t.push(.02+.975*e(),e()*Math.PI*2,e(),e(),e(),e());return new Float32Array(t)}function Go(o){const e=Ct(3);return Float32Array.from({length:o*4},e)}function Ho(){const o=Ct(7),e=[];for(const t of[-1,1]){for(let s=0;s<11;s++){const i=s%3,n=Math.floor(s/3)/3,a=.185+.065*n+.02*o(),r=-.03-.045*i+.015*o(),l=.985-.2*n-.55*(a-.16),u=.22-.27*i+.18*(o()-.5),p=[t*1,u,.1-.35*n+.2*(o()-.5)],v=Math.hypot(...p);e.push(t*a,r,l,p[0]/v,p[1]/v,p[2]/v,.42+.34*o())}for(let s=0;s<2;s++){const i=[t*.55,.8,.35-.1*s],n=Math.hypot(...i);e.push(t*(.27+.06*s),.6,.66,i[0]/n,i[1]/n,i[2]/n,.2)}}return new Float32Array(e)}const qo=250,Vo=12e3,Yo=350,Ko=60,jo=.03;class Xo{constructor(e){h(this,"interruptions",0);h(this,"level",0);h(this,"open",new Set);h(this,"hasDetector",!1);h(this,"voiceAt",-1/0);h(this,"waitingSince",null);h(this,"playbackEndedAt",-1/0);h(this,"release");this.release=e.on(t=>this.apply(t))}get heard(){return this.hasDetector?this.level:Math.min(1,this.level*6)}at(e,t){if(t==="failed")return"troubled";if(t==="off")return"resting";if(this.open.has("playback"))return"speaking";if(this.open.has("vad")||e-this.voiceAt<Yo)return"hearing";if(this.waitingSince!==null){const s=e-this.waitingSince;if(s>=qo&&s<Vo)return"thinking"}return"listening"}apply(e){switch(e.type){case"audio-level":this.level=e.rms,!this.hasDetector&&this.open.has("stt")&&e.rms>jo&&(this.voiceAt=e.at);break;case"turn-start":this.waitingSince=null;break;case"stt-result":this.waitingSince=performance.now(),this.voiceAt=-1/0;break;case"stage-start":this.open.add(e.stage),e.stage==="vad"?this.hasDetector=!0:e.stage==="stt"&&e.at-this.playbackEndedAt<Ko?this.interrupted(e.at):e.stage==="llm"?this.waitingSince??(this.waitingSince=e.at):e.stage==="playback"&&(this.waitingSince=null);break;case"stage-end":this.open.delete(e.stage),e.stage==="vad"&&(this.voiceAt=e.at),e.stage==="playback"&&(this.open.has("vad")?this.interrupted(e.at):this.playbackEndedAt=e.at);break}}interrupted(e){this.interruptions+=1,this.voiceAt=e,this.playbackEndedAt=-1/0}}const Pe=[{hair:1,density:2,pixels:22e5},{hair:.6,density:1.6,pixels:11e5},{hair:.35,density:1.25,pixels:5e5}],Wo=[{hair:1,density:2,pixels:53e5},{hair:.8,density:1.75,pixels:34e5},{hair:.6,density:1.4,pixels:22e5},{hair:.35,density:1.1,pixels:11e5}],$o=24,Zo=45,Qo=150,Jo=1e3,ts=3,es=1500;class os{constructor(e,t=Pe){h(this,"fps",0);h(this,"frames",0);h(this,"spent",0);h(this,"gaps",0);this.level=e,this.qualities=t}get quality(){return this.qualities[this.level]}frame(e){if(e>es)return this.frames=this.spent=0,this.gaps+=1,this.gaps>1?"stop":"keep";if(this.gaps=0,this.frames+=1,this.spent+=e,this.spent<Jo||this.frames<ts)return"keep";const t=this.spent/this.frames;return this.fps=1e3/t,this.frames=this.spent=0,t>Qo?"stop":t<=$o?"keep":this.level<this.qualities.length-1?(this.level+=1,"lower"):t>Zo?"stop":"keep"}}const yt=5.27,ss=.115,is=4,ns=40;function as(o,e,t,s=0){const i=e/t,n=Math.max(o.height/(1-s),o.width/i),a=o.y-n*s/2,r=n/2*yt,l=[o.x,a,0],u=ss*Math.min(1,Math.max(.25,(n-2.4)/3)),p=[o.x+Math.sin(o.orbit)*r,a+r*u,Math.cos(o.orbit)*r],v=q(U(l,p)),w=q(at(v,[0,1,0])),b=at(w,v),E=rs(w,b,v,p,yt/i,yt,is,ns),[k,L]=[i/yt,1/yt];return{matrix:E,eye:p,ray:new Float32Array([w[0]*k,w[1]*k,w[2]*k,b[0]*L,b[1]*L,b[2]*L,...v]),pixel:n/t}}function rs(o,e,t,s,i,n,a,r){const l=E=>-(E[0]*s[0]+E[1]*s[1]+E[2]*s[2]),u=(r+a)/(r-a),p=-2*r*a/(r-a),[v,w,b]=[l(o),l(e),l(t)];return new Float32Array([o[0]*i,e[0]*n,t[0]*u,t[0],o[1]*i,e[1]*n,t[1]*u,t[1],o[2]*i,e[2]*n,t[2]*u,t[2],v*i,w*n,b*u+p,b])}function ls(o,e,t){const s=q([.27,-.49,-.8288]),i=q(at(s,[0,1,0])),n=at(i,s),a=1/t,r=l=>-(l[0]*e[0]+l[1]*e[1]+l[2]*e[2])*a;return new Float32Array([i[0]*a,n[0]*a,s[0]*a,0,i[1]*a,n[1]*a,s[1]*a,0,i[2]*a,n[2]*a,s[2]*a,0,r(i),r(n),r(s),1])}const Ut=9,Ue=-.04,Wt=[.308,.388,.5],Ne=.135,ut=o=>o.toFixed(4),wt=`
uniform mat4 uView;
uniform vec3 uEye;
vec4 lens(vec3 p) { return uView * vec4(p, 1.0); }
vec3 spin(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`,hs=wt+`
uniform vec4 uChestTurn;
uniform vec3 uChestShift;
uniform mat3 uHead;
uniform vec2 uPush;   // up, towards the viewer
uniform vec4 uMouth;   // jaw, round, wide, upper lip
uniform vec4 uSmile;   // left, right, press, sniff
uniform vec4 uBrow;    // inner left, outer left, inner right, outer right
uniform vec4 uEar;     // swivel left, fold left, swivel right, fold right
uniform float uCheek;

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
  vec3 turned = uHead * (q - NECK) + NECK + vec3(0.0, uPush);
  return mix(q, turned, share);
}

vec3 torso(vec3 q) { return spin(uChestTurn, q) + uChestShift; }

float headShare(vec3 p) { return smoothstep(-0.78, -0.34, p.y); }
vec3 pose(vec3 p) { return torso(head(face(p), headShare(p))); }

vec2 portrait(vec3 p) {
  float k = ${ut(Ut*300/1024)} / (${ut(Ut)} - p.z);
  return vec2(0.502 + p.x * k, 0.5 - (p.y - ${ut(Ue)}) * k);
}
`,te=`
uniform sampler2D uFurMap;
vec3 coat(vec3 p, vec2 at) {
  vec3 c = texture(uFurMap, at).rgb;
  c *= mix(0.50, 1.80, smoothstep(0.09, 0.42, dot(c, vec3(0.33))));
  // the portrait knows nothing of the back of the head: brindled there, the ears dark with a pale rim
  float ear = smoothstep(0.74, 0.86, p.y) * smoothstep(0.34, 0.46, abs(p.x));
  float behind = mix(smoothstep(0.22, -0.42, p.z), smoothstep(-0.12, -0.17, p.z), ear);
  vec3 nape = mix(vec3(0.115, 0.084, 0.066), vec3(0.060, 0.044, 0.036), smoothstep(0.35, -0.35, p.y));
  nape = mix(nape, vec3(0.040, 0.030, 0.027), ear);
  c = mix(c, nape, behind);
  // the throat is dark, whatever pale chin the portrait has in front of it
  float throat = smoothstep(-0.22, -0.38, p.y) * smoothstep(0.60, 0.44, p.z) * smoothstep(0.62, 0.48, abs(p.x));
  c = mix(c, vec3(0.017, 0.012, 0.011), throat * 0.94);
  float lip = abs(p.y - (-0.172 + 0.55 * p.x * p.x)) + 0.5 * smoothstep(0.195, 0.250, abs(p.x)) + step(p.z, 0.55);
  return c * mix(0.07, 1.0, smoothstep(0.016, 0.042, lip));
}
`,cs=`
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
`,Bt=`
uniform mat4 uSun;
uniform highp sampler2DShadow uShade;
/** Share of the key light that gets to a point: a soft edge out of a few taps. */
float sunlit(vec3 p, float blur) {
  vec3 at = (uSun * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.399963, r = sqrt((float(i) + 0.5) / 8.0) * blur;
    sum += texture(uShade, vec3(at.xy + r * vec2(cos(a), sin(a)), at.z - 0.004));
  }
  // Past the edge of the light's picture nothing is known, so nothing is dark.
  float edge = max(abs(at.x - 0.5), abs(at.y - 0.5));
  return at.z > 1.0 ? 1.0 : mix(sum / 8.0, 1.0, smoothstep(0.38, 0.48, edge));
}
float sunlitOnce(vec3 p) {
  vec3 at = (uSun * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  return texture(uShade, vec3(at.xy, at.z - 0.004));
}
`,rt=`#version 300 es
precision highp float;
precision highp int;
`,xt=rt+hs,pt=rt+`out vec4 color;
uniform vec3 uEye;
`+cs+Bt,us=xt+`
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
    vNormal = spin(uChestTurn, uHead * vNormal);
  } else {
    float e = 0.01;
    vec3 t = normalize(cross(m, abs(m.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), b = cross(m, t);
    q = pose(p);
    vec3 n1 = cross(pose(p + t * e) - q, pose(p + b * e) - q);
    vNormal = normalize(dot(n1, n1) > 1e-14 ? n1 : m);
  }
  vPos = q; vRest = p; vFur = aFur; vInside = aNormal.w;
  gl_Position = lens(q);
}`,ps=pt+`
in vec3 vPos, vNormal, vRest; in vec2 vFur; in float vInside;
${te}
uniform float uPart, uOpen;
vec2 portrait(vec3 p) {
  float k = ${ut(Ut*300/1024)} / (${ut(Ut)} - p.z);
  return vec2(0.502 + p.x * k, 0.5 - (p.y - ${ut(Ue)}) * k);
}
void main() {
  vec3 nn = normalize(vNormal), v = normalize(uEye - vPos);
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
  wrap *= sunlit(vPos + nn * 0.03, 0.006);
  vec3 light = sky(nn) * ao + KEY_COLOR * 1.15 * wrap * ao;
  light += RIM_COLOR * 0.9 * (max(dot(nn, RIM_L), 0.0) + max(dot(nn, RIM_R), 0.0)) * step(uPart, 1.5);
  vec3 h = normalize(KEY + v);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(nn, v), 0.0), 5.0);
  vec3 c = base * light + gloss * ao * (KEY_COLOR * pow(max(dot(nn, h), 0.0), tight) * 1.7 + studio(reflect(-v, nn)) * (0.10 + fres * 0.5));
  color = vec4(develop(c), 1.0);
}`,fs=xt+`
layout(location = 0) in vec3 aRoot;
layout(location = 1) in vec2 aFur;
layout(location = 2) in vec4 aNormal;
layout(location = 3) in vec4 aFlow;
layout(location = 4) in vec4 aRand;
uniform float uRange, uWidth;
uniform vec3 uDrag;
${te}${Bt}
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim, vSun, vCollar;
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
  vec3 v = normalize(uEye - q);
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
  vSun = sunlitOnce(root + vNormal * 0.10);
  // the collar lights the throat
  vCollar = smoothstep(-0.12, -0.66, p.y) * smoothstep(0.15, 0.62, abs(p.x)) * smoothstep(-0.45, -0.10, p.z);
  // skin stretched by a folded ear turns to the lamps behind, the hair lying on it does not
  float fold = max(p.x < 0.0 ? uEar.y : uEar.w, 0.0);
  vRim *= 1.0 - min(fold * 1.6, 0.92) * smoothstep(0.62, 0.80, p.y) * smoothstep(0.74, 0.56, abs(p.x)) * smoothstep(0.22, 0.36, abs(p.x));
  gl_Position = lens(q);
}`,$t=pt+`
in vec3 vColor, vTangent, vNormal, vPos; in float vAlong, vAo, vRim, vSun, vCollar;
float strand(vec3 t, vec3 l, vec3 v, float power) {
  float th = dot(t, normalize(l + v));
  return pow(max(1.0 - th * th, 0.0), power);
}
void main() {
  vec3 t = normalize(vTangent), nn = normalize(vNormal), v = normalize(uEye - vPos);
  float ao = mix(vAo * vAo, 1.0, 0.25 * vAlong);
  float lit = max((dot(nn, KEY) + 0.35) / 1.35, 0.0) * vSun;
  float across = sqrt(max(1.0 - dot(t, KEY) * dot(t, KEY), 0.0));
  vec3 c = vColor * (sky(nn) * 0.95 * ao + KEY_COLOR * 1.30 * lit * mix(0.55, 1.0, across) * ao);
  c += KEY_COLOR * (0.010 + vColor * 0.62) * strand(normalize(t + nn * 0.12), KEY, v, 34.0) * lit * ao * vAlong;
  // light from behind shines through the tips: this is what separates fur from the backdrop
  float thin = pow(1.0 - max(dot(nn, v), 0.0), 3.4) * vAlong;
  float left = max(dot(nn, RIM_L) + 0.30, 0.0), right = max(dot(nn, RIM_R) + 0.30, 0.0);
  c += RIM_COLOR * (vColor * 2.2 + 0.20) * thin * (left * left + right * right) * 7.5 * vRim;
  c += GLOW * vCollar * uGlow * (vColor * 1.6 + 0.012);
  color = vec4(develop(c), 1.0);
}`,ds=xt+`
layout(location = 0) in vec2 aGrid;
uniform vec3 uCentre; uniform mat3 uFrame;
out vec3 vLocal, vPos;
void main() {
  float a = aGrid.x * 1.45, b = aGrid.y * 1.45;
  vec3 d = vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b));
  vLocal = d;
  vPos = torso(head(uCentre + uFrame * d * ${ut(Ne)}, 1.0));
  gl_Position = lens(vPos);
}`,ms=pt+`
in vec3 vLocal, vPos;
uniform vec3 uCentre; uniform mat3 uFrame, uHeadF;
uniform vec4 uLook;  // gaze x, gaze y, pupil, side
uniform vec2 uLids;  // margins, as elevation angles
void main() {
  vec3 d = normalize(vLocal);
  vec3 v = normalize(uEye - vPos);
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
}`,De=`
uniform vec3 uCentre; uniform mat3 uFrame;
uniform vec2 uLids; uniform float uUpper;
/** A point of the lid in the eye's own frame: across -1…1, from the root 0 to the edge 1. */
vec3 lid(vec2 at) {
  float a = at.x * 1.02;
  float almond = pow(max(1.0 - pow(abs(at.x), 2.4), 0.0), 0.85);
  float margin = mix(-0.16 - 0.10 * almond, uUpper > 0.5 ? uLids.x : uLids.y, almond);
  float theta = mix(uUpper > 0.5 ? 1.75 : -1.65, margin, at.y);
  float radius = ${ut(Ne)} * (1.055 + 0.050 * sin(at.y * 3.1416) + 0.018 * at.y);
  return vec3(sin(a), cos(a) * sin(theta), cos(a) * cos(theta)) * radius;
}
`,vs=xt+De+`
layout(location = 0) in vec2 aGrid; // as in lid(), then past 1 the rolled edge
out vec3 vPos, vNormal; out vec2 vGrid;
void main() {
  float roll = max(aGrid.y - 1.0, 0.0);
  vec3 p = lid(vec2(aGrid.x, min(aGrid.y, 1.0)));
  p *= 1.0 - roll * 0.10;
  vNormal = spin(uChestTurn, uHead * uFrame * normalize(normalize(p) + vec3(0.0, (uUpper > 0.5 ? -0.8 : 0.8) * roll, 0.0)));
  vPos = torso(head(uCentre + uFrame * p, 1.0));
  vGrid = aGrid;
  gl_Position = lens(vPos);
}`,gs=xt+te+De+`
layout(location = 0) in vec4 aSeed;
uniform float uWidth;
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim, vSun, vCollar;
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
  vTangent = spin(uChestTurn, uHead * uFrame * t);
  // lit like the brow around it, not like the ball underneath
  vNormal = spin(uChestTurn, uHead * uFrame * normalize(out_ + vec3(0.0, 0.1, 1.2)));
  vPos += normalize(cross(vTangent, normalize(uEye - vPos))) * edge * uWidth * (1.0 - 0.8 * along);
  vec3 rest = uCentre + uFrame * p;
  vColor = coat(rest, portrait(rest)) * mix(0.42, 0.95, aSeed.z * aSeed.z) * mix(0.5, 1.15, along) * mix(1.0, 0.25, lash);
  vAlong = along * 0.5; vAo = 0.85; vRim = 0.2; vSun = 1.0; vCollar = 0.0;
  gl_Position = lens(vPos);
}`,ws=pt+`
in vec3 vPos, vNormal; in vec2 vGrid;
uniform float uUpper;
uniform vec3 uLidColor;
void main() {
  vec3 nn = normalize(vNormal), v = normalize(uEye - vPos);
  float hair = noise(vec2(vGrid.x * 60.0 + vGrid.y * 5.0, vGrid.y * 7.0));
  vec3 base = uLidColor * (0.7 + 0.5 * hair);
  float edge = smoothstep(0.86, 0.97, vGrid.y);
  base = mix(base, vec3(0.012, 0.008, 0.008), edge);
  float lit = max((dot(nn, KEY) + 0.3) / 1.3, 0.0);
  vec3 c = base * (sky(nn) + KEY_COLOR * 1.4 * lit);
  c += KEY_COLOR * 0.02 * pow(max(dot(nn, normalize(KEY + v)), 0.0), 24.0);
  color = vec4(develop(c), 1.0);
}`,xs=xt+`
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
  q += spin(uChestTurn, uHead * vec3(0.0, -0.16, -0.10)) * aSpan.w * along * along + uDrag * 1.1 * along * along;
  vec3 v = normalize(uEye - q);
  q += normalize(cross(dir, v)) * edge * uWidth * (1.0 - 0.8 * along);
  vAlong = along;
  gl_Position = lens(q);
}`,Rs=pt+`
in float vAlong;
void main() { color = vec4(develop(mix(vec3(0.30, 0.28, 0.27), vec3(0.62, 0.68, 0.74), vAlong)), 1.0) * mix(0.85, 0.25, vAlong); }`,ee=`
uniform vec4 uBones[${Fe*2}];
uniform float uMirror, uBreath, uRange;
vec4 gTurn;
vec3 follow(vec3 p, vec2 bones, float share) {
  int a = int(bones.x) * 2, b = int(bones.y) * 2;
  vec4 ra = uBones[a], da = uBones[a + 1], rb = uBones[b], db = uBones[b + 1];
  float s = dot(ra, rb) < 0.0 ? -share : share;
  vec4 r = ra * (1.0 - share) + rb * s, d = da * (1.0 - share) + db * s;
  float l = 1.0 / length(r);
  r *= l; d *= l;
  gTurn = r;
  return spin(r, p) + 2.0 * (r.w * d.xyz - d.w * r.xyz + cross(r.xyz, d.xyz));
}
/** Ribs widen with the lungs. */
vec3 breathe(vec3 p) {
  vec3 d = (p - vec3(0.0, -1.32, 0.10)) / vec3(0.70, 0.55, 0.60);
  return p + vec3(0.10 * p.x, 0.012, 0.055) * exp(-dot(d, d)) * uBreath;
}
`,bs=rt+wt+ee+`
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aBones;
layout(location = 2) in vec4 aNormal;
layout(location = 3) in vec2 aUv;
out vec2 vUv; out vec3 vRest, vPos; out vec4 vTurn;
void main() {
  vec3 p = aPos * uRange;
  p.x *= uMirror;
  p = breathe(p);
  vUv = aUv; vRest = aNormal.xyz;
  vPos = follow(p, aBones, aNormal.w);
  vTurn = gTurn;
  gl_Position = lens(vPos);
}`,ys=pt+`
in vec2 vUv; in vec3 vRest, vPos; in vec4 vTurn;
uniform sampler2D uSuitMap, uBumpMap, uGlossMap;
uniform float uLamp, uMirror;
vec3 spin(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float gloss(vec3 nn, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(l + v);
  float a = rough * rough, d = max(dot(nn, h), 0.0);
  float k = d * d * (a * a - 1.0) + 1.0;
  return a * a / (k * k * 3.1416) * max(dot(nn, l), 0.0) * 0.8;
}
/** The studio as a surface this rough mirrors it. */
vec3 mirrored(vec3 r, float rough) {
  float wide = 0.06 + 0.55 * rough;
  vec3 c = sky(r) * mix(0.55, 0.75, rough);
  c += KEY_COLOR * 2.2 / (1.0 + 5.0 * rough) * softbox(r, KEY, 0.86 - 0.3 * rough, wide);
  c += RIM_COLOR * 4.2 / (1.0 + 3.0 * rough) * (softbox(r, RIM_L, 0.74 - 0.3 * rough, wide) + softbox(r, RIM_R, 0.74 - 0.3 * rough, wide));
  return c;
}
void main() {
  if (uLamp > 0.5) {
    vec3 hot = mix(vec3(0.30, 0.86, 0.97), vec3(0.92, 1.0, 1.0), clamp(uGlow * 0.55, 0.0, 1.0));
    color = vec4(hot * min(0.55 + 0.45 * uGlow, 1.0), 1.0);
    return;
  }
  vec3 rest = normalize(vRest) + (texture(uBumpMap, vUv).rgb * 2.0 - 1.0);
  rest.x *= uMirror;
  vec3 nn = spin(normalize(vTurn), normalize(rest)), v = normalize(uEye - vPos);
  vec3 base = texture(uSuitMap, vUv).rgb, g = texture(uGlossMap, vUv).rgb;
  float rough = g.r, metal = g.g, ao = g.b * g.b;
  float sun = sunlit(vPos + nn * 0.02, 0.005);
  float wrap = max((dot(nn, KEY) + 0.12) / 1.12, 0.0) * sun;
  vec3 light = sky(nn) * 0.62 * ao + KEY_COLOR * 1.25 * wrap;
  light += RIM_COLOR * 0.6 * (max(dot(nn, RIM_L), 0.0) + max(dot(nn, RIM_R), 0.0)) * ao;
  vec3 c = base * base * 1.9 * (1.0 - metal * 0.75) * light + base * 0.22 * light;
  float graze = pow(1.0 - max(dot(nn, v), 0.0), 5.0);
  vec3 f = mix(vec3(0.022), base * 0.88, metal) + (1.0 - rough) * mix(0.10, 0.45, metal) * graze;
  c += f * mirrored(reflect(-v, nn), rough) * ao * mix(0.45, 1.0, sun);
  c += f * KEY_COLOR * 1.6 * gloss(nn, v, KEY, max(rough, 0.28)) * sun;
  color = vec4(develop(c), 1.0);
}`,Es=rt+wt+ee+`
uniform vec3 uCentre, uAxis, uFacing; uniform vec2 uSpan; uniform float uBone;
out vec2 vAt; out float vSeen;
void main() {
  vec2 at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vAt = at;
  vec3 flip = vec3(uMirror, 1.0, 1.0);
  vec3 centre = follow(uCentre * flip, vec2(uBone), 0.0);
  vec3 axis = spin(gTurn, uAxis * flip), out_ = spin(gTurn, uFacing * flip), v = normalize(uEye - centre);
  vSeen = smoothstep(0.05, 0.55, dot(out_, v));
  gl_Position = lens(centre + axis * at.x * uSpan.x + normalize(cross(out_, axis)) * at.y * uSpan.y);
}`,Ls=pt+`
in vec2 vAt; in float vSeen; uniform float uStrength;
void main() {
  float f = max(1.0 - dot(vAt, vAt), 0.0);
  color = vec4(GLOW * f * f * f * uStrength * uGlow * vSeen, 0.0);
}`,Gt=`
uniform vec3 uTail[${nt}], uTailSide[${nt}];
float girth(float s) { return mix(0.105, 0.165, smoothstep(0.0, 0.35, s)) * sqrt(max(1.0 - pow(s, 7.0), 0.0)) * mix(1.0, 0.80, s); }
void tube(float s, float angle, out vec3 centre, out vec3 along, out vec3 out_) {
  float at = clamp(s, 0.0, 0.9999) * ${ut(nt-1)};
  int i = int(at); float t = at - float(i);
  vec3 a = uTail[max(i - 1, 0)], b = uTail[i], c = uTail[i + 1], d = uTail[min(i + 2, ${nt-1})];
  centre = 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
  along = normalize((c - a) + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * t + 3.0 * (3.0 * b - a - 3.0 * c + d) * t * t);
  vec3 side = mix(uTailSide[i], uTailSide[i + 1], t);
  side = normalize(side - along * dot(side, along));
  out_ = cos(angle) * side + sin(angle) * cross(along, side);
}
vec3 rings(float s) {
  float band = smoothstep(-0.25, 0.25, sin(s * 34.0 - 1.1));
  vec3 c = mix(vec3(0.200, 0.158, 0.125), vec3(0.022, 0.017, 0.016), band);
  c = mix(vec3(0.085, 0.064, 0.052), c, smoothstep(0.02, 0.12, s));
  return mix(c, vec3(0.018, 0.014, 0.013), smoothstep(0.90, 0.95, s));
}
`,As=rt+wt+Gt+Bt+`
layout(location = 0) in vec2 aAt;
out vec3 vPos, vNormal; out float vS;
void main() {
  vec3 centre, along, out_;
  tube(aAt.x, aAt.y, centre, along, out_);
  vPos = centre + out_ * girth(aAt.x); vNormal = out_; vS = aAt.x;
  gl_Position = lens(vPos);
}`,_s=pt+Gt+`
in vec3 vPos, vNormal; in float vS;
void main() {
  vec3 nn = normalize(vNormal);
  color = vec4(develop(rings(vS) * 0.35 * (sky(nn) + KEY_COLOR * max(dot(nn, KEY), 0.0) * sunlit(vPos + nn * 0.05, 0.008))), 1.0);
}`,Ts=rt+wt+Gt+Bt+`
layout(location = 0) in vec2 aAt;
layout(location = 1) in vec4 aRand;
uniform float uWidth;
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim, vSun, vCollar;
void main() {
  float grow = float(gl_VertexID >> 1) / 4.0;
  float edge = gl_VertexID == 8 ? 0.0 : (gl_VertexID % 2 == 0 ? -1.0 : 1.0);
  vec3 centre, along, out_;
  tube(aAt.x, aAt.y, centre, along, out_);
  vec3 root = centre + out_ * girth(aAt.x), around = cross(along, out_);
  float len = mix(0.07, 0.215, smoothstep(0.0, 0.25, aAt.x)) * (0.65 + 0.6 * aRand.x);
  float tuft = sin(aAt.x * 90.0 + aAt.y * 5.0) * 0.5 + sin(aAt.y * 7.0 - aAt.x * 60.0) * 0.5;
  vec3 comb = normalize(along + around * ((aRand.y - 0.5) * 0.6 + 0.25 * tuft));
  vec3 rise = normalize(out_ * 0.95 + comb * 0.7), fall = normalize(out_ * mix(0.15, 0.45, aRand.z) + comb);
  float bend = grow * grow;
  vec3 q = root + (rise * (grow - 0.5 * bend) + fall * bend * 0.62) * len;
  vTangent = normalize(rise * (1.0 - grow) + fall * 1.24 * grow);
  vec3 v = normalize(uEye - q);
  q += normalize(cross(vTangent, v)) * edge * uWidth * (0.8 + 0.5 * aRand.w) * (1.0 - 0.85 * bend);
  vColor = rings(aAt.x + 0.035 * grow + 0.012 * (aRand.w - 0.5)) * mix(0.70, 1.40, aRand.w * aRand.w + 0.15 * tuft) * mix(0.40, 1.15, smoothstep(0.0, 0.7, grow));
  vNormal = out_; vPos = q; vAlong = grow; vAo = 0.92; vRim = 0.75; vCollar = 0.0;
  vSun = sunlitOnce(root + out_ * 0.12);
  gl_Position = lens(q);
}`,Ss=rt+wt+ee+`
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aBones;
layout(location = 2) in vec4 aNormal;
void main() { gl_Position = lens(follow(aPos * uRange * vec3(uMirror, 1.0, 1.0), aBones, aNormal.w)); }`,ks=xt+`
layout(location = 0) in vec3 aPos;
uniform float uRange;
void main() { vec3 p = aPos * uRange; gl_Position = lens(torso(head(p, headShare(p)))); }`,Fs=rt+wt+Gt+`
layout(location = 0) in vec2 aAt;
void main() {
  vec3 centre, along, out_;
  tube(aAt.x, aAt.y, centre, along, out_);
  gl_Position = lens(centre + out_ * (girth(aAt.x) + 0.09));
}`,Zt=rt+"void main() {}",Ms=rt+`
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
  gl_Position = vec4(vAt, 0.99999, 1.0);
}`,Re=13,Is=pt+`
in vec2 vAt;
uniform mat3 uRay;   // screen to direction: right, up, forward, scaled to the frame
uniform float uFloor, uCentreX;
uniform vec4 uBlockers[${Re}];
const vec3 BACK = vec3(0.150, 0.175, 0.202), EDGE = vec3(0.045, 0.052, 0.062);
void main() {
  float d = length((vAt - vec2(0.0, 0.10)) * vec2(0.92, 1.0));
  vec3 c = mix(BACK, EDGE, smoothstep(0.05, 1.25, d));
  vec3 ray = uRay * vec3(vAt, 1.0);
  if (ray.y < -1e-4) {
    vec3 p = uEye + ray * ((uFloor - uEye.y) / ray.y);
    float away = length((p.xz - vec2(uCentreX, 0.0)) * vec2(1.0, 0.85));
    vec3 ground = mix(vec3(0.215, 0.245, 0.275), vec3(0.055, 0.064, 0.076), smoothstep(0.2, 5.5, away));
    ground *= 0.985 + 0.03 * noise(p.xz * 26.0);
    float open = 1.0;
    for (int i = 0; i < ${Re}; i++) {
      vec3 to = uBlockers[i].xyz - p;
      float r = uBlockers[i].w, far = dot(to, to);
      open *= 1.0 - 0.92 * clamp(to.y / sqrt(far), 0.0, 1.0) * min(r * r / far, 1.0);
    }
    float sun = sunlit(p, 0.022);
    ground *= mix(0.12, 1.0, open) * mix(0.62, 1.0, sun);
    // the floor runs up into the wall without a line
    float beyond = dot(p.xz - vec2(uCentreX, 0.0), -normalize(uEye.xz - vec2(uCentreX, 0.0)));
    c = mix(ground, c, smoothstep(1.0, 9.0, beyond));
  }
  color = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`,be=64e3,ye=11e3,Ee=24,Le=700,Os=24,zs=10,Ae=[44,14],Nt=1024,Ps=2.9,Us=[-.27,.49,.8288];function _e(o,e,t){const[s,i,n,a,r,l]=[Math.cos(o),Math.sin(o),Math.cos(e),Math.sin(e),Math.cos(t),Math.sin(t)];return new Float32Array([s*r+i*a*l,n*l,-i*r+s*a*l,-s*l+i*a*r,n*r,i*l+s*a*r,i*n,-a,s*n])}function X(o,e,t){const s=o.createProgram();for(const[i,n]of[[o.VERTEX_SHADER,e],[o.FRAGMENT_SHADER,t]]){const a=o.createShader(i);o.shaderSource(a,n),o.compileShader(a),o.attachShader(s,a),o.deleteShader(a)}return o.linkProgram(s),{id:s,at:{}}}function Ns(o,e){if(!o.getProgramParameter(e.id,o.LINK_STATUS)){const s=(o.getAttachedShaders(e.id)??[]).map(i=>o.getShaderInfoLog(i));throw new Error(`character shader: ${o.getProgramInfoLog(e.id)} ${s.join(" ")}`)}const t=o.getProgramParameter(e.id,o.ACTIVE_UNIFORMS);for(let s=0;s<t;s++){const{name:i}=o.getActiveUniform(e.id,s);e.at[i]=o.getUniformLocation(e.id,i)}}function Ot(o,e,t){const s=o.createTexture();return o.bindTexture(o.TEXTURE_2D,s),o.texImage2D(o.TEXTURE_2D,0,t?o.SRGB8_ALPHA8:o.RGBA8,o.RGBA,o.UNSIGNED_BYTE,e),o.generateMipmap(o.TEXTURE_2D),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,o.LINEAR_MIPMAP_LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,o.CLAMP_TO_EDGE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,o.CLAMP_TO_EDGE),s}function Ds(o){const e=o.createTexture();o.bindTexture(o.TEXTURE_2D,e),o.texStorage2D(o.TEXTURE_2D,1,o.DEPTH_COMPONENT24,Nt,Nt),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_COMPARE_MODE,o.COMPARE_REF_TO_TEXTURE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MAG_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,o.CLAMP_TO_EDGE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,o.CLAMP_TO_EDGE);const t=o.createFramebuffer();return o.bindFramebuffer(o.FRAMEBUFFER,t),o.framebufferTexture2D(o.FRAMEBUFFER,o.DEPTH_ATTACHMENT,o.TEXTURE_2D,e,0),o.drawBuffers([o.NONE]),o.bindFramebuffer(o.FRAMEBUFFER,null),{map:e,frame:t}}function Cs({hips:o,chest:e,joints:{left:t,right:s}}){const i=n=>[[...n.ball,.17],[...n.heel,.17],[...n.knee,.19],[...n.wrist,.14],[...n.elbow,.16]];return new Float32Array([...i(t),...i(s),[..._(o,[0,-2,-.1]),.48],[..._(e,[0,-1.35,-.1]),.6],[..._(e,[0,.35,.1]),.8]].flat())}function Bs(o,e,t){const s=[],i=[];for(let n=0;n<=e;n++)for(let a=0;a<=o;a++)if(s.push(...t(a/o,n/e)),a<o&&n<e){const r=n*(o+1)+a;i.push(r,r+1,r+o+1,r+1,r+o+2,r+o+1)}return{points:new Float32Array(s),faces:new Uint16Array(i)}}function Gs(o){const e=o.getExtension("WEBGL_debug_renderer_info"),t=String(o.getParameter(e?e.UNMASKED_RENDERER_WEBGL:o.RENDERER));return/swiftshader|llvmpipe|softpipe|software|basic render/i.test(t)}function Hs(o,e){const t=o.getContext("webgl2",{antialias:!0,alpha:!1,failIfMajorPerformanceCaveat:!0});if(!t)throw new Error("no WebGL2");if(Gs(t))throw new Error("no graphics card");const s={backdrop:X(t,Ms,Is),skin:X(t,us,ps),hair:X(t,fs,$t),eye:X(t,ds,ms),lid:X(t,vs,ws),lash:X(t,gs,$t),whisker:X(t,xs,Rs),suit:X(t,bs,ys),glow:X(t,Es,Ls),tail:X(t,As,_s),tailHair:X(t,Ts,$t),shadeSuit:X(t,Ss,Zt),shadeHead:X(t,ks,Zt),shadeTail:X(t,Fs,Zt)};Object.values(s).forEach(c=>Ns(t,c));const i=(c,f)=>{t.bindBuffer(c,t.createBuffer()),t.bufferData(c,f,t.STATIC_DRAW)},n=(c,f,G,C,H,Z,lt=0)=>{t.enableVertexAttribArray(c),t.vertexAttribPointer(c,f,G,C,H,Z),t.vertexAttribDivisor(c,lt)},a=c=>{const f=t.createVertexArray();return t.bindVertexArray(f),c(),t.bindVertexArray(null),f},r=c=>{const f=e.parts[c];return{count:f.indices,vao:a(()=>{i(t.ARRAY_BUFFER,new Uint8Array(e.buffers,f.vertex,f.vertices*V)),n(0,3,t.SHORT,!0,V,0),Uo.includes(c)?(n(1,2,t.UNSIGNED_BYTE,!1,V,6),n(2,4,t.BYTE,!0,V,8),n(3,2,t.UNSIGNED_SHORT,!0,V,12)):(n(1,2,t.UNSIGNED_BYTE,!0,V,6),n(2,4,t.BYTE,!0,V,8)),i(t.ELEMENT_ARRAY_BUFFER,new Uint16Array(e.buffers,f.index,f.indices))})}},l=Object.fromEntries(Object.keys(e.parts).map(c=>[c,r(c)])),u=a(()=>{i(t.ARRAY_BUFFER,Co(e,be)),n(0,3,t.SHORT,!0,mt,0,1),n(1,2,t.UNSIGNED_BYTE,!0,mt,6,1),n(2,4,t.BYTE,!0,mt,8,1),n(3,4,t.BYTE,!0,mt,12,1),n(4,4,t.UNSIGNED_BYTE,!0,mt,16,1)}),p=Ho(),v=a(()=>{i(t.ARRAY_BUFFER,p),n(0,3,t.FLOAT,!1,28,0,1),n(1,4,t.FLOAT,!1,28,12,1)}),w=(c,f,G)=>{const{points:C,faces:H}=Bs(c,f,G);return{count:H.length,vao:a(()=>{i(t.ARRAY_BUFFER,C),n(0,2,t.FLOAT,!1,8,0),i(t.ELEMENT_ARRAY_BUFFER,H)})}},b=w(Ee,Ee,(c,f)=>[c*2-1,f*2-1]),E=w(Os,zs,(c,f)=>[c*2-1,f*1.25]),k=a(()=>{i(t.ARRAY_BUFFER,Go(Le)),n(0,4,t.FLOAT,!1,16,0,1)}),L=w(Ae[0],Ae[1],(c,f)=>[c,f*Math.PI*2]),y=a(()=>{i(t.ARRAY_BUFFER,Bo(ye)),n(0,2,t.FLOAT,!1,24,0,1),n(1,4,t.FLOAT,!1,24,8,1)}),T=t.createVertexArray(),F=Ot(t,e.fur,!0),M=Ot(t,e.suit,!0),A=Ot(t,e.bump,!1),I=Ot(t,e.gloss,!1),R=Ds(t);let D=1,[O,N]=[o.width,o.height];return{draw:({pose:c,body:f,tail:G,shot:C,covered:H})=>{const Z=_e(c.yaw,c.pitch,-c.roll),lt=as(C,O,N,H),{turn:Ce,shift:Be}=f.chest,oe=_(f.hips,[0,-1.5,0]),se=ls(Us,[oe[0],oe[1],0],Ps),Ge=[c.dragX,c.dragY,c.dragZ],He=new Float32Array(G.nodes.flat()),qe=new Float32Array(G.sides.flat()),_t=.36*lt.pixel,j=({id:S,at:m},dt=!1)=>(t.useProgram(S),t.uniformMatrix4fv(m.uView,!1,dt?se:lt.matrix),t.uniform3f(m.uEye,...lt.eye),t.uniformMatrix4fv(m.uSun,!1,se),t.uniform4f(m.uChestTurn,...Ce),t.uniform3f(m.uChestShift,...Be),t.uniformMatrix3fv(m.uHead,!1,Z),t.uniformMatrix3fv(m.uHeadF,!1,Z),t.uniform2f(m.uPush,c.crane,c.push),t.uniform4f(m.uMouth,c.jaw,c.round,c.wide,c.upperLip),t.uniform4f(m.uSmile,c.smileL,c.smileR,c.press,c.sniff),t.uniform4f(m.uBrow,c.browInL,c.browOutL,c.browInR,c.browOutR),t.uniform4f(m.uEar,c.earSwivelL,c.earFoldL,c.earSwivelR,c.earFoldR),t.uniform1f(m.uCheek,c.squint),t.uniform1f(m.uGlow,c.glow),t.uniform1f(m.uBreath,c.breath),t.uniform1f(m.uRange,e.range),t.uniform3f(m.uDrag,...Ge),t.uniform3fv(m["uTail[0]"],He),t.uniform3fv(m["uTailSide[0]"],qe),t.uniform1i(m.uFurMap,0),t.uniform1i(m.uSuitMap,1),t.uniform1i(m.uBumpMap,2),t.uniform1i(m.uGlossMap,3),t.uniform1i(m.uShade,4),m),ot=({vao:S,count:m})=>{t.bindVertexArray(S),t.drawElements(t.TRIANGLES,m,t.UNSIGNED_SHORT,0)},Tt=(S,m)=>{t.uniform1f(S.uMirror,m),t.uniform4fv(S["uBones[0]"],m<0?f.left:f.right)},ie=S=>{Tt(S,1),ot(l.torso);for(const m of[1,-1])Tt(S,m),["arm","hand","leg","boot"].forEach(dt=>ot(l[dt]))};[F,M,A,I].forEach((S,m)=>{t.activeTexture(t.TEXTURE0+m),t.bindTexture(t.TEXTURE_2D,S)}),t.enable(t.DEPTH_TEST),t.depthFunc(t.LEQUAL),t.depthMask(!0),t.disable(t.BLEND),t.activeTexture(t.TEXTURE4),t.bindTexture(t.TEXTURE_2D,null),t.bindFramebuffer(t.FRAMEBUFFER,R.frame),t.viewport(0,0,Nt,Nt),t.clear(t.DEPTH_BUFFER_BIT),t.enable(t.POLYGON_OFFSET_FILL),t.polygonOffset(2,4),ie(j(s.shadeSuit,!0)),j(s.shadeHead,!0),ot(l.head),j(s.shadeTail,!0),ot(L),t.disable(t.POLYGON_OFFSET_FILL),t.bindFramebuffer(t.FRAMEBUFFER,null),t.bindTexture(t.TEXTURE_2D,R.map),t.viewport(0,0,O,N),t.clear(t.DEPTH_BUFFER_BIT);let g=j(s.suit);t.uniform1f(g.uLamp,0),ie(g),t.uniform1f(g.uLamp,1);for(const S of[1,-1])Tt(g,S),S>0&&ot(l.torsoLights),ot(l.armLights);j(s.tail),ot(L),g=j(s.tailHair),t.uniform1f(g.uWidth,Math.max(.0075/Math.sqrt(D),_t)),t.bindVertexArray(y),t.drawArraysInstanced(t.TRIANGLE_STRIP,0,9,Math.round(ye*D)),g=j(s.skin),t.uniform1f(g.uOpen,c.jaw),["head","nose","tongue","lower","upper"].forEach((S,m)=>{t.uniform1f(g.uPart,m),ot(l[S])}),g=j(s.hair);const Ve=Math.round(be*D);t.uniform1f(g.uWidth,Math.max(.0048/Math.sqrt(D),_t)),t.bindVertexArray(u),t.drawArraysInstanced(t.TRIANGLE_STRIP,0,9,Ve);for(const S of[-1,1]){const m=S<0?c.lidL:c.lidR,dt=_e(S*.09,-.02,S*-.1),St=[-.16+.7*m,-.16-(.46-.3*c.squint)*Math.min(m,1)],bt=ht=>{t.uniform3f(ht.uCentre,S*Wt[0],Wt[1],Wt[2]),t.uniformMatrix3fv(ht.uFrame,!1,dt),t.uniform2f(ht.uLids,St[0],St[1])};g=j(s.eye),bt(g),t.uniform4f(g.uLook,c.gazeX+S*.015,c.gazeY,c.pupil,S),ot(b),g=j(s.lid),bt(g),t.uniform3f(g.uLidColor,.022,.015,.013);for(const ht of[0,1])t.uniform1f(g.uUpper,ht),ot(E);g=j(s.lash),bt(g),t.uniform1f(g.uWidth,Math.max(.0042,_t)),t.bindVertexArray(k);for(const ht of[0,1])t.uniform1f(g.uUpper,ht),t.drawArraysInstanced(t.TRIANGLE_STRIP,0,9,Le)}g=j(s.backdrop),t.uniformMatrix3fv(g.uRay,!1,lt.ray),t.uniform1f(g.uFloor,Qt),t.uniform1f(g.uCentreX,C.x),t.uniform4fv(g["uBlockers[0]"],Cs(f)),t.bindVertexArray(T),t.drawArrays(t.TRIANGLES,0,3),t.enable(t.BLEND),t.depthMask(!1),t.blendFunc(t.ONE,t.ONE_MINUS_SRC_ALPHA),g=j(s.whisker),t.uniform1f(g.uWidth,Math.max(.0035,_t*1.4)),t.bindVertexArray(v),t.drawArraysInstanced(t.TRIANGLE_STRIP,0,18,p.length/7),t.blendFunc(t.ONE,t.ONE),g=j(s.glow),t.bindVertexArray(T),t.uniform1f(g.uStrength,.42);for(const{limb:S,bone:m,at:dt,facing:St,axis:bt,half:ht}of e.glows){t.uniform3f(g.uCentre,...dt),t.uniform3f(g.uAxis,...bt),t.uniform3f(g.uFacing,...St),t.uniform2f(g.uSpan,...ht),t.uniform1f(g.uBone,m);for(const Ye of S?[1,-1]:[1])Tt(g,Ye),t.drawArrays(t.TRIANGLE_STRIP,0,4)}t.bindVertexArray(null)},setDetail:c=>{D=c},resize:(c,f)=>{O=o.width=c,N=o.height=f},dispose:()=>{var c;return(c=t.getExtension("WEBGL_lose_context"))==null?void 0:c.loseContext()}}}const qs=.05;async function js(o,{source:e,status:t,bus:s,reports:i,wholeWindow:n=!1,covered:a=()=>0},r,l){const u=await Do(r);r.throwIfAborted();const p=Hs(o,u);for(const f of[u.fur,u.suit,u.bump,u.gloss])f.close();const v=new Xo(s),w=new Fo(Math.random,n,i),b=new os(matchMedia("(pointer: coarse)").matches?1:0,n?Wo:Pe),E=()=>Math.min(a()/Math.max(o.clientHeight,32),.5),k=new tt(E(),5,1);let L="resting",y=0,T=performance.now(),F=!0,M=!1;const A=()=>{const{hair:f,density:G,pixels:C}=b.quality,[H,Z]=[Math.max(o.clientWidth,32),Math.max(o.clientHeight,32)],lt=Math.min(devicePixelRatio||1,G,Math.sqrt(C/(H*Z)));p.setDetail(f),p.resize(Math.round(H*lt),Math.round(Z*lt))},I=()=>{M||(M=!0,cancelAnimationFrame(y),v.release(),x.disconnect(),c.disconnect(),o.removeEventListener("webglcontextlost",D),p.dispose())},R=f=>{M||(I(),l(f))},D=()=>R("the browser took the WebGL context away"),O=(f,G)=>{L=v.at(G,t());const C=e(),H=w.update(f,{mood:L,interruptions:v.interruptions,voice:C&&Je(C),shape:C?Qe(C):"MBP",heard:v.heard}),Z=k.to(E(),f);F&&p.draw({...H,covered:Z})},N=()=>{if(M)return;y=requestAnimationFrame(N);const f=performance.now(),G=f-T;T=f;const C=F?b.frame(G):"keep";if(C==="stop")return R("too slow on this device");C==="lower"&&A();try{O(Math.min(G/1e3,qs),f)}catch(H){R(H instanceof Error?H.message:String(H))}},x=new ResizeObserver(()=>{M||(A(),O(0,performance.now()))}),c=new IntersectionObserver(([f])=>{F=f.isIntersecting});return o.addEventListener("webglcontextlost",D),A(),O(0,T),x.observe(o),c.observe(o),y=requestAnimationFrame(N),{get mood(){return L},get fps(){return b.fps},get trick(){return w.trick},play:f=>w.play(f),stop:()=>w.stop(),dispose:I}}export{js as openStage};
