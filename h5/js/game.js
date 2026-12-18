(function(){
"use strict";

var ASSETS={
 bg:"assets/bg/bg-battle-mock.jpg",
 gate:"assets/gate/gate-fortress-mock.png",
 cannon:"assets/gate/cannon-dragon-mock.png",
 shanxiao:"assets/enemies/enemy-shanhai-red.png",
 zhibing:"assets/enemies/enemy-shanhai-teal.png",
 qingluo:"assets/chars/qingluo/idle.png",
 bullet:"assets/bullets/bullet-talisman.png",
 skillSheet:"assets/ui/skill-icons-sheet.jpg",
 settleBanner:"assets/ui/settle-banner.png",
 hudTop:"assets/ui/hud-top-wood.png"
};
var imgs={};var assetsReady=false;var assetsFailed=false;
function loadAssets(done){
 var keys=Object.keys(ASSETS),left=keys.length;
 if(!left){assetsReady=true;done&&done();return;}
 keys.forEach(function(k){
  var im=new Image();
  im.onload=function(){left-=1;if(left<=0){assetsReady=true;done&&done();}};
  im.onerror=function(){left-=1;assetsFailed=true;if(left<=0){assetsReady=true;done&&done();}};
  im.src=ASSETS[k]+"?v=art4";
  imgs[k]=im;
 });
}
function drawImg(im,x,y,w,h){
 if(!im||!im.complete||!im.naturalWidth)return false;
 ctx.drawImage(im,x,y,w,h);return true;
}
function drawImgCover(im,dx,dy,dw,dh){
 if(!im||!im.complete||!im.naturalWidth)return false;
 var iw=im.naturalWidth,ih=im.naturalHeight,scale=Math.max(dw/iw,dh/ih);
 var sw=dw/scale,sh=dh/scale,sx=(iw-sw)/2,sy=(ih-sh)/2;
 ctx.drawImage(im,sx,sy,sw,sh,dx,dy,dw,dh);return true;
}
function drawImgContain(im,dx,dy,dw,dh){
 if(!im||!im.complete||!im.naturalWidth)return false;
 var iw=im.naturalWidth,ih=im.naturalHeight,scale=Math.min(dw/iw,dh/ih);
 var w=iw*scale,h=ih*scale;
 ctx.drawImage(im,dx+(dw-w)/2,dy+(dh-h)/2,w,h);return true;
}
var SKILLS=[
{id:"F1",name:"连珠符",desc:"主炮连发+1",apply:function(p){p.burst+=1;}},
{id:"F2",name:"崩山符",desc:"命中后小范围爆炸",apply:function(p){p.explode=true;p.explodeR=Math.max(p.explodeR,42);}},
{id:"J1",name:"三才齐射",desc:"横向弹道+1",apply:function(p){p.spread+=1;}},
{id:"J2",name:"剑气贯穿",desc:"穿透+1",apply:function(p){p.pierce+=1;}},
{id:"Z1",name:"玄冰篆",desc:"命中减速",apply:function(p){p.slow=true;}},
{id:"G1",name:"符伤强化",desc:"主炮伤害+25%",apply:function(p){p.dmgMul*=1.25;}}
];
var STAGES=[
{id:1,title:"第1关 · 山门初鸣",waves:[{count:8,hp:18,speed:38,interval:0.85},{count:10,hp:22,speed:42,interval:0.75},{count:12,hp:26,speed:46,interval:0.7}],companion:null,reward:{coin:30,scrap:8},story:"pre1"},
{id:2,title:"第2关 · 青萝试阵",waves:[{count:10,hp:24,speed:42,interval:0.75},{count:12,hp:28,speed:46,interval:0.68},{count:14,hp:32,speed:50,interval:0.62}],companion:"qingluo",reward:{coin:45,scrap:12},story:"pre2"},
{id:3,title:"第3关 · 云梯妖径",waves:[{count:12,hp:30,speed:48,interval:0.7},{count:14,hp:34,speed:52,interval:0.62},{count:16,hp:40,speed:56,interval:0.55}],companion:null,reward:{coin:60,scrap:16},story:"pre3"}
];
var STORIES={
 pre1:[
  {name:"",text:"夜风掠过青冥山门。"},
  {name:"守门人",text:"山影在动。守住。"}
 ],
 pre2:[
  {name:"青萝",who:"qingluo",text:"我来了。"},
  {name:"青萝",who:"qingluo",text:"门危时，点护阙。"},
  {name:"青萝",who:"qingluo",text:"别逞强。"}
 ],
 pre3:[
  {name:"青萝",who:"qingluo",text:"前面妖气更重。"},
  {name:"青萝",who:"qingluo",text:"我先去探路。山门交给你。"}
 ],
 ending:[
  {name:"",text:"山门暂稳。"},
  {name:"青萝",who:"qingluo",text:"还行。下次见。"}
 ]
};
function el(id){return document.getElementById(id);}
function setStageHud(){
 var stage=STAGES[state.stageIndex];
 var num=el("hud-stage-num"), wave=el("hud-wave-num"), name=el("hud-stage-name"), legacy=el("hud-stage");
 var artMap={1:"stage-shanmen",2:"stage-qingluo",3:"stage-yunti"};
 if(num)num.textContent=String(stage.id);
 if(wave)wave.textContent=(state.waveIndex+1)+"/"+stage.waves.length;
 if(name){var key=artMap[stage.id]||"stage-shanmen";name.src="assets/ui/arttext/"+key+".png";name.alt=stage.title.replace(/^第\d+关\s*·\s*/,"");}
 else if(legacy)legacy.textContent=stage.title+" · 波次 "+(state.waveIndex+1)+"/"+stage.waves.length;
}

var screens={menu:el("screen-menu"),battle:el("screen-battle"),settle:el("screen-settle"),story:el("screen-story")};
var modalUpgrade=el("modal-upgrade"),modalPause=el("modal-pause");
var canvas=el("game"),ctx=canvas.getContext("2d");
var claimed=false;
var storyPlay={lines:[],index:0,onDone:null};
var QING_COLORS=["#7fe0c8","#5ec4a4","#a8fff0","#2f6b5a","#c8fff4","#3aa88a"];
var state={screen:"menu",stageIndex:0,running:false,paused:false,waitingUpgrade:false,gateHp:100,gateMax:100,coin:0,scrap:0,xp:0,level:1,xpNeed:40,waveIndex:0,spawned:0,spawnTimer:0,enemies:[],bullets:[],particles:[],fireCd:0,companionFireCd:0,skillCd:0,skillReady:true,shield:0,shieldT:0,skillFxT:0,rerolls:2,doubled:false,settleReward:null,won:false,player:null,lastTs:0};
function showScreen(name){state.screen=name;Object.keys(screens).forEach(function(k){screens[k].classList.toggle("hidden",k!==name);});}
function renderStoryLine(){
 var line=storyPlay.lines[storyPlay.index]||{name:"",text:""};
 var nameEl=el("story-name"),textEl=el("story-text"),port=el("story-portrait"),plate=nameEl&&nameEl.parentElement;
 if(nameEl)nameEl.textContent=line.name||"";
 if(plate)plate.style.display=line.name?"block":"none";
 if(textEl){textEl.textContent=line.text||"";textEl.style.animation="none";void textEl.offsetWidth;textEl.style.animation="";}
 if(port){
  if(line.who==="qingluo"){port.src=ASSETS.qingluo;port.alt="青萝";port.classList.remove("hidden");}
  else{port.removeAttribute("src");port.alt="";port.classList.add("hidden");}
 }
}
function finishStory(){
 var cb=storyPlay.onDone;
 storyPlay.lines=[];storyPlay.index=0;storyPlay.onDone=null;
 if(cb)cb();
}
function playStory(id,onDone){
 var lines=STORIES[id];
 if(!lines||!lines.length){if(onDone)onDone();return;}
 storyPlay.lines=lines;storyPlay.index=0;storyPlay.onDone=onDone||null;
 showScreen("story");
 renderStoryLine();
}
function advanceStory(){
 if(state.screen!=="story"||!storyPlay.lines.length)return;
 if(storyPlay.index>=storyPlay.lines.length-1){finishStory();return;}
 storyPlay.index+=1;
 renderStoryLine();
}
function skipStory(){if(state.screen!=="story")return;finishStory();}
function enterStage(index){
 var stage=STAGES[index];
 if(!stage)return;
 if(stage.story)playStory(stage.story,function(){startStage(index);});
 else startStage(index);
}
function resetPlayerStats(){state.player={dmg:8,dmgMul:1,fireInterval:0.28,burst:1,spread:1,pierce:0,explode:false,explodeR:36,slow:false};}
function openModal(n){n.classList.remove("hidden");}
function closeModal(n){n.classList.add("hidden");}
function digitSrc(ch,low){
 var name=ch==="/"?"slash":ch;
 return "assets/ui/arttext/digits/digit-"+name+(low?"-red":"")+".png";
}
function renderArtHp(cur,max,low){
 var box=el("gate-hp-num");if(!box)return;
 var text=String(cur)+"/"+String(max);
 box.setAttribute("aria-label",text);
 box.innerHTML="";
 for(var i=0;i<text.length;i++){
  var ch=text.charAt(i);
  if(ch>="0"&&ch<="9"||ch==="/"){
   var img=document.createElement("img");
   img.className="art-hp-digit"+(ch==="/"?" slash":"");
   img.src=digitSrc(ch,low);
   img.alt=ch;
   box.appendChild(img);
  }
 }
}
function updateGateHpUi(){
 var pct=Math.max(0,state.gateHp/state.gateMax)*100;
 var low=pct<=20;
 var bar=el("hud-gate-hp");
 if(bar)bar.classList.toggle("low",low);
 renderArtHp(Math.ceil(state.gateHp),state.gateMax,low);
}
function startStage(index){
 state.stageIndex=index;var stage=STAGES[index];resetPlayerStats();
 state.running=true;state.paused=false;state.waitingUpgrade=false;state.waveUpgradePending=false;state.gateMax=100;state.gateHp=100;state.xp=0;state.level=1;state.xpNeed=36;state.waveIndex=0;state.spawned=0;state.spawnTimer=0.4;state.enemies=[];state.bullets=[];state.particles=[];state.fireCd=0;state.companionFireCd=0;state.attackAnim=0;state.companionAttackAnim=0;state.skillCd=0;state.skillReady=true;state.shield=0;state.shieldT=0;state.skillFxT=0;state.rerolls=2;state.doubled=false;state.won=false;state.settleReward=null;state.lastTs=0;claimed=false;
 setStageHud();el("hud-coin").textContent=String(state.coin);updateGateHpUi();
 var skillBtn=el("btn-skill");if(stage.companion==="qingluo"){skillBtn.classList.remove("hidden");skillBtn.disabled=false;}else{skillBtn.classList.add("hidden");}
 showScreen("battle");closeModal(modalUpgrade);closeModal(modalPause);resizeCanvas();
}
function pickChoices(n){n=n||3;var pool=SKILLS.slice(),out=[];while(out.length<n&&pool.length){var i=Math.floor(Math.random()*pool.length);out.push(pool.splice(i,1)[0]);}return out;}
function renderChoices(){var box=el("upgrade-choices");box.innerHTML="";pickChoices(3).forEach(function(sk){var btn=document.createElement("button");btn.type="button";btn.className="choice";var iconMap={F1:0,F2:1,J1:2,J2:3,Z1:4,G1:5};var ii=iconMap[sk.id];var iconHtml=(imgs.skillSheet&&imgs.skillSheet.complete)?("<div class=\"choice-icon\" style=\"background-image:url("+ASSETS.skillSheet+");background-size:600% 100%;background-position:"+(-ii*100)+"% 0\"></div>"):"";var artMap={F1:"sk-F1",F2:"sk-F2",J1:"sk-J1",J2:"sk-J2",Z1:"sk-Z1",G1:"sk-G1"};var art=artMap[sk.id]?"<img class=\"art-skill-name\" src=\"assets/ui/arttext/"+artMap[sk.id]+".png\" alt=\""+sk.name+"\"/>":("<strong>"+sk.name+"</strong>");btn.innerHTML=iconHtml+"<div class=\"choice-text\">"+art+"<span>"+sk.desc+"</span></div>";btn.addEventListener("click",function(){sk.apply(state.player);state.waitingUpgrade=false;state.paused=false;closeModal(modalUpgrade);afterUpgradePicked();});box.appendChild(btn);});var rr=el("btn-reroll");if(rr){rr.disabled=state.rerolls<=0;}}
function offerUpgrade(){state.waitingUpgrade=true;state.paused=true;renderChoices();openModal(modalUpgrade);}
function offerUpgradeForWave(){state.level+=1;offerUpgrade();}
function afterUpgradePicked(){var stage=STAGES[state.stageIndex];state.waveUpgradePending=false;if(state.waveIndex<stage.waves.length-1){state.waveIndex+=1;state.spawned=0;state.spawnTimer=0.6;setStageHud();}}
function getCannonPos(){var dpr=window.devicePixelRatio||1,w=canvas.width/dpr,h=canvas.height/dpr;return{x:w*0.5,y:h-96,w:w,h:h};}function enemyInRange(e,ox,oy,range){if(!e)return false;var dx=e.x-ox,dy=e.y-oy;return dx*dx+dy*dy<=range*range;}function nearestEnemy(ox,oy,range){var best=null,bestScore=Infinity;var pos=getCannonPos();ox=ox==null?pos.x:ox;oy=oy==null?pos.y:oy;range=range==null?560:range;for(var i=0;i<state.enemies.length;i++){var e=state.enemies[i];if(e.y<-30)continue;if(!enemyInRange(e,ox,oy,range))continue;var dist=Math.hypot(e.x-ox,e.y-oy);var score=dist+(e.kind==="elite"?-8:0);if(score<bestScore){bestScore=score;best=e;}}return best;}
function spawnEnemy(wave){var w=canvas.clientWidth||390,margin=28;var kind=Math.random()<0.15?"elite":"trash";var art=(kind==="elite"||Math.random()<0.5)?"shanxiao":"zhibing";state.enemies.push({x:margin+Math.random()*(w-margin*2),y:-20-Math.random()*40,r:kind==="elite"?20:16,hp:wave.hp,maxHp:wave.hp,speed:wave.speed*(0.9+Math.random()*0.2),slowT:0,kind:kind,art:art});}
function firePlayer(){var p=state.player,pos=getCannonPos(),ox=pos.x,oy=pos.y,range=560,target=nearestEnemy(ox,oy,range);if(!target){state.attackAnim=0;return false;}var base=Math.atan2(target.y-oy,target.x-ox);var px=-Math.sin(base),py=Math.cos(base);var speed=420;for(var b=0;b<p.burst;b++){for(var s=0;s<p.spread;s++){var lat=(s-(p.spread-1)/2)*14;var sx=ox+Math.cos(base)*(8+b*6)+px*lat;var sy=oy+Math.sin(base)*(8+b*6)+py*lat;state.bullets.push({x:sx,y:sy,vx:Math.cos(base)*speed,vy:Math.sin(base)*speed,dmg:p.dmg*p.dmgMul,pierce:p.pierce,from:"player",life:1.6});}}state.attackAnim=0.12;return true;}
function fireCompanion(){var dpr=window.devicePixelRatio||1,w=canvas.width/dpr,h=canvas.height/dpr,ox=w*0.72,oy=h-108,range=520,target=nearestEnemy(ox,oy,range);if(!target){state.companionAttackAnim=0;return false;}var ang=Math.atan2(target.y-oy,target.x-ox);state.bullets.push({x:ox,y:oy,vx:Math.cos(ang)*340,vy:Math.sin(ang)*340,dmg:4,pierce:0,from:"qingluo",life:1.4});state.companionAttackAnim=0.14;return true;}
function explodeAt(x,y,r,dmg){for(var i=0;i<state.enemies.length;i++){var e=state.enemies[i],dx=e.x-x,dy=e.y-y;if(dx*dx+dy*dy<=r*r)e.hp-=dmg*0.65;}for(var j=0;j<8;j++){var a=Math.PI*2*j/8;state.particles.push({x:x,y:y,vx:Math.cos(a)*80,vy:Math.sin(a)*80,life:0.35,maxLife:0.35,color:"#e8b84a",size:3,kind:"spark"});}}
function killEnemy(e,idx){state.enemies.splice(idx,1);state.coin+=e.kind==="elite"?3:1;el("hud-coin").textContent=String(state.coin);state.particles.push({x:e.x,y:e.y,vx:0,vy:-30,life:0.4,maxLife:0.4,color:"#f4ebe0",size:3,kind:"spark"});}
function damageGate(amount){if(state.shield>0){var absorb=Math.min(state.shield,amount);state.shield-=absorb;amount-=absorb;}if(amount>0)state.gateHp-=amount;updateGateHpUi();if(state.gateHp<=0){state.gateHp=0;endBattle(false);}}
function pushFx(p){p.maxLife=p.maxLife||p.life;p.size=p.size||3;p.kind=p.kind||"spark";state.particles.push(p);}
function spawnQingmingBurst(w,h){
 var cx=w*0.5, cy=h*0.58;
 state.skillFxT=1.15;
 // radial jade burst
 for(var i=0;i<96;i++){
  var ang=Math.PI*2*(i/96)+Math.random()*0.08;
  var sp=120+Math.random()*260;
  pushFx({x:cx,y:cy,vx:Math.cos(ang)*sp,vy:Math.sin(ang)*sp*0.72,life:0.7+Math.random()*0.55,color:QING_COLORS[i%QING_COLORS.length],size:2+Math.random()*4,kind:"spark"});
 }
 // rising veil from gate
 for(var j=0;j<54;j++){
  pushFx({x:w*(0.12+Math.random()*0.76),y:h*0.78+Math.random()*40,vx:(Math.random()-0.5)*40,vy:-(60+Math.random()*140),life:1.1+Math.random()*0.8,color:QING_COLORS[(j+2)%QING_COLORS.length],size:2+Math.random()*3.5,kind:"ember"});
 }
 // soft orbs
 for(var k=0;k<18;k++){
  var a2=Math.PI*2*Math.random();
  pushFx({x:cx+Math.cos(a2)*30,y:cy+Math.sin(a2)*20,vx:Math.cos(a2)*(20+Math.random()*40),vy:Math.sin(a2)*(16+Math.random()*30)-20,life:0.9+Math.random()*0.6,color:QING_COLORS[k%QING_COLORS.length],size:8+Math.random()*10,kind:"glow"});
 }
 // expanding rings as particles markers
 for(var r=0;r<3;r++){
  pushFx({x:cx,y:cy,vx:0,vy:0,life:0.55+r*0.12,color:"#a8fff0",size:40+r*70,kind:"ring"});
 }
}
function spawnShieldAura(w,h,dt){
 if(Math.random()>Math.min(0.9,dt*48))return;
 var x=w*(0.18+Math.random()*0.64), y=h*(0.55+Math.random()*0.28);
 pushFx({x:x,y:y,vx:(Math.random()-0.5)*24,vy:-(20+Math.random()*50),life:0.7+Math.random()*0.5,color:QING_COLORS[(Math.random()*QING_COLORS.length)|0],size:2+Math.random()*3,kind:"ember"});
}
function useSkill(){
 var stage=STAGES[state.stageIndex];
 if(stage.companion!=="qingluo"||!state.skillReady||state.paused||state.waitingUpgrade)return;
 state.skillReady=false;state.skillCd=8;state.shield=35;state.shieldT=3.2;
 state.gateHp=Math.min(state.gateMax,state.gateHp+8);updateGateHpUi();
 el("btn-skill").disabled=true;
 var dpr=window.devicePixelRatio||1,w=canvas.width/dpr,h=canvas.height/dpr;
 spawnQingmingBurst(w,h);
}
function endBattle(won){
 state.running=false;state.won=won;
 var stage=STAGES[state.stageIndex];
 var coin=stage.reward.coin+Math.floor(state.coin*0.05);
 var scrap=stage.reward.scrap;
 state.settleReward={coin:coin,scrap:scrap};
 var sti=el("settle-title-img");
 if(sti){sti.src=won?"assets/ui/arttext/defend-ok.png":"assets/ui/arttext/gate-broke.png";sti.alt=won?"镇守成功":"山门告破";}
 el("settle-rewards").innerHTML="<li><span>灵石</span><strong>+"+coin+"</strong></li><li><span>零件</span><strong>+"+scrap+"</strong></li>";
 var dbl=el("btn-double");if(dbl)dbl.disabled=false;
 var nextImg=el("btn-next-img");
 if(nextImg){
  if(!won){nextImg.src="assets/ui/arttext/next-stage.png";nextImg.alt="重新挑战";}
  else if(state.stageIndex<STAGES.length-1){nextImg.src="assets/ui/arttext/next-stage.png";nextImg.alt="下一关";}
  else{nextImg.src="assets/ui/arttext/back-menu.png";nextImg.alt="回主菜单";}
 }
 showScreen("settle");
}
function doClaim(mult){if(claimed)return;claimed=true;var r=state.settleReward;if(!r)return;var addCoin=Math.floor(r.coin*mult),addScrap=Math.floor(r.scrap*mult);state.coin+=addCoin;state.scrap+=addScrap;el("hud-coin").textContent=String(state.coin);}
function update(dt){
 if(!state.running||state.paused||state.waitingUpgrade)return;
 var stage=STAGES[state.stageIndex],wave=stage.waves[state.waveIndex],dpr=window.devicePixelRatio||1,w=canvas.width/dpr,h=canvas.height/dpr;
 if(state.shieldT>0){state.shieldT-=dt;if(state.shieldT<=0){state.shield=0;updateGateHpUi();}}
 if(state.skillFxT>0)state.skillFxT-=dt;
 if(state.shield>0)spawnShieldAura(w,h,dt);
 if(!state.skillReady){state.skillCd-=dt;if(state.skillCd<=0){state.skillReady=true;el("btn-skill").disabled=false;}}
 if(wave&&state.spawned<wave.count){state.spawnTimer-=dt;if(state.spawnTimer<=0){spawnEnemy(wave);state.spawned+=1;state.spawnTimer=wave.interval;}}
 else if(wave&&state.enemies.length===0&&state.spawned>=wave.count){if(state.waitingUpgrade||state.waveUpgradePending)return;if(state.waveIndex>=stage.waves.length-1){endBattle(true);return;}state.waveUpgradePending=true;offerUpgradeForWave();}
 if(state.attackAnim>0)state.attackAnim-=dt;if(state.companionAttackAnim>0)state.companionAttackAnim-=dt;
 state.fireCd-=dt;if(state.fireCd<=0){if(firePlayer())state.fireCd=state.player.fireInterval;else state.fireCd=0.08;}
 if(stage.companion==="qingluo"){state.companionFireCd-=dt;if(state.companionFireCd<=0){if(fireCompanion())state.companionFireCd=0.45;else state.companionFireCd=0.1;}}
 for(var i=state.bullets.length-1;i>=0;i--){var b=state.bullets[i];b.x+=b.vx*dt;b.y+=b.vy*dt;b.life-=dt;if(b.life<=0||b.y<-40||b.x<-40||b.x>w+40){state.bullets.splice(i,1);continue;}for(var j=state.enemies.length-1;j>=0;j--){var e=state.enemies[j],dx=e.x-b.x,dy=e.y-b.y;if(dx*dx+dy*dy<=(e.r+4)*(e.r+4)){e.hp-=b.dmg;if(state.player.slow&&b.from==="player")e.slowT=1.2;if(state.player.explode&&b.from==="player")explodeAt(e.x,e.y,state.player.explodeR,b.dmg);if(b.pierce>0)b.pierce-=1;else state.bullets.splice(i,1);if(e.hp<=0)killEnemy(e,j);break;}}}
 var gateY=h-70;for(var k=state.enemies.length-1;k>=0;k--){var en=state.enemies[k],spd=en.speed;if(en.slowT>0){en.slowT-=dt;spd*=0.45;}en.y+=spd*dt;if(en.kind==="elite")en.x+=Math.sin(performance.now()/400+k)*12*dt;if(en.y+en.r>=gateY){damageGate(en.kind==="elite"?14:8);state.enemies.splice(k,1);}}
 for(var p=state.particles.length-1;p>=0;p--){
  var pt=state.particles[p];
  if(pt.kind==="ember"){pt.vy-=28*dt;pt.vx*=(1-0.6*dt);}
  else if(pt.kind==="glow"){pt.vx*=(1-0.8*dt);pt.vy*=(1-0.5*dt);}
  else if(pt.kind==="ring"){pt.size+=(pt.maxLife>0?(220/pt.maxLife)*dt:180*dt);}
  else{pt.vy+=12*dt;}
  pt.x+=pt.vx*dt;pt.y+=pt.vy*dt;pt.life-=dt;
  if(pt.life<=0)state.particles.splice(p,1);
 }
}
function drawQ(x,y,palette){ctx.fillStyle=palette.body;ctx.beginPath();ctx.ellipse(x,y+10,16,14,0,0,Math.PI*2);ctx.fill();ctx.fillStyle=palette.skin;ctx.beginPath();ctx.arc(x,y-10,14,0,Math.PI*2);ctx.fill();ctx.fillStyle=palette.hair;ctx.beginPath();ctx.arc(x,y-16,13,Math.PI,Math.PI*2);ctx.fill();ctx.fillStyle="#1a120c";ctx.beginPath();ctx.arc(x-5,y-10,1.6,0,Math.PI*2);ctx.arc(x+5,y-10,1.6,0,Math.PI*2);ctx.fill();}
function render(){
 var dpr=window.devicePixelRatio||1,w=canvas.width/dpr,h=canvas.height/dpr;
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 if(!drawImgCover(imgs.bg,0,0,w,h)){
  var grad=ctx.createLinearGradient(0,0,0,h);grad.addColorStop(0,"#2a3b34");grad.addColorStop(0.55,"#1c2822");grad.addColorStop(1,"#14110e");ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
 }
 // soft vignette for readability
 ctx.fillStyle="rgba(10,8,6,0.18)";ctx.fillRect(0,0,w,h*0.12);ctx.fillStyle="rgba(10,8,6,0.22)";ctx.fillRect(0,h*0.72,w,h*0.28);

 for(var ei=0;ei<state.enemies.length;ei++){
  var e=state.enemies[ei];
  var ew=e.kind==="elite"?56:44,eh=e.kind==="elite"?56:44;
  var ok=drawImgContain(imgs[e.art]||imgs.shanxiao,e.x-ew/2,e.y-eh/2,ew,eh);
  if(!ok){ctx.fillStyle=e.kind==="elite"?"#8b3a2f":"#5a4a3a";ctx.beginPath();ctx.arc(e.x,e.y,e.r,0,Math.PI*2);ctx.fill();}
  ctx.fillStyle="#c23b2a";ctx.fillRect(e.x-e.r,e.y-eh/2-8,e.r*2*(e.hp/e.maxHp),3);
 }

 for(var bi=0;bi<state.bullets.length;bi++){
  var b=state.bullets[bi];
  var bw=b.from==="qingluo"?18:26,bh=b.from==="qingluo"?18:26;
  if(!drawImgContain(imgs.bullet,b.x-bw/2,b.y-bh/2,bw,bh)){
   ctx.fillStyle=b.from==="qingluo"?"#5ec4a4":"#e8b84a";ctx.beginPath();ctx.arc(b.x,b.y,b.from==="qingluo"?3.5:4.5,0,Math.PI*2);ctx.fill();
  }
 }

 var gateY=h-52;
 var gateH=Math.min(150,h*0.22),gateW=w*0.92,gateX=(w-gateW)/2,gateTop=h-gateH+8;
 if(!drawImgContain(imgs.gate,gateX,gateTop,gateW,gateH)){
  ctx.fillStyle="#3d2a1c";ctx.fillRect(w*0.12,gateY,w*0.76,52);ctx.fillStyle="#6b4a2e";ctx.fillRect(w*0.18,gateY+8,w*0.64,36);
 }
 var recoil=(state.attackAnim>0)?(state.attackAnim/0.12)*10:0;
 var cw=78,ch=78,cx=w*0.5-cw/2,cy=gateTop+gateH*0.18+recoil;
 if(!drawImgContain(imgs.cannon,cx,cy,cw,ch)){
  ctx.fillStyle="#c9a227";ctx.beginPath();ctx.arc(w*0.5,gateY+4+recoil*0.3,16,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#8a7018";ctx.fillRect(w*0.5-5,gateY-28+recoil,10,30);
 }
 if(state.attackAnim>0){ctx.fillStyle="rgba(232,184,74,0.45)";ctx.beginPath();ctx.arc(w*0.5,cy-4,8+recoil*0.3,0,Math.PI*2);ctx.fill();}

 if(state.skillFxT>0){
  var flash=Math.min(1,state.skillFxT/1.15);
  var wash=ctx.createRadialGradient(w*0.5,h*0.55,20,w*0.5,h*0.55,w*0.75);
  wash.addColorStop(0,"rgba(168,255,240,"+(0.28*flash)+")");
  wash.addColorStop(0.45,"rgba(94,196,164,"+(0.16*flash)+")");
  wash.addColorStop(1,"rgba(47,107,90,0)");
  ctx.fillStyle=wash;ctx.fillRect(0,0,w,h);
 }
 if(state.shield>0){
  var pulse=0.55+0.45*Math.sin(performance.now()/180);
  var dome=ctx.createRadialGradient(w*0.5,gateY+10,10,w*0.5,gateY+10,w*0.48);
  dome.addColorStop(0,"rgba(168,255,240,"+(0.18*pulse)+")");
  dome.addColorStop(0.55,"rgba(94,196,164,"+(0.14*pulse)+")");
  dome.addColorStop(1,"rgba(47,107,90,0)");
  ctx.fillStyle=dome;ctx.beginPath();ctx.ellipse(w*0.5,gateY+8,w*0.46,78,0,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle="rgba(168,255,240,"+(0.35+0.25*pulse)+")";
  ctx.lineWidth=2.5;ctx.beginPath();ctx.ellipse(w*0.5,gateY+12,w*0.4,52,0,0,Math.PI*2);ctx.stroke();
  ctx.strokeStyle="rgba(127,224,200,"+(0.2+0.2*pulse)+")";
  ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(w*0.5,gateY+12,w*0.32,38,0,0,Math.PI*2);ctx.stroke();
 }

 if(STAGES[state.stageIndex].companion==="qingluo"){
  var bob=(state.companionAttackAnim>0)?-6:0;
  var qw=70,qh=70,qx=w*0.72-qw/2,qy=gateTop+10+bob;
  if(!drawImgContain(imgs.qingluo,qx,qy,qw,qh))drawQ(w*0.72,gateY-8+bob,{body:"#2f6b5a",skin:"#f0d2b6",hair:"#1f2e28"});
 }

 for(var pi=0;pi<state.particles.length;pi++){
  var p=state.particles[pi];
  var lifeR=p.maxLife?Math.max(0,p.life/p.maxLife):Math.max(0,p.life);
  ctx.globalAlpha=Math.min(1,lifeR*1.35);
  if(p.kind==="ring"){
   ctx.strokeStyle=p.color;ctx.lineWidth=2.5*(0.35+lifeR);
   ctx.beginPath();ctx.ellipse(p.x,p.y,p.size,p.size*0.42,0,0,Math.PI*2);ctx.stroke();
  }else if(p.kind==="glow"){
   var grd=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,p.size);
   grd.addColorStop(0,p.color);grd.addColorStop(1,"rgba(94,196,164,0)");
   ctx.fillStyle=grd;ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,Math.PI*2);ctx.fill();
  }else{
   ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x,p.y,p.size||2.5,0,Math.PI*2);ctx.fill();
  }
  ctx.globalAlpha=1;
 }

 var stage=STAGES[state.stageIndex];
 ctx.fillStyle="rgba(0,0,0,0.35)";ctx.fillRect(12,54,w-24,6);ctx.fillStyle="#c9a227";ctx.fillRect(12,54,(w-24)*Math.min(1,(state.waveIndex)/Math.max(1,stage.waves.length)+0.001),6);
}
function loop(ts){if(!state.lastTs)state.lastTs=ts;var dt=(ts-state.lastTs)/1000;state.lastTs=ts;if(dt>0.05)dt=0.05;if(state.screen==="battle"){update(dt);render();}requestAnimationFrame(loop);}
function resizeCanvas(){var rect=screens.battle.getBoundingClientRect();var dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.floor(rect.width*dpr);canvas.height=Math.floor(rect.height*dpr);canvas.style.width=rect.width+"px";canvas.style.height=rect.height+"px";}
Array.prototype.forEach.call(document.querySelectorAll(".menu-stage-btn"),function(btn){
 btn.addEventListener("click",function(){
  var idx=parseInt(btn.getAttribute("data-stage"),10);
  if(isNaN(idx)||!STAGES[idx])return;
  claimed=false;state.coin=0;state.scrap=0;
  startStage(idx);
 });
});
el("btn-pause").addEventListener("click",function(){if(!state.running)return;state.paused=true;openModal(modalPause);});
el("btn-resume").addEventListener("click",function(){state.paused=false;closeModal(modalPause);state.lastTs=0;});
el("btn-quit").addEventListener("click",function(){state.running=false;closeModal(modalPause);showScreen("menu");});
el("btn-skill").addEventListener("click",useSkill);
el("btn-reroll").addEventListener("click",function(){if(state.rerolls<=0)return;state.rerolls-=1;renderChoices();});
el("btn-claim").addEventListener("click",function(){if(!claimed)doClaim(state.doubled?2:1);});
el("btn-double").addEventListener("click",function(){if(state.doubled)return;state.doubled=true;el("btn-double").disabled=true;if(claimed&&state.settleReward){state.coin+=state.settleReward.coin;state.scrap+=state.settleReward.scrap;el("hud-coin").textContent=String(state.coin);}});
el("btn-next").addEventListener("click",function(){if(!claimed)doClaim(state.doubled?2:1);claimed=false;if(!state.won){startStage(state.stageIndex);return;}if(state.stageIndex<STAGES.length-1){enterStage(state.stageIndex+1);return;}playStory("ending",function(){showScreen("menu");});});
el("story-panel").addEventListener("click",advanceStory);
el("btn-story-skip").addEventListener("click",function(ev){ev.stopPropagation();skipStory();});
window.addEventListener("resize",function(){if(state.screen==="battle")resizeCanvas();});
showScreen("menu");
Array.prototype.forEach.call(document.querySelectorAll(".menu-stage-btn"),function(btn){btn.disabled=true;});
loadAssets(function(){
 Array.prototype.forEach.call(document.querySelectorAll(".menu-stage-btn"),function(btn){btn.disabled=false;});
 var menu=el("screen-menu");
 if(menu){menu.style.backgroundImage="linear-gradient(180deg,rgba(12,10,8,.55),rgba(12,10,8,.72)),url("+ASSETS.bg+")";menu.style.backgroundSize="cover";menu.style.backgroundPosition="center";}
 var ban=el("settle-banner-img");if(ban)ban.src=ASSETS.settleBanner;
 var sbg=el("story-bg");if(sbg){sbg.style.backgroundImage="linear-gradient(180deg,rgba(8,6,4,.35) 0%,rgba(8,6,4,.55) 45%,rgba(8,6,4,.82) 100%),url(assets/bg/bg-qingming-night.jpg)";sbg.style.backgroundSize="cover";sbg.style.backgroundPosition="center";}
});
requestAnimationFrame(loop);
})();