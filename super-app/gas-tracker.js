/* Device-local gas state. No background location or closed-app notifications. */
(()=>{
 'use strict';
 const KEY='traversee-gas-state-v1',DAY=86400000,RATE=11,MARGIN=2,PACE=20,ALERT_LEAD_DAYS=2;
 const q=id=>document.getElementById(id),esc=v=>escapeHtml(String(v??''));
 const dateText=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
 const startTime=s=>new Date(s+'T00:00:00').getTime();
 const pointLabel=(point,km)=>window.gasPointLabel?window.gasPointLabel(point,km):('Point de ravitaillement · km '+(Number(km)||0).toFixed(1).replace('.',','));
 function remaining(cart,now=Date.now()){
  return cart?Math.max(0,cart.grams/RATE-Math.max(0,(now-startTime(cart.started))/DAY)):null;
 }
 const FORMATS=[100,110,230,450];
 const record=p=>state.checks?.[p.id];
 function level(p){
  const check=record(p);
  if(check)return check.no?'no':'yes';
  return ['Catalogue','Gaz sur place'].includes(p.rank)?'doc':'call';
 }
 function label(p){
  const check=record(p);
  if(check)return (check.no?'Indisponible':'Confirmé · '+check.sizes.join(' / ')+' g')+' · '+check.date;
  return p.rank==='Catalogue'?'Catalogue · stock à vérifier':p.rank==='Gaz sur place'?'Gaz vendu · raccord à vérifier':'À appeler';
 }
 function card(p){
  const checked=record(p);
  return '<div class="gasProof '+level(p)+'">'+esc(label(p))+'</div><div class="waterDesc">'+esc(p.reason||'')+'</div>'+
   '<details class="gasCheck"><summary>Résultat de mon appel</summary><form data-check="'+esc(p.id)+'"><p>Formats à vis confirmés pour mon passage</p><div>'+
   FORMATS.map(g=>'<label><input type="checkbox" value="'+g+'" '+(checked?.sizes?.includes(g)?'checked':'')+'> '+g+' g</label>').join('')+
   '</div><button>Confirmer</button><button name="no" formnovalidate>Indisponible</button>'+(checked?'<button name="reset" formnovalidate>Effacer</button>':'')+'<p role="status"></p></form></details>';
 }
 // Group nearby outlets so two shops in the same town do not count as a fallback.
 function stops(points){
  const groups=[];
  for(const p of points){
   const last=groups.at(-1);
   if(last&&p.km-last.start<5)last.items.push(p);
   else groups.push({start:p.km,items:[p]});
  }
  return groups.map(g=>g.items.find(p=>level(p)==='yes')||g.items[0]);
 }
 function assess({km,length,points,days,margin=MARGIN,pace=PACE,rest=0,travelDays=null}){
  const usable=Math.max(0,days-margin);
  const trip=(from,to,extra=0)=>travelDays?travelDays(from,to,extra):(Math.max(0,to-from)+extra)/pace;
  const to=p=>trip(km,Math.max(km,p.km),2*(p.offRouteMeters||0)/1000)+rest;
  const known=points.filter(p=>p.offRouteMeters<=5000&&p.km>=km-.05&&level(p)!=='no').sort((a,b)=>a.km-b.km);
  const finish=trip(km,length)+rest;
  if(finish<=usable)return {kind:'finish',finish};
  const reliable=known.filter(p=>['yes','doc'].includes(level(p)));
  const reachable=stops(reliable.filter(p=>to(p)<=usable));
  // Leave one independent option before the reserve, unless a shop was confirmed.
  const confirmed=reachable.filter(p=>level(p)==='yes').at(-1);
  const target=confirmed||reachable.at(-2)||reachable[0];
  if(!target){
   const lead=known.find(p=>to(p)<=days&&p.phone)||known[0]||null;
   return {kind:'urgent',target:lead,travel:lead?to(lead):null};
  }
  const next=reachable.find(p=>p.km>=target.km+5);
  return {kind:'buy',target,next,travel:to(target),after:days-to(target)};
 }
 function supply(target,points,length,trip){
  const future=stops(points.filter(p=>p.km>=target.km+5&&p.offRouteMeters<=5000&&['doc','yes'].includes(level(p))).sort((a,b)=>a.km-b.km));
  const first=future[0],backup=future[1];
  const leg=p=>trip(target.km,p?.km??length,2*(p?.offRouteMeters||0)/1000);
  // The first detour may already be spent when the shop turns out to be closed.
  const firstDetour=first?leg(first)-trip(target.km,first.km):0;
  const need=Math.ceil((leg(backup)+firstDetour+MARGIN)*RATE);
  const choices=record(target)?.sizes||FORMATS;
  return {first,backup,need,format:choices.find(g=>g>=need)};
 }
 function durationText(days){
  const value=Math.max(0,Number(days)||0);
  if(value===0)return '0 jour';
  if(value<1)return 'moins d’un jour';
  const rounded=Math.round(value);
  return 'environ '+rounded+' jour'+(rounded>1?'s':'');
 }
 const engine={remaining,assess,durationText,supply,card,label,level};window.TraverseeGasTracker=engine;
 let state=parseJSON(safeStorageGet(KEY))||{},position=null,points=null;
 /* Discard the former "cartouche en attente" workflow. Only the cartridge being used matters. */
 let migrating=state.schema!==3;
 if(migrating){delete state.pending;delete state.alert;delete state.plan;delete state.edit;state.schema=3;}
 if('rest' in state){delete state.rest;migrating=true;}
 /* The removed "Pas de gaz ici" button used to persist exclusions indefinitely. */
 if('unavailable' in state){
  if(Array.isArray(state.unavailable)&&state.unavailable.length){delete state.alert;delete state.plan;}
  delete state.unavailable;migrating=true;
 }
 if(state.cart&&(!Number.isFinite(state.cart.grams)||state.cart.grams<=0||!Number.isFinite(startTime(state.cart.started))))state={};
 function save(){
  const {edit,correcting,...persisted}=state;
  if(!safeStorageSet(KEY,JSON.stringify(persisted))){q('gasTrackerMessage').textContent='Impossible de mémoriser la cartouche sur cet appareil.';return false}
  migrating=false;
  return true;
 }
 function getPoints(){
  if(!points)points=(DATA.routeId==='alpes-mancelles'?[]:window.TRAVERSEE_GAS_POINTS).map(p=>{const r=projectGps(p.lat,p.lon);return {...p,...r,offRouteMeters:r.distanceMeters}});
  return points;
 }
 const fmt=n=>Math.max(0,Number(n)||0).toFixed(1).replace('.',',');
 q('gasList').addEventListener('submit',e=>{
  const form=e.target,id=form.dataset.check;
  if(!id)return;
  e.preventDefault();
  const action=e.submitter?.name,sizes=Array.from(form.querySelectorAll('input:checked'),el=>+el.value);
  if(!action&&!sizes.length){form.querySelector('[role=status]').textContent='Choisis au moins un format.';return}
  state.checks??={};
  if(action==='reset')delete state.checks[id];
  else state.checks[id]={no:action==='no',sizes:action==='no'?[]:sizes,date:new Date().toLocaleDateString('fr-FR')};
  delete state.alert;delete state.plan;
  if(save()){update();window.TraverseeGas.refresh()}
 });
 function decision(){
  if(!state.cart||!position)return null;
  return assess({
   km:position.km,
   length:DATA.routeLengthKm,
   points:getPoints(),
   days:remaining(state.cart),travelDays:window.TraverseeRoutes?.pace.journeyDays
  });
 }
 function currentTarget(){
  if(!state.alert||state.alert.routeId!==DATA.routeId)return null;
  return getPoints().find(p=>p.id===state.alert.id)||null;
 }
 function update(){
  position=window.TraverseeHome?.getPosition()||position;
  const before=JSON.stringify(state);
  if(state.alert&&state.alert.routeId!==DATA.routeId)delete state.alert;
  if(state.plan&&state.plan.routeId!==DATA.routeId)delete state.plan;
  const days=remaining(state.cart),d=decision();
  let target=currentTarget();
  if(state.alert&&!target)delete state.alert;
  const missed=!!(target&&position&&position.km>target.km+.1&&d?.kind==='urgent');
  if(!missed){
   target=d?.target||null;
   if(target)state.plan={id:target.id,routeId:DATA.routeId};else delete state.plan;
   if(target&&(d.kind==='urgent'||d.travel<=ALERT_LEAD_DAYS||(!d.next&&level(target)!=='yes')))state.alert=state.plan;
   else delete state.alert;
  }
  if(before!==JSON.stringify(state)||migrating)save();
  const activeAlert=!!state.alert;
  const label=target?pointLabel(target,target.km):'';
  const distance=target&&position?fmt(Math.max(0,target.km-position.km)):'';
  const place=label;
  const plan=d?.kind==='buy'?supply(target,getPoints(),DATA.routeLengthKm,window.TraverseeRoutes?.pace.journeyDays||((a,b,x=0)=>(b-a+x)/PACE)):null;
  const purchase=plan?.format?'Prévoir '+plan.format+' g':'Confirme un autre arrêt';
  const title=d?.kind==='urgent'?'Gaz · vérifie tes options maintenant':plan?.format?purchase+' dans '+distance+' km':purchase;
  const detail=d?.kind==='urgent'?'Aucun point fiable avant la réserve.':place;
  const banner=q('homeGasAlert');
  banner.classList.toggle('gasWarning',!!activeAlert||!!(d?.kind==='urgent'));
  banner.hidden=!state.cart||!(activeAlert||d?.kind==='urgent');
  const gasButton=q('openGasBtn');
  gasButton.classList.toggle('needs-cart',!state.cart);
  gasButton.title=state.cart?'Gaz':'Gaz · cartouche à renseigner';

  banner.innerHTML='<strong><img class="gasIcon" src="./icons/gas-canister.svg" alt="" aria-hidden="true"> '+esc(title)+'</strong>'+(detail?'<span>'+esc(detail)+'</span>':'');

  q('gasTracker').classList.toggle('gasNeedsCart',!state.cart);
  q('gasTrackerHead').hidden=!state.cart;
  q('gasDecision').hidden=!state.cart;
  const status=q('gasCartStatus');
  status.textContent=state.cart?state.cart.grams+' g · commencée le '+state.cart.started.split('-').reverse().join('/')+' · autonomie estimée : '+durationText(days):'Aucune cartouche déclarée';
  const result=q('gasDecision');result.innerHTML='';
  if(!state.cart){
   result.innerHTML='<strong>Quelle cartouche utilises-tu ?</strong>';
  }else if(!position){
   result.innerHTML='<strong>Cartouche enregistrée</strong><p>Indique ton kilomètre pour que l’app calcule quand acheter.</p>';
  }else if(d?.kind==='finish'){
   result.innerHTML='<strong>Pas d’achat prévu</strong><p>Tu peux rejoindre l’arrivée avec deux jours de réserve.</p>';
  }else{
   const urgent=d?.kind==='urgent';
   const lead=urgent?d.target:target;
   const name=p=>esc(pointLabel(p,p.km));
   let html='<strong>'+esc(title)+'</strong>';
   if(missed)html+='<p>Tu as dépassé le magasin repéré.</p>';
   if(urgent)html+='<p>Aucun point documenté à portée avec la réserve. Appelle avant de continuer.</p>';
   if(lead){
    if(urgent&&d.travel>days)html+='<p>Ce point dépasse ton autonomie estimée.</p>';
    html+='<p>'+name(lead)+' · km '+fmt(lead.km)+(urgent?' · dans '+fmt(Math.max(0,lead.km-position.km))+' km':'')+'</p><p class="gasReliability">'+esc(engine.label(lead))+'</p>';
    html+='<button type="button" class="gasDirections" data-gas-map="'+esc(lead.id)+'">Voir la carte</button>';
    if(lead.phone)html+=' <a class="gasDial" href="tel:'+esc(lead.phone.replace(/[^+0-9]/g,''))+'">Appeler</a>';
   }
   if(plan){
    if(!d.next&&level(target)!=='yes')html+='<p class="gasReliability">Aucun autre arrêt documenté à portée. Confirme ce point dès maintenant.</p>';
    if(d.next)html+='<p>Si ce magasin est fermé, essaie '+name(d.next)+'.</p>';
    html+='<p class="gasFollow">Après achat · '+plan.need+' g minimum, réserve comprise. '+(plan.first?'Prochain arrêt : '+name(plan.first)+'. Repli : '+(plan.backup?name(plan.backup):'arrivée')+'.':'Jusqu’à l’arrivée.')+'</p>';
    if(!plan.format || plan.format>110){
     if(!plan.format)html+='<p>Aucun format prévu ne suffit seul.</p>';
     const intermediate=getPoints().filter(p=>p.km>target.km+5&&p.km<(plan.backup?.km??DATA.routeLengthKm)-5&&level(p)==='call'&&p.phone&&p.offRouteMeters<=2000).sort((a,b)=>a.km-b.km)[0];
     if(intermediate)html+='<p>À vérifier pour raccourcir ce trajet · <a href="tel:'+esc(intermediate.phone.replace(/[^+0-9]/g,''))+'">'+name(intermediate)+'</a></p>';
    }
   }
   result.innerHTML=html+'<p class="gasEstimate">11 g/j · 2 jours de réserve · départ avec une cartouche neuve. Confirme le raccord, le stock et les horaires. Les simples pistes sont exclues du calcul.</p>';
  }

  q('gasNewCart').hidden=!state.cart;
  q('gasNewCart').textContent='Je change de cartouche';
  q('gasCartForm').hidden=!!state.cart&&!state.edit;
  q('gasCancel').hidden=!state.cart;
  q('gasCorrect').hidden=!state.cart||!!state.edit;
  q('gasNewCart').hidden=!state.cart||!!state.edit;
  q('gasFormTitle').textContent=state.correcting?'Corriger la cartouche en cours':state.cart?'Nouvelle cartouche commencée':'Quelle cartouche utilises-tu ?';
  if(state.cart&&!state.edit){q('gasFormat').value=FORMATS.includes(state.cart.grams)?String(state.cart.grams):'other';q('gasCustom').value=state.cart.grams;q('gasFormat').onchange();q('gasStarted').value=dateText();}
 }
 q('gasTracker').innerHTML='<div id="gasTrackerHead" class="gasTrackerHead"><div class="gasEyebrow">CARTOUCHE EN COURS</div><div id="gasCartStatus" class="gasCartStatus"></div></div><div id="gasDecision" role="status" aria-live="polite"></div><div class="gasTrackerActions gasMainActions"><button type="button" id="gasNewCart">Je change de cartouche</button></div><form id="gasCartForm"><p id="gasFormTitle" class="gasFormIntro">'+(state.cart?'Nouvelle cartouche commencée':'Quelle cartouche utilises-tu ?')+'</p><label for="gasFormat">Contenance</label><select id="gasFormat" required><option value="" disabled selected>Choisis ta cartouche</option><option value="100">100 g</option><option value="110">110 g</option><option value="230">230 g</option><option value="450">450 g</option><option value="other">Autre format</option></select><input id="gasCustom" type="number" min="1" max="1000" placeholder="Poids en grammes" aria-label="Poids de gaz en grammes" hidden><label for="gasStarted">Date de début</label><input id="gasStarted" type="date" required><div class="gasTrackerActions"><button type="submit">Enregistrer</button><button type="button" id="gasCancel">Annuler</button></div></form><button type="button" id="gasCorrect" class="gasEditCart">Modifier ma cartouche</button><p id="gasTrackerMessage" role="status"></p>';
 q('gasStarted').value=dateText();q('gasStarted').max=dateText();
 q('gasFormat').onchange=()=>{q('gasCustom').hidden=q('gasFormat').value!=='other';q('gasCustom').required=q('gasFormat').value==='other'};
 function grams(){const n=Number(q('gasFormat').value==='other'?q('gasCustom').value:q('gasFormat').value);return n>0&&n<=1000?n:null;}
 q('gasNewCart').onclick=()=>{state.edit=true;delete state.correcting;q('gasFormat').value='';q('gasCustom').value='';q('gasFormat').onchange();q('gasStarted').value=dateText();update()};
 q('gasCancel').onclick=()=>{delete state.edit;delete state.correcting;update()};
 q('gasCorrect').onclick=()=>{state.edit=true;state.correcting=true;if(state.cart){q('gasFormat').value=FORMATS.includes(state.cart.grams)?String(state.cart.grams):'other';q('gasCustom').value=state.cart.grams;q('gasFormat').onchange();q('gasStarted').value=state.cart.started}update()};
 q('gasCartForm').onsubmit=e=>{e.preventDefault();const n=grams(),started=q('gasStarted').value;if(!n||!started||startTime(started)>Date.now())return;state.cart={grams:n,started};delete state.alert;delete state.plan;delete state.edit;delete state.correcting;if(save())update()};
 q('homeGasAlert').onclick=()=>{q('openGasBtn').click();update()};
 window.addEventListener('traversee-home-position',e=>{
  position=e.detail;
  if(e.detail?.manualEntry){
   // A position correction changes the purchase plan, never the active cartridge.
   delete state.alert;delete state.plan;
   save();
  }
  update();
 });
 q('gasDecision').addEventListener('click',e=>{const id=e.target.closest('[data-gas-map]')?.dataset.gasMap;const p=getPoints().find(p=>p.id===id);if(p)window.TraverseeHome.showPoint(p,'gas')});
 window.addEventListener('traversee-view',update);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')update()});
 setInterval(()=>{if(document.visibilityState==='visible')update()},60000);update();
})();
