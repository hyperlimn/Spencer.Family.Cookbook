const ui={
  search:document.querySelector("#search-input"),clearSearch:document.querySelector("#clear-search"),
  categories:document.querySelector("#categories"),contributors:document.querySelector("#contributors"),
  grid:document.querySelector("#recipe-grid"),
  empty:document.querySelector("#empty"),count:document.querySelector("#count"),mobileClearFilters:document.querySelector("#mobile-clear-filters"),
  title:document.querySelector("#result-title"),context:document.querySelector("#result-context"),
  dialog:document.querySelector("#recipe-dialog"),detail:document.querySelector("#recipe-detail"),
  face:document.querySelector("#face-select"),dark:document.querySelector("#dark-mode"),
  addDialog:document.querySelector("#add-dialog"),recent:document.querySelector("#recent-additions"),recentList:document.querySelector("#recent-list"),
  devDialog:document.querySelector("#dev-dialog"),devList:document.querySelector("#dev-list"),
  submissionToast:document.querySelector("#submission-toast")
};
// Keep the page fixed while a modal is open, including on iOS Safari.
let modalPagePosition=null;
function syncModalScrollLock(){
  const open=!!document.querySelector('dialog[open]');
  if(open&&modalPagePosition===null){
    modalPagePosition={x:window.scrollX,y:window.scrollY};
    document.body.style.setProperty('--modal-page-top',-modalPagePosition.y+'px');
    document.documentElement.classList.add('modal-scroll-lock');
  }else if(!open&&modalPagePosition!==null){
    const {x,y}=modalPagePosition;modalPagePosition=null;
    document.documentElement.classList.remove('modal-scroll-lock');
    document.body.style.removeProperty('--modal-page-top');
    window.scrollTo({left:x,top:y,behavior:'instant'});
  }
}
function installModalScrollLock(){
  const observer=new MutationObserver(syncModalScrollLock);
  for(const d of document.querySelectorAll('dialog'))observer.observe(d,{attributes:true,attributeFilter:['open']});
  syncModalScrollLock();
}
installModalScrollLock();
function openScrollableRecipePanel(dialog){
  dialog.showModal();syncModalScrollLock();dialog.scrollTop=0;
}

// A one-time, native-scroll preview of overflowing panels.
const panelScrollHints=new WeakMap();
function showPanelScrollHint(dialog){
  if(!dialog.open||panelScrollHints.has(dialog)||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const state={cancelled:false,frame:0,restore:()=>{}};
  panelScrollHints.set(dialog,state);
  const events=['pointerdown','touchstart','wheel','keydown'];
  const cancel=()=>{state.cancelled=true;cancelAnimationFrame(state.frame);state.restore();for(const event of events)dialog.removeEventListener(event,cancel);};
  for(const event of events)dialog.addEventListener(event,cancel,{passive:true,once:true});
  dialog.addEventListener('close',()=>{cancel();if(panelScrollHints.get(dialog)===state)panelScrollHints.delete(dialog);},{once:true});
  state.frame=requestAnimationFrame(()=>{state.frame=requestAnimationFrame(()=>{
    if(state.cancelled||!dialog.open)return;
    const candidates=[...dialog.querySelectorAll('.dev-list,.mobile-panel,.contributor-list,#pending-list'),dialog];
    const scrollers=candidates.filter(el=>el.clientHeight>0&&el.scrollHeight-el.clientHeight>4&&/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY));
    if(!scrollers.length){cancel();if(panelScrollHints.get(dialog)===state)panelScrollHints.delete(dialog);return;}
    const el=scrollers[0],bottom=Math.min(el.scrollHeight-el.clientHeight,72);
    const previous=el.style.scrollBehavior;el.style.scrollBehavior='auto';
    state.restore=()=>{el.style.scrollBehavior=previous;};
    el.scrollTop=bottom;
    let start;
    const step=now=>{
      if(state.cancelled||!dialog.open){cancel();return;}
      if(start===undefined)start=now;
      const t=Math.min(1,(now-start)/1000);
      el.scrollTop=Math.round(bottom*(1-t));
      if(t<1)state.frame=requestAnimationFrame(step);
      else{el.scrollTop=0;cancel();}
    };
    state.frame=requestAnimationFrame(step);
  });});
}

const state={recipes:[],query:"",category:"",contributor:""};
let currentUser=null, editing=null, reviewing=null;
const recipeSubmissionEndpoint="/api/submit";
const escapeHtml=value=>String(value??"").replace(/[&<>'"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[char]));
const normalize=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const countBy=key=>state.recipes.reduce((result,recipe)=>{const value=recipe[key];if(value)result[value]=(result[value]||0)+1;return result},Object.create(null));

function syncThemeColor(){
  const root=document.documentElement;
  const header=document.querySelector('.site-header');
  const color=header?getComputedStyle(header).backgroundColor:getComputedStyle(root).getPropertyValue('--bg').trim();
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta&&color)meta.setAttribute('content',color);
  root.style.colorScheme=root.dataset.theme==='dark'?'dark':'light';
}
function setAppearance(){
  const savedFace=localStorage.getItem("cookbook-face")||"minimal";
  const savedTheme=localStorage.getItem("cookbook-theme")||"light";
  document.documentElement.dataset.face=savedFace;document.documentElement.dataset.theme=savedTheme;
  ui.face.value=savedFace;ui.dark.checked=savedTheme==="dark";syncThemeColor();
}
function renderFilters(){
  ui.categories.innerHTML=Object.entries(countBy("category")).map(([name,count])=>`<button type="button" data-category="${escapeHtml(name)}"><span>${escapeHtml(name)}</span><small>${count}</small></button>`).join("");
  ui.contributors.innerHTML=Object.entries(countBy("contributor")).sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=>`<button type="button" data-contributor="${escapeHtml(name)}"><span>${escapeHtml(name)}</span><small>${count}</small></button>`).join("");
  const recent=state.recipes.filter(recipe=>recipe.date_added).sort((a,b)=>String(b.date_added).localeCompare(String(a.date_added))).slice(0,5);
  ui.recent.hidden=recent.length===0;ui.recentList.innerHTML=recent.map(recipe=>`<button type="button" data-recipe="${recipe.slug}"><strong>${escapeHtml(recipe.title)}</strong><small>${escapeHtml(recipe.contributor||"Family collection")} · ${escapeHtml(recipe.date_added)}</small></button>`).join("");
}
function matchingRecipes(){
  const query=normalize(state.query).trim();
  return state.recipes.filter(recipe=>(!state.category||recipe.category===state.category)&&(!state.contributor||recipe.contributor===state.contributor)&&(!query||recipe.searchText.includes(query)));
}
function render(){
  const recipes=matchingRecipes();
  ui.title.textContent=state.query?`Results for “${state.query.trim()}”`:state.category||state.contributor||"All recipes";
  ui.context.textContent=state.query?"Titles, ingredients, directions, and contributors":state.category||state.contributor?"Filtered collection":"The complete family collection";
  ui.count.textContent=`${recipes.length} ${recipes.length===1?"recipe":"recipes"}`;ui.clearSearch.hidden=!state.query;ui.mobileClearFilters.hidden=!(state.category||state.contributor);
  ui.grid.innerHTML=recipes.map(recipe=>`<button type="button" class="recipe-card" data-recipe="${recipe.slug}"><span class="category">${escapeHtml(recipe.category)}</span><h2>${escapeHtml(recipe.title)}</h2><span class="by">${recipe.contributor?`From ${escapeHtml(recipe.contributor)}`:"Family collection"}</span><span class="page">${recipe.source_pages?.length?`Page ${recipe.source_pages.join(", ")}`:recipe.date_added?`Added ${escapeHtml(recipe.date_added)}`:""}</span></button>`).join("");
  ui.empty.hidden=recipes.length!==0;ui.grid.hidden=recipes.length===0;
  document.querySelectorAll("[data-category]").forEach(button=>button.classList.toggle("active",button.dataset.category===state.category));
  document.querySelectorAll("[data-contributor]").forEach(button=>button.classList.toggle("active",button.dataset.contributor===state.contributor));
}
function appendRecipeAlternative(recipe){
  const a=recipe.alternative;
  if(!a||!Array.isArray(a.ingredients)||!a.ingredients.length||!Array.isArray(a.directions)||!a.directions.length)return;
  const d=document.createElement("details");d.className="recipe-alternative";
  d.innerHTML='<summary>Alternative version</summary><div class="alternative-content"><h2 class="alternative-title">'+escapeHtml(a.title||"Modified recipe")+'</h2>'+(a.contributor?'<p class="detail-by">Contributed by '+escapeHtml(a.contributor)+'</p>':'')+'<div class="detail-grid"><section><h2>Ingredients</h2><ul class="ingredients">'+a.ingredients.map(x=>'<li>'+escapeHtml(x)+'</li>').join("")+'</ul></section><section class="directions"><h2>Directions</h2>'+a.directions.map(x=>'<p>'+escapeHtml(x)+'</p>').join("")+'</section></div>'+(a.yield?'<p>Yield: '+escapeHtml(a.yield)+'</p>':'')+(a.notes?'<p>Family note: '+escapeHtml(a.notes)+'</p>':'')+'</div>';
  ui.detail.append(d);
}
// Anonymous catalog traffic; the local day marker never leaves the device.
const countedRecipes=new Set();
function sendAnalytics(data){
  return fetch('/api/analytics/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),keepalive:true}).then(r=>r.ok).catch(()=>false);
}
function recordPageOpen(){
  const day=new Date().toISOString().slice(0,10);let first=false;
  try{first=localStorage.getItem('cookbook-analytics-day')!==day;}catch{}
  sendAnalytics({kind:'page',first}).then(ok=>{if(ok&&first)try{localStorage.setItem('cookbook-analytics-day',day);}catch{}});
}
function recordRecipeOpen(slug){
  if(countedRecipes.has(slug))return;countedRecipes.add(slug);
  sendAnalytics({kind:'recipe',slug}).then(ok=>{if(!ok)countedRecipes.delete(slug);});
}
function appendAnalytics(admin){
  const panel=document.createElement('details');panel.className='analytics-panel';
  const summary=document.createElement('summary');summary.textContent='Cookbook analytics';panel.append(summary);
  const box=document.createElement('div');box.className='analytics-content';
  const toolbar=document.createElement('div');toolbar.className='analytics-toolbar';
  const note=document.createElement('small');note.textContent='Latest activity · UTC days';toolbar.append(note);
  const refresh=document.createElement('button');refresh.type='button';refresh.textContent='Refresh';toolbar.append(refresh);
  const results=document.createElement('div');box.append(toolbar,results);panel.append(box);admin.append(panel);
  let busy=false,loaded=false;
  const el=(tag,text,cls)=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
  const fmt=n=>Number(n||0).toLocaleString();
  const dayBefore=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);};
  function group(title,items){
    results.append(el('h3',title));
    const grid=el('div','','analytics-grid');
    for(const [label,value] of items){const item=el('div','','analytics-stat');item.append(el('strong',fmt(value)),el('span',label));grid.append(item);}results.append(grid);
  }
  async function load(){
    if(busy)return;busy=true;refresh.disabled=true;results.textContent='Loading analytics…';
    try{
      const a=await api('analytics');results.replaceChildren();loaded=true;
      const total=(kind,days)=>a.daily.filter(x=>x.kind===kind&&x.day>=dayBefore(a.day,days-1)).reduce((s,x)=>s+Number(x.hits),0);
      const c=a.collection,e=a.editors,s=a.submissions;
      group('Visitors',[['Browser visits today (estimate)',total('browser',1)],['Browser-days · last 7 days',total('browser',7)],['Page opens · last 30 days',total('page',30)],['Recipe opens · last 30 days',total('recipe',30)]]);
      const chart=el('div','','analytics-week');chart.append(el('h4','Page opens · last 7 days'));
      const days=Array.from({length:7},(_,i)=>dayBefore(a.day,6-i));const values=days.map(day=>a.daily.filter(x=>x.day===day&&x.kind==='page').reduce((s,x)=>s+Number(x.hits),0));const max=Math.max(1,...values);
      days.forEach((day,i)=>{const row=el('div','','analytics-bar-row');const track=el('div','','analytics-bar-track');const bar=el('span','','analytics-bar');bar.style.width=(values[i]/max*100)+'%';track.append(bar);row.append(el('span',day.slice(5)),track,el('strong',fmt(values[i])));chart.append(row);});results.append(chart);
      group('Recipes',[['Published recipes',c.recipes],['Contributors',c.contributors],['Alternative versions',c.alternatives],['Categories',c.categories],['Added · last 30 days',c.added_30]]);
      results.append(el('h3','Most opened · last 30 days'));
      if(!a.top.length)results.append(el('p','No recipe opens recorded yet.','analytics-note'));else{const list=el('div','','analytics-top');for(const r of a.top){const row=el('div','','analytics-top-row');row.append(el('span',r.title),el('strong',fmt(r.hits)));list.append(row);}results.append(list);}
      group('Editors & contributions',[['Enabled editor keys',e.active],['Editors with valid sessions',e.signed_in],['Pending requests',s.pending],['Approved requests (all time)',s.approved],['Published changes · last 30 days',a.activity.published_30]]);
      results.append(el('p','Traffic '+(a.first_day?'recorded since '+a.first_day+' (up to 90 days retained).':'starts now.')+' Browser-days estimate one visit per browser per UTC day, not unique people. Recipe opens count once per recipe per page load. Main cookbook only; no visitor identifiers are collected.','analytics-note'));
    }catch(e){results.textContent='Analytics unavailable. Try Refresh.';loaded=false;}
    finally{busy=false;refresh.disabled=false;}
  }
  panel.addEventListener('toggle',()=>{if(panel.open&&!loaded)load();});refresh.addEventListener('click',load);
}
function openRecipe(recipe){
  if(!recipe)return;
  recordRecipeOpen(recipe.slug);
  const firstPage=recipe.source_pages?.[0];const sourceLink=firstPage?`<a href="cookbook-reading-order.pdf#page=${firstPage+2}" target="_blank">Original page${recipe.source_pages.length>1?"s":""} ${recipe.source_pages.join(", ")}</a>`:"";
  ui.detail.innerHTML=`<button type="button" class="close" aria-label="Close recipe">×</button><span class="detail-category">${escapeHtml(recipe.category)}</span><h1 class="detail-title">${escapeHtml(recipe.title)}</h1><p class="detail-by">${recipe.contributor?`Contributed by ${escapeHtml(recipe.contributor)}`:"From the family collection"}</p><div class="detail-grid"><section><h2>Ingredients</h2><ul class="ingredients">${recipe.ingredients.length?recipe.ingredients.map(item=>`<li>${escapeHtml(item)}</li>`).join(""):'<li>See original page</li>'}</ul></section><section class="directions"><h2>Directions</h2>${recipe.directions.map(step=>`<p>${escapeHtml(step)}</p>`).join("")}</section></div><div class="source-note">${sourceLink}<button type="button" class="expand-recipe">Full screen</button></div>`;
  if(recipe.photo){const img=document.createElement("img");img.className="recipe-photo";img.src="/photos/"+encodeURIComponent(recipe.photo);img.alt=recipe.title;ui.detail.querySelector(".detail-grid").before(img);}for(const [label,value] of [["Yield",recipe.yield],["Family note",recipe.notes]])if(value){const section=document.createElement("p");section.textContent=label+": "+value;ui.detail.querySelector(".source-note").before(section);}const edit=document.createElement("button");edit.type="button";edit.textContent=currentUser?"Edit recipe":"Suggest an edit";edit.onclick=()=>{closeRecipe();editRecipe(recipe)};const source=ui.detail.querySelector(".source-note");if(currentUser){const editor=currentUser;const panel=document.createElement("section");panel.className="recipe-editor-tools";const label=document.createElement("span");label.className="editor-only-label";label.textContent="Editor tools";panel.append(label);const actions=document.createElement("div");actions.className="recipe-editor-actions";actions.append(edit);panel.append(actions);source.after(panel);api("history?slug="+encodeURIComponent(recipe.slug)).then(versions=>{if(currentUser!==editor||!panel.isConnected)return;const older=versions.filter(v=>v.revision<recipe.revision);if(!older.length)return;const h=document.createElement("button");h.type="button";h.textContent="Past versions";h.onclick=()=>{const list=document.createElement("section");list.className="editor-revision-list";for(const [index,version] of older.entries()){const d=document.createElement("details");const title=document.createElement("summary");title.textContent=(index===0?"Previous version":"Earlier version")+" · "+version.created_at;d.append(title);const pre=document.createElement("div");pre.textContent=[version.body.title,...version.body.ingredients,...version.body.directions].join("\\n");pre.style.whiteSpace="pre-wrap";d.append(pre);const b=document.createElement("button");b.type="button";b.textContent="Use this older version";b.onclick=()=>{closeRecipe();editRecipe({...version.body,revision:recipe.revision});};d.append(b);list.append(d);}h.remove();panel.append(list);};actions.append(h);}).catch(()=>{});}else source.append(edit);appendRecipeAlternative(recipe);openScrollableRecipePanel(ui.dialog);history.replaceState(null,"",`#${recipe.slug}`);ui.detail.querySelector(".close").addEventListener("click",closeRecipe);ui.detail.querySelector(".expand-recipe").addEventListener("click",toggleRecipeSize);
}
function toggleRecipeSize(){const expanded=ui.dialog.classList.toggle("expanded");ui.detail.querySelector(".expand-recipe").textContent=expanded?"Exit full screen":"Full screen";ui.dialog.scrollTop=0}
function closeRecipe(){ui.dialog.classList.remove("expanded");ui.dialog.close();history.replaceState(null,"",location.pathname+location.search)}
function reset(){state.query=state.category=state.contributor="";ui.search.value="";render()}
async function api(path,body){const r=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const v=await r.json();if(!r.ok){const error=Error(v.error||'Request failed');error.status=r.status;throw error;}return v;}
let photoOptions=false,settingsRequest=0;
function syncPhotoOptions(enabled){
  photoOptions=enabled===true;
  const wrap=document.querySelector('#recipe-photo-options'),input=document.querySelector('#photo-input'),remove=document.querySelector('#remove-photo');
  wrap.hidden=!photoOptions;input.disabled=!photoOptions;remove.disabled=!photoOptions;
  if(!photoOptions){input.value='';remove.checked=false;}
}
async function refreshSettings(){
  const version=++settingsRequest;
  try{const settings=await api('settings');if(version===settingsRequest)syncPhotoOptions(settings.photos_enabled);}
  catch(e){if(version===settingsRequest)syncPhotoOptions(false);}
}
const altKeys=['title','contributor','yield','ingredients','directions','notes'];
function alternativeFields(source){return Object.fromEntries(altKeys.map(k=>[k,Array.isArray(source?.[k])?source[k].join('\n'):String(source?.[k]??'')]));}
function alternativeFingerprint(source){return source?JSON.stringify(Object.values(alternativeFields(source)).map(s=>s.trim())):'';}
function setupAlternativeForm(recipe,submission){
  const f=document.querySelector('#recipe-form'),d=document.querySelector('#alternative-form'),check=document.querySelector('#include-alternative');
  const source=recipe?.alternative||recipe;
  const values=alternativeFields(source);
  for(const k of altKeys)f.elements['alt_'+k].value=values[k];
  check.checked=!!recipe?.alternative;d.open=!!submission&&submissionKind(submission).alternative;
  d.dataset.prefilled=recipe?'true':'false';
}
function seedAlternativeFromForm(){
  const f=document.querySelector('#recipe-form'),d=document.querySelector('#alternative-form');
  if(d.dataset.prefilled==='true')return;
  for(const k of altKeys)f.elements['alt_'+k].value=f.elements[k].value;
  d.dataset.prefilled='true';
}
const alternativeForm=document.querySelector('#alternative-form');
alternativeForm.addEventListener('toggle',()=>{if(alternativeForm.open)seedAlternativeFromForm();});
alternativeForm.addEventListener('input',e=>{if(e.target.name?.startsWith('alt_'))document.querySelector('#include-alternative').checked=true;});
alternativeForm.addEventListener('click',e=>{const b=e.target.closest('[data-clear-alt]');if(!b)return;const field=document.getElementById('alt-'+b.dataset.clearAlt);field.value='';document.querySelector('#include-alternative').checked=true;field.focus();});
function editRecipe(recipe,submission=null){
  editing=recipe;reviewing=submission;const f=document.querySelector('#recipe-form');f.reset();document.querySelector('#review-comparison')?.remove();
  if(submission?.base_revision){const original=state.recipes.find(x=>x.slug===recipe.slug);if(original){const d=document.createElement('details');d.id='review-comparison';const s=document.createElement('summary');s.textContent='See what changed';d.append(s);let changes=0;for(const [key,label] of [['title','Recipe name'],['contributor','Contributor'],['category','Category'],['yield','Servings'],['ingredients','Ingredients'],['directions','Directions'],['notes','Family note'],['alternative','Alternative version']]){const text=reviewText;const before=text(original[key]),after=text(recipe[key]);if(before===after)continue;changes++;const section=document.createElement('section');const title=document.createElement('strong');title.textContent=label;section.append(title);for(const [caption,value] of [['In the cookbook now',before],['Suggested change',after]]){const p=document.createElement('p');p.textContent=caption+':\n'+(value||'(empty)');section.append(p)}d.append(section)}if((original.photo||'')!==(recipe.photo||'')){changes++;const p=document.createElement('p');p.textContent='Recipe photo changed.';d.append(p)}if(!changes){const p=document.createElement('p');p.textContent='No changes to the recipe text or photo were found.';d.append(p)}f.before(d);}}
  for(const k of ['title','category','contributor','yield','notes','submitted_by','ingredients','directions'])if(f.elements[k])f.elements[k].value=Array.isArray(recipe?.[k])?recipe[k].join('\n'):recipe?.[k]||'';
  setupAlternativeForm(recipe,submission);
  ui.addDialog.querySelector('.detail-category').textContent=currentUser?'Editor mode':'Family collection';ui.addDialog.classList.toggle('editor-only-form',!!currentUser);
  const kind=submission?submissionKind(submission):null;
  ui.addDialog.querySelector('h1').textContent=kind?.alternative?'Review '+(kind.primary?'recipe & alternative':'alternative version'):submission?'Review request':recipe?(currentUser?'Edit recipe':'Suggest an edit'):'Add a recipe';
  document.querySelector('#form-intro').textContent=submission?'Check the recipe below. Fix anything that needs changing, then approve it to add the changes to the cookbook.':currentUser?'When you publish, everyone will be able to see your changes.':'Send your recipe or changes to an editor. They will check them before adding them to the cookbook.';
  document.querySelector('#existing-photo').hidden=!recipe?.photo;
  if(recipe?.photo)document.querySelector('#photo-preview').src='/photos/'+encodeURIComponent(recipe.photo);else document.querySelector('#photo-preview').removeAttribute('src');
  delete document.querySelector('#form-status').dataset.error;document.querySelector('#form-status').textContent='Submit when your recipe is ready.';
  f.querySelector('[type=submit]').textContent=kind?.alternative&&!kind.primary?'Approve alternative':submission?'Approve & publish':currentUser?'Publish recipe':'Send recipe';syncPhotoOptions(photoOptions);openScrollableRecipePanel(ui.addDialog);refreshSettings();
}
async function resizedPhoto(file){if(!file)return null;if(file.size>25000000)throw Error('Choose a photo smaller than 25 MB.');const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();const scale=Math.min(1,1200/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);for(let q=.86;q>=.3;q-=.12){const data=c.toDataURL('image/jpeg',q);if(data.length<790000)return data;}throw Error('Photo is too large after resizing.');}finally{URL.revokeObjectURL(url);}}
let pendingItems=[], pendingCount=null, latestChange=null, undoBusy=false;
let undoRequest=0;
function renderUndo(){
  const box=ui.devList,anchor=box.querySelector('.editor-main-actions');
  const available=!!currentUser&&Number.isSafeInteger(latestChange?.seq)&&latestChange.seq>0;
  let section=box.querySelector('.undo-tools');
  if(!available||!anchor){section?.remove();return;}
  if(!section){
    section=document.createElement('section');section.className='undo-tools';
    const title=document.createElement('h2');title.textContent='Undo a change';section.append(title);
    const hint=document.createElement('p');hint.id='undo-change-hint';section.append(hint);
    const button=addButton(section,'↶ Undo last change',undoLastChange);button.id='undo-last-change';
    anchor.after(section);
  }
  const button=section.querySelector('#undo-last-change');button.disabled=undoBusy;button.title='Undo: '+latestChange.title;
  section.querySelector('#undo-change-hint').textContent='Last change: '+latestChange.title+'. Undo restores the previous recipe or removes a new addition.';
}
async function refreshUndo(){
  const user=currentUser,request=++undoRequest;
  if(!user){latestChange=null;renderUndo();return;}
  try{const response=await fetch('/api/undo',{cache:'no-store',credentials:'same-origin'});if(!response.ok)throw Error('Undo status unavailable');const result=await response.json();if(currentUser===user&&request===undoRequest){latestChange=result.change??null;renderUndo();}}
  catch(e){if(currentUser===user&&request===undoRequest){latestChange=null;renderUndo();}}
}
async function undoLastChange(){if(!currentUser||!latestChange||undoBusy)return;const change=latestChange;if(!confirm((change.is_new?"Remove the newly added recipe “":"Restore the previous version of “")+change.title+"”?"))return;undoBusy=true;renderUndo();try{const result=await api("undo",{seq:change.seq});++undoRequest;latestChange=null;renderUndo();await loadCatalog();showSubmissionToast(result.removed?"New recipe removed.":"Previous recipe restored.");}catch(e){alert(e.message);}finally{undoBusy=false;await refreshUndo();renderUndo();}}

function syncEditorMode(user){
  currentUser=user;
  if(!user){document.querySelectorAll('.recipe-editor-tools').forEach(x=>x.remove());ui.addDialog.classList.remove('editor-only-form');}
  if(!user){pendingCount=null;latestChange=null;}
  document.documentElement.classList.toggle('editor-mode',!!user);
  const status=document.querySelector('#editor-mode-status');
  document.querySelector("#editor-mode-stripe").hidden=!user;renderUndo();
  status.textContent='Editor mode'+(user&&pendingCount>0?' · '+pendingCount+(pendingCount===1?' request':' requests')+' to review':'');const stripe=document.querySelector('#editor-mode-stripe');stripe.setAttribute('aria-label',status.textContent+(user&&pendingCount>0?'. Open pending changes':'. Open editor tools'));stripe.classList.toggle('has-pending',!!(user&&pendingCount>0));
  for(const button of document.querySelectorAll('.editor-access-button')){
    button.querySelector('.editor-access-label').textContent=user?'Editor tools':'Editor access';
    const badge=button.querySelector('.editor-badge');
    badge.hidden=!(user&&pendingCount>0);
    badge.textContent=pendingCount>0?String(pendingCount):'';
    button.setAttribute('aria-label',user?'Editor tools'+(pendingCount>0?', '+pendingCount+' waiting for review':''):'Editor access');
  }
}
function setPendingCount(count,notify=false){
  const previous=pendingCount;pendingCount=count;syncEditorMode(currentUser);
  if(notify&&previous!==null&&count>previous)showSubmissionToast('New recipe or edit waiting for review.');
}
let noticeBusy=false;
async function refreshEditorNotice(){
  if(noticeBusy||document.hidden||!currentUser)return;
  noticeBusy=true;const user=currentUser;
  try{
    if(reviewDialog.open){
      const items=await api('pending');if(currentUser!==user)return;
      const changed=JSON.stringify(pendingItems)!==JSON.stringify(items);pendingItems=items;setPendingCount(items.length,true);updateReviewLink();
      if(reviewDialog.open&&changed)renderReviewQueue();
    }else{
      const result=await api('pending-count');if(currentUser!==user)return;setPendingCount(result.count,true);updateReviewLink();
      if(ui.devDialog.open)await refreshUndo();
    }
  }catch(e){
    if(currentUser===user&&e.status===401){syncEditorMode(null);if(reviewDialog.open)reviewDialog.close();if(ui.devDialog.open)renderDevList();}
  }finally{noticeBusy=false;}
}
function addButton(box,label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){alert(e.message)}finally{b.disabled=false}};box.append(b);return b;}
const reviewDialog=document.querySelector('#review-dialog');
let reviewRequestBusy=false;
function updateReviewLink(){const b=document.querySelector('#open-pending-reviews');if(b){b.hidden=!(pendingCount>0);if(pendingCount>0)b.textContent='Review '+pendingCount+' pending '+(pendingCount===1?'change':'changes');}}
const reviewFields=[['title','Recipe name'],['contributor','Contributor'],['category','Category'],['yield','Servings'],['ingredients','Ingredients'],['directions','Directions'],['notes','Family note'],['alternative','Alternative version']];
function reviewText(value){if(value&&typeof value==='object'&&!Array.isArray(value))return [value.title,value.contributor,value.yield,Array.isArray(value.ingredients)?'Ingredients:\n'+value.ingredients.join('\n'):value.ingredients,Array.isArray(value.directions)?'Directions:\n'+value.directions.join('\n'):value.directions,value.notes].filter(Boolean).join('\n');return Array.isArray(value)?value.join('\n'):String(value??'');}
function submissionKind(item){
  const original=item.base_revision?state.recipes.find(x=>x.slug===item.slug):null;
  const alternative=alternativeFingerprint(original?.alternative)!==alternativeFingerprint(item.body.alternative);
  const primary=!original||reviewFields.filter(([k])=>k!=='alternative').some(([k])=>reviewText(original[k])!==reviewText(item.body[k]))||(original.photo||'')!==(item.body.photo||'');
  return {alternative,primary,label:alternative?(primary?'Recipe + alternative change':item.body.alternative?(original?.alternative?'Alternative version edit':'New alternative version'):'Remove alternative version'):(item.base_revision?'Suggested edit':'New recipe')};
}
function appendAlternativeReview(container,original,proposed){
  const section=document.createElement('section');section.className='review-alternative-section';
  const heading=document.createElement('h3');heading.textContent=proposed?'Alternative version':'Remove alternative version';section.append(heading);
  const note=document.createElement('p');note.textContent=proposed?(original?.alternative?'Compare the current and proposed alternative.':'A new version attached to the original recipe. The original remains available.'):'The existing alternative will be removed; the original recipe stays available.';section.append(note);
  const before=original?.alternative||original,after=proposed;
  for(const [key,label] of [['title','Name'],['contributor','Contributor'],['yield','Servings'],['ingredients','Ingredients'],['directions','Directions'],['notes','Family note']]){
    const row=document.createElement('div');row.className='review-field';
    const h=document.createElement('h4');h.textContent=label;row.append(h);
    const vals=document.createElement('div');vals.className=before?'review-values comparison':'review-values';
    for(const [caption,value] of [...(before?[[original?.alternative?'Current alternative':'Original recipe',reviewText(before[key])]]:[]),[after?'Proposed alternative':'After removal',reviewText(after?.[key])]]){
      const cell=document.createElement('div');cell.className='review-value';const small=document.createElement('small');small.textContent=caption;const p=document.createElement('p');p.textContent=value||'(empty)';cell.append(small,p);vals.append(cell);
    }
    row.append(vals);section.append(row);
  }
  container.append(section);
}
function appendReviewDetails(container,item){
  const original=item.base_revision?state.recipes.find(x=>x.slug===item.slug):null;
  const proposed=item.body;
  if(item.base_revision&&!original){const p=document.createElement('p');p.textContent='The current recipe could not be found. Check the cookbook before approving.';container.append(p);}
  let count=0;
  for(const [key,label] of reviewFields){
    if(key==='alternative'){if(alternativeFingerprint(original?.alternative)!==alternativeFingerprint(proposed.alternative)){count++;appendAlternativeReview(container,original,proposed.alternative);}continue;}
    const before=reviewText(original?.[key]),after=reviewText(proposed[key]);
    if(original&&before===after||!original&&!after)continue;
    count++;
    const section=document.createElement('section');section.className='review-field';
    const title=document.createElement('h3');title.textContent=label;section.append(title);
    const values=document.createElement('div');values.className=original?'review-values comparison':'review-values';
    for(const [caption,value] of original?[['Before',before],['Suggested',after]]:[['',after]]){
      const cell=document.createElement('div');cell.className='review-value';
      if(caption){const tag=document.createElement('small');tag.textContent=caption;cell.append(tag);}
      const text=document.createElement('p');text.textContent=value||'(empty)';cell.append(text);values.append(cell);
    }
    section.append(values);container.append(section);
  }
  if((original?.photo||'')!==(proposed.photo||'')){
    count++;const section=document.createElement('section');section.className='review-field';const title=document.createElement('h3');title.textContent='Recipe photo';section.append(title);
    const values=document.createElement('div');values.className=original?'review-values comparison':'review-values';
    for(const [caption,photo] of original?[['Before',original.photo],['Suggested',proposed.photo]]:[['',proposed.photo]]){
      const cell=document.createElement('div');cell.className='review-value';if(caption){const tag=document.createElement('small');tag.textContent=caption;cell.append(tag);}
      if(photo){const img=document.createElement('img');img.src='/photos/'+encodeURIComponent(photo);img.alt=caption||'Proposed recipe photo';img.loading='lazy';cell.append(img);}else{const p=document.createElement('p');p.textContent='No photo';cell.append(p);}values.append(cell);
    }section.append(values);container.append(section);
  }
  if(!count){const p=document.createElement('p');p.textContent='No changes to the recipe text or photo were found.';container.append(p);}
}
async function decideRequest(item,action){
  if(reviewRequestBusy)return;
  if(action==='decline'&&!confirm('Dismiss this request? The cookbook will stay as it is.'))return;
  const kind=submissionKind(item);reviewRequestBusy=true;
  try{
    await api('review',{id:item.id,action});
    pendingItems=pendingItems.filter(x=>x.id!==item.id);setPendingCount(pendingItems.length);updateReviewLink();renderReviewQueue();
    if(action==='approve'){await loadCatalog();await refreshUndo();}
    showSubmissionToast(action==='approve'?(kind.alternative?'Alternative request approved and published.':'Change approved and published.'):'Request dismissed.');
    await reloadReviewQueue();
  }catch(e){alert(e.message);await reloadReviewQueue();}
  finally{reviewRequestBusy=false;}
}
function renderPending(box){
  const openId=box.querySelector('.review-drawer[open]')?.dataset.requestId;
  const comparisonOpen=box.querySelector('.review-drawer[open] .review-comparison-toggle[aria-expanded="true"]')!==null;
  box.replaceChildren();
  const shown=pendingItems;
  if(!shown.length){const p=document.createElement('p');p.className='review-empty';p.textContent='You’re all caught up! Nothing is waiting.';box.append(p);}
  for(const item of shown){
    const kind=submissionKind(item);const drawer=document.createElement('details');drawer.className='review-drawer'+(kind.alternative?' review-alternative-drawer':'');drawer.dataset.requestId=item.id;
    const summary=document.createElement('summary');
    const heading=document.createElement('span');heading.className='review-drawer-heading';
    const title=document.createElement('strong');title.textContent=item.body.title;heading.append(title);
    const meta=document.createElement('small');meta.textContent=kind.label+' · '+(item.body.submitted_by||'Anonymous');heading.append(meta);summary.append(heading);
    const chevron=document.createElement('span');chevron.className='review-chevron';chevron.setAttribute('aria-hidden','true');chevron.textContent='›';summary.append(chevron);drawer.append(summary);
    const body=document.createElement('div');body.className='review-drawer-body';
    if(item.base_revision){
      const comparison=document.createElement('div');comparison.className='review-comparison-content';comparison.id='comparison-'+item.id;
      const toggle=document.createElement('button');toggle.type='button';toggle.className='review-comparison-toggle';toggle.setAttribute('aria-controls',comparison.id);
      const setExpanded=expanded=>{comparison.hidden=!expanded;toggle.setAttribute('aria-expanded',String(expanded));toggle.textContent=expanded?'Hide changes':'See what changed';};
      setExpanded(kind.alternative||openId===item.id&&comparisonOpen);toggle.addEventListener('click',()=>setExpanded(comparison.hidden));body.append(toggle,comparison);appendReviewDetails(comparison,item);
    }else{appendReviewDetails(body,item);}
    const actions=document.createElement('div');actions.className='review-actions';
    addButton(actions,kind.alternative?(kind.primary?'Approve recipe & alternative':item.body.alternative?'Approve alternative':'Approve removal'):'Approve',()=>decideRequest(item,'approve'));
    addButton(actions,'Edit before approving',()=>{reviewDialog.close();editRecipe(item.body,item);});
    addButton(actions,'Dismiss',()=>decideRequest(item,'decline'));
    body.append(actions);drawer.append(body);drawer.open=openId===item.id;box.append(drawer);
    drawer.addEventListener('toggle',()=>{if(drawer.open)for(const other of box.querySelectorAll('.review-drawer[open]'))if(other!==drawer)other.open=false;});
  }
}
function renderReviewQueue(){document.querySelector('#review-heading').textContent='Pending changes'+(pendingItems.length?' ('+pendingItems.length+')':'');renderPending(document.querySelector('#pending-list'));}
let reviewLoadVersion=0;
async function reloadReviewQueue(){
  const version=++reviewLoadVersion;
  try{const items=await api('pending');if(version!==reviewLoadVersion||!currentUser)return;pendingItems=items;setPendingCount(items.length);updateReviewLink();if(reviewDialog.open)renderReviewQueue();}
  catch(e){if(version!==reviewLoadVersion)return;if(e.status===401){syncEditorMode(null);reviewDialog.close();return;}if(reviewDialog.open){const box=document.querySelector('#pending-list');box.textContent='Could not load requests. Close this panel and try again.';}}
}
async function openReviewPanel(){
  if(!currentUser){openDevMenu();return;}
  if(ui.devDialog.open)ui.devDialog.close();
  if(!reviewDialog.open){document.querySelector('#pending-list').replaceChildren();reviewDialog.showModal();}
  renderReviewQueue();await reloadReviewQueue();showPanelScrollHint(reviewDialog);
}
function openEditorStripe(){if(currentUser&&pendingCount>0)openReviewPanel();else openDevMenu();}
function storageSize(bytes){return bytes>=1000000000?(bytes/1000000000).toFixed(2)+' GB':(bytes/1000000).toFixed(2)+' MB';}
function appendStorageSettings(admin){
  const heading=document.createElement('h2');heading.textContent='Recipe photos';admin.append(heading);
  const row=document.createElement('label');row.className='admin-photo-toggle';
  const toggle=document.createElement('input');toggle.type='checkbox';toggle.disabled=true;toggle.checked=photoOptions;row.append(toggle);
  const label=document.createElement('span');label.textContent='Allow recipe photos';row.append(label);admin.append(row);
  const help=document.createElement('p');help.textContent='Turn this on to let people add or remove recipe photos. Turning it off keeps existing photos safe.';admin.append(help);
  const status=document.createElement('p');status.setAttribute('role','status');admin.append(status);
  refreshSettings().then(()=>{toggle.checked=photoOptions;toggle.disabled=false;});
  toggle.addEventListener('change',async()=>{toggle.disabled=true;status.textContent='Saving…';const version=++settingsRequest;try{const result=await api('settings',{photos_enabled:toggle.checked});if(version===settingsRequest)syncPhotoOptions(result.photos_enabled);toggle.checked=photoOptions;status.textContent=photoOptions?'Photo options are on.':'Photo options are off.';}catch(e){toggle.checked=photoOptions;status.textContent=e.message;}finally{toggle.disabled=false;}});
  const storage=document.createElement('h2');storage.textContent='Free-plan protection';admin.append(storage);
  const description=document.createElement('p');description.textContent='The cookbook stays within its own file and request budgets. If a limit is reached, that feature pauses instead of using more. Backups expire after 30 days; recipes and saved versions are kept.';admin.append(description);
  const usage=document.createElement('div');usage.className='storage-usage';usage.textContent='Checking storage…';admin.append(usage);
  api('storage').then(v=>{usage.replaceChildren();for(const [title,used,max] of [['Managed files',v.managed_bytes,v.file_budget],['Recipe text and history',v.text_bytes,v.text_budget]]){const line=document.createElement('div');line.className='storage-meter';const caption=document.createElement('span');caption.textContent=title+': '+storageSize(used)+' / '+storageSize(max);const meter=document.createElement('progress');meter.max=max;meter.value=used;meter.setAttribute('aria-label',title);line.append(caption,meter);usage.append(line);}for(const [title,used,max] of [['File writes and lists today',v.class_a,v.class_a_budget],['File reads today',v.class_b,v.class_b_budget],['Backups today',v.backups,v.backups_budget]]){const line=document.createElement('div');line.className='storage-meter';const caption=document.createElement('span');caption.textContent=title+': '+Number(used||0).toLocaleString()+' / '+Number(max).toLocaleString();const meter=document.createElement('progress');meter.max=max;meter.value=used||0;meter.setAttribute('aria-label',title);line.append(caption,meter);usage.append(line);}const note=document.createElement('small');note.textContent='Site files: '+storageSize(v.site_bytes)+'. File request budgets reset at midnight UTC. These are cookbook safeguards, not the account billing totals.';usage.append(note);}).catch(()=>{usage.textContent='Storage information is unavailable. Try opening the panel again.';});
}
const editorHelpTopics=[{"title":"How do I become an editor?","answer":"Tap Editor access, enter the key given to you by the administrator, and tap Unlock.","keywords":"login sign in password code access key unlock administrator","guest":true},{"title":"What can an editor do?","answer":"Editors can add and change recipes, approve family suggestions and undo the latest published change. Changes you publish are visible to everyone.","keywords":"permissions role publish save public","guest":true},{"title":"How do I add a recipe?","answer":"Tap Add recipe. Fill in the recipe name, category, ingredients and directions. Add the contributor’s name and any family notes, then tap Publish recipe.","keywords":"new create submit contributor ingredients directions"},{"title":"How do I change a recipe?","answer":"Open the recipe and tap Edit recipe. Make your changes, then tap Publish recipe.","keywords":"edit update correct fix typo modify save"},{"title":"How do I add an alternative version?","answer":"Open a recipe, tap Edit recipe, then open Alternative version. Check Include an alternative version. The fields start with the original recipe. Change what you need and tap Publish recipe.","keywords":"variation modified alternate alternative substitute copy original ingredients clear"},{"title":"How do I change or remove an alternative?","answer":"Open Edit recipe and expand Alternative version. Edit the saved alternative or use Clear to empty a field. Ingredients and directions must be filled in. To remove the entire alternative, uncheck Include an alternative version and publish.","keywords":"delete remove clear version variation erase checkbox"},{"title":"How do I review a family suggestion?","answer":"In Editor tools, tap Review pending changes when it appears. Open a request and check the changes. Tap Approve to publish, Edit before approving to correct it, or Dismiss to leave the cookbook as it is.","keywords":"pending review approve reject dismiss request submission notification"},{"title":"How do I review an alternative?","answer":"Look for an Alternative version request in the review list. Compare it with the original or current alternative, then tap the matching approval button. A request labeled Recipe + alternative change includes changes to both.","keywords":"review alternative variation compare approve removal recipe version"},{"title":"How do I undo a mistake?","answer":"Open Editor tools and tap Undo last change if available. This reverses the latest published change across the cookbook, not necessarily your own last edit. Check the recipe name before confirming.","keywords":"undo mistake revert restore delete accident last change"},{"title":"How do I find an older recipe version?","answer":"Open the recipe and look for Past versions in Editor tools. Choose Use this older version, check the recipe, and publish it to restore that version.","keywords":"history revision previous restore old version"},{"title":"How do I add a photo?","answer":"If the administrator has enabled photos, open Add recipe or Edit recipe and choose a recipe photo. Publish when ready. If the photo option is missing, ask the administrator.","keywords":"picture image photograph upload remove photos"},{"title":"How do I leave editor mode?","answer":"Open Editor tools and tap Exit editor mode. You can still browse recipes normally.","keywords":"sign out logout exit lock access"},{"title":"Why can't I edit or publish?","answer":"Check that you are in editor mode. If the recipe changed since you opened it, reopen it and try again. If a field is missing, fill it in. Contact the administrator if the problem continues.","keywords":"error failed not working save refresh conflict locked trouble"},{"title":"How do I give someone editor access?","answer":"Open Admin tools. Enter the person's name and a private key, then tap Create editor key. Share the key privately. Tap Remove access beside their name to revoke it.","keywords":"admin invite create key password revoke access user editor","admin":true},{"title":"Where are the cookbook statistics?","answer":"Open Admin tools, then Cookbook analytics. Tap Refresh to see the latest visitor, recipe and editor activity. Visitor counts are estimates.","keywords":"admin analytics stats visitors popular views activity","admin":true},{"title":"How do I enable recipe photos?","answer":"In Admin tools, turn on Allow recipe photos. Turning it off stops new photo changes but keeps existing photos.","keywords":"admin photo setting toggle picture","admin":true},{"title":"How do I back up the cookbook?","answer":"Open Admin tools and find Save a copy. Tap Download recipe backup to keep a file, or Save backup online for an extra online copy.","keywords":"admin backup export recovery copy save","admin":true},{"title":"How do I share Home Screen instructions?","answer":"In Admin tools, find Shareable guides. Tap View image or Share image to help a family member install the cookbook.","keywords":"admin iphone ios install app home screen share guide","admin":true}];
function searchEditorHelp(query,role){
  const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
  return editorHelpTopics.filter(topic=>(role==='admin'||!topic.admin)&&(role||topic.guest)&&terms.every(term=>normalize([topic.title,topic.answer,topic.keywords].join(' ')).includes(term)));
}
function appendEditorHelp(box,role){
  const panel=document.createElement('details');panel.className='editor-help';
  const summary=document.createElement('summary');summary.textContent='Editor help';panel.append(summary);
  const content=document.createElement('div');content.className='editor-help-content';
  const search=document.createElement('input');search.type='search';search.placeholder='Search help…';search.setAttribute('aria-label','Search editor help');search.autocomplete='off';content.append(search);
  const list=document.createElement('div');list.className='editor-help-results';content.append(list);
  const status=document.createElement('p');status.className='editor-help-status';status.setAttribute('role','status');content.append(status);
  function renderHelp(){
    const topics=searchEditorHelp(search.value,role);list.replaceChildren();
    for(const topic of topics){const item=document.createElement('details');item.className='editor-help-topic';const title=document.createElement('summary');title.textContent=topic.title;const p=document.createElement('p');p.textContent=topic.answer;item.append(title,p);list.append(item);}
    status.textContent=topics.length?(search.value.trim()?topics.length+' matching '+(topics.length===1?'topic':'topics'):''):'No matching topics. Try a word like edit, approve or undo.';
    if(topics.length===1&&search.value.trim())list.firstElementChild.open=true;
  }
  search.addEventListener('input',renderHelp);renderHelp();panel.append(content);box.append(panel);
}
async function renderDevList(){const box=ui.devList;ui.devDialog.classList.add('key-entry');box.replaceChildren();try{syncEditorMode((await api('session')).user);ui.devDialog.querySelector('h1').textContent=currentUser?(currentUser.role==='admin'?'Administrator tools':'Editor tools'):'Editor access';if(!currentUser){const f=document.createElement('form');f.className='editor-login-form';const input=document.createElement('input');input.type='password';input.placeholder='enter key';input.setAttribute('aria-label','Enter key');input.enterKeyHint='go';input.autocomplete='current-password';input.required=true;f.append(input);const b=document.createElement('button');b.type='submit';b.textContent='Unlock';f.append(b);f.onsubmit=async ev=>{ev.preventDefault();b.disabled=true;try{await api('login',{key:input.value});input.value='';await renderDevList()}catch(e){alert(e.message);b.disabled=false;}};box.append(f);appendEditorHelp(box,null);return;}
  ui.devDialog.classList.remove('key-entry');latestChange=null;refreshUndo();const heading=document.createElement('p');heading.textContent='You are in editor mode. You can add or change recipes directly.';box.append(heading);const tools=document.createElement('div');tools.className='editor-main-actions';box.append(tools);addButton(tools,'Exit editor mode',async()=>{await api('logout',{});syncEditorMode(null);await renderDevList()});const reviewButton=addButton(tools,'Review pending changes',openReviewPanel);reviewButton.id='open-pending-reviews';updateReviewLink();api('pending-count').then(result=>{if(tools.isConnected&&currentUser){setPendingCount(result.count);updateReviewLink();}}).catch(()=>{});
  renderUndo();
  appendEditorHelp(box,currentUser.role);
  if(currentUser.role==='admin'){const admin=document.createElement('details');admin.className='admin-tools';const summary=document.createElement('summary');summary.textContent='Admin tools';admin.append(summary);const explanation=document.createElement('p');explanation.textContent='Choose which features are available, manage editor access, and save a spare copy of the recipes.';admin.append(explanation);box.append(admin);appendAnalytics(admin);const h=document.createElement('h2');h.textContent='Give someone editor access';admin.append(h);const keyHelp=document.createElement('p');keyHelp.textContent='Choose a name and a private key with at least 4 characters. Longer keys are safer. Share the key only with that person.';admin.append(keyHelp);const f=document.createElement('form');f.className='editor-key-form';const label=document.createElement('input');label.placeholder='Editor name';label.required=true;const key=document.createElement('input');key.placeholder='Custom key (4+ characters)';key.type='password';key.minLength=4;key.required=true;key.autocomplete='new-password';const b=document.createElement('button');b.type='submit';b.textContent='Create editor key';f.append(label,key,b);f.onsubmit=async ev=>{ev.preventDefault();b.disabled=true;try{await api('keys',{label:label.value,key:key.value});key.value='';await renderDevList()}catch(e){alert(e.message);b.disabled=false}};admin.append(f);const keyList=document.createElement('div');admin.append(keyList);api('keys').then(keys=>{if(!keyList.isConnected)return;for(const k of keys)if(k.role==='editor'){const row=document.createElement('div');row.className='contribution-row';row.append(document.createTextNode(k.label+(k.active?' · Active':' · Revoked')));if(k.active)addButton(row,'Remove access',async()=>{if(confirm('Remove this person’s editor access?')){await api('keys',{id:k.id});await renderDevList()}});keyList.append(row);}}).catch(()=>{keyList.textContent='Existing editor keys could not be loaded. Reopen the panel to try again.';});appendStorageSettings(admin);appendShareableGuides(admin);const bh=document.createElement('h2');bh.textContent='Save a copy';admin.append(bh);const backupHelp=document.createElement('p');backupHelp.textContent='A backup is a spare copy of the recipe data. You can download one or save an extra copy online.';admin.append(backupHelp);const link=document.createElement('a');link.href='/api/backup';link.textContent='Download recipe backup';admin.append(link);addButton(admin,'Save backup online',async()=>{const b=await api('backup',{});showSubmissionToast('Backup saved: '+b.day)});}
showPanelScrollHint(ui.devDialog);
}catch(e){box.textContent=e.message;}}
function openDevMenu(){if(!ui.devDialog.open)ui.devDialog.showModal();renderDevList();}
let toastTimer;
function showSubmissionToast(message){clearTimeout(toastTimer);ui.submissionToast.textContent=message;ui.submissionToast.hidden=false;toastTimer=setTimeout(()=>ui.submissionToast.hidden=true,6000)}
const mobileQuery=matchMedia("(max-width: 820px)");
const appearance=document.querySelector(".appearance"),sidebar=document.querySelector(".sidebar"),mobileTools=document.querySelector("#mobile-tools");
const appearanceHome=appearance.parentNode,appearanceNext=appearance.nextSibling,sidebarHome=sidebar.parentNode,sidebarNext=sidebar.nextSibling;
function syncMobileLayout(){
  if(mobileQuery.matches){ui.recent.removeAttribute("open");mobileTools.append(sidebar,appearance)}else{ui.recent.setAttribute("open","");if(document.querySelector("#mobile-menu-dialog").open)document.querySelector("#mobile-menu-dialog").close();appearanceHome.insertBefore(appearance,appearanceNext);sidebarHome.insertBefore(sidebar,sidebarNext)}
}

document.querySelector("#search-form").addEventListener("submit",event=>{event.preventDefault();state.query=ui.search.value;render()});
ui.search.addEventListener("input",event=>{state.query=event.currentTarget.value;render()});
ui.clearSearch.addEventListener("click",()=>{state.query="";ui.search.value="";ui.search.focus();render()});
document.querySelector("#clear-filters").addEventListener("click",reset);
ui.mobileClearFilters.addEventListener("click",reset);
ui.face.addEventListener("change",event=>{document.documentElement.dataset.face=event.currentTarget.value;localStorage.setItem("cookbook-face",event.currentTarget.value);syncThemeColor()});
ui.dark.addEventListener("change",event=>{const theme=event.currentTarget.checked?"dark":"light";document.documentElement.dataset.theme=theme;localStorage.setItem("cookbook-theme",theme);syncThemeColor()});
window.addEventListener("pageshow",syncThemeColor);
document.addEventListener("click",event=>{const category=event.target.closest("[data-category]");const contributor=event.target.closest("[data-contributor]");const card=event.target.closest("[data-recipe]");if(category){state.category=state.category===category.dataset.category?"":category.dataset.category;render()}if(contributor){state.contributor=state.contributor===contributor.dataset.contributor?"":contributor.dataset.contributor;render()}if((category||contributor)&&mobileQuery.matches&&document.querySelector("#mobile-menu-dialog").open)document.querySelector("#mobile-menu-dialog").close();if(card)openRecipe(state.recipes.find(recipe=>recipe.slug===card.dataset.recipe))});
const surprise=()=>openRecipe(state.recipes[Math.floor(Math.random()*state.recipes.length)]);
document.querySelector("#surprise").addEventListener("click",surprise);
document.querySelector("#add-recipe").addEventListener("click",()=>editRecipe(null));
document.querySelector("#close-add").addEventListener("click",()=>ui.addDialog.close());
ui.addDialog.addEventListener("close",()=>{if(reviewing){reviewing=null;openReviewPanel();}});
ui.addDialog.addEventListener("click",event=>{if(event.target===ui.addDialog)ui.addDialog.close()});
document.querySelector("#close-dev").addEventListener("click",()=>ui.devDialog.close());ui.devDialog.addEventListener("click",event=>{if(event.target===ui.devDialog)ui.devDialog.close()});
document.querySelector("#mobile-menu-button").addEventListener("click",()=>{const dialog=document.querySelector("#mobile-menu-dialog");dialog.showModal();showPanelScrollHint(dialog)});document.querySelector("#close-mobile-menu").addEventListener("click",()=>document.querySelector("#mobile-menu-dialog").close());document.querySelector("#mobile-surprise").addEventListener("click",surprise);mobileQuery.addEventListener("change",syncMobileLayout);syncMobileLayout();
document.querySelector('#editor-access').addEventListener('click',openDevMenu);
document.querySelector('#editor-mode-stripe').addEventListener('click',openEditorStripe);
document.querySelector('#close-review').addEventListener('click',()=>reviewDialog.close());reviewDialog.addEventListener('click',event=>{if(event.target===reviewDialog)reviewDialog.close()});
document.querySelector('#mobile-editor-access').addEventListener('click',()=>{document.querySelector('#mobile-menu-dialog').close();openDevMenu()});
setInterval(refreshEditorNotice,120000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshEditorNotice()});window.addEventListener('focus',refreshEditorNotice);window.addEventListener('focus',refreshSettings);
document.querySelector("#recipe-form").addEventListener("submit",async event=>{
  event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));if(editing&&!reviewing){values.slug=editing.slug;values.revision=editing.revision;}
  const form=event.currentTarget;const button=form.querySelector('button[type="submit"]');const status=document.querySelector("#form-status");
  const alternative={};for(const k of ["title","contributor","yield","ingredients","directions","notes"]){alternative[k]=String(values['alt_'+k]||'').trim();delete values['alt_'+k];}
  delete status.dataset.error;
  if(document.querySelector('#include-alternative').checked){
    alternative.title=alternative.title||'Modified version';
    if(!alternative.ingredients||!alternative.directions){
      document.querySelector('#alternative-form').open=true;
      status.dataset.error="true";status.textContent="Enter alternative ingredients and directions before submitting.";
      document.getElementById(!alternative.ingredients?'alt-ingredients':'alt-directions').focus();return;
    }
    values.alternative=alternative;
  }else values.alternative=null;
  button.disabled=true;button.textContent="Sending…";status.textContent="Sending recipe…";
  try{
    if(photoOptions){const photo=await resizedPhoto(document.querySelector("#photo-input").files[0]);if(photo)values.photo_data=photo;values.remove_photo=document.querySelector("#remove-photo").checked;}
    const response=await fetch(reviewing?"/api/review":recipeSubmissionEndpoint,{method:"POST",headers:{Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify(reviewing?{id:reviewing.id,action:"approve",body:values}:values)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||`Submission ${response.status}`);
    const wasReview=reviewing;reviewing=null;form.reset();status.textContent="Submit when your recipe is ready.";button.disabled=false;button.textContent="Send recipe";ui.addDialog.close();showSubmissionToast(result.published||wasReview?"Recipe published.":"Recipe submitted for review. Thank you!");if(result.published||wasReview){await loadCatalog();await refreshUndo();}if(wasReview){pendingItems=pendingItems.filter(x=>x.id!==wasReview.id);setPendingCount(pendingItems.length);openReviewPanel();}
  }catch(error){
    status.dataset.error="true";status.textContent=error.message||"The recipe could not be sent. Please try again.";status.scrollIntoView({block:"nearest",behavior:"auto"});button.disabled=false;button.textContent=reviewing?"Approve & publish":currentUser?"Publish recipe":"Send recipe";console.error(error);
  }
});
ui.dialog.addEventListener("click",event=>{if(event.target===ui.dialog)closeRecipe()});
document.addEventListener("keydown",event=>{if(event.key==="/"&&!/input|textarea|select/i.test(event.target.tagName)){event.preventDefault();ui.search.focus()}});

async function loadCatalog(){
  try{
    const response=await fetch("data/recipes.json",{cache:"no-store"});if(!response.ok)throw new Error(`Catalog ${response.status}`);
    const data=await response.json();state.recipes=data.recipes.map(recipe=>({...recipe,searchText:normalize([recipe.title,recipe.contributor,recipe.category,...recipe.ingredients,...recipe.directions].join(" "))}));
    document.querySelector("#collection-stats").textContent=`${state.recipes.length} recipes · ${data.contributors.length} contributors`;
    renderFilters();render();
  }catch(error){ui.count.textContent="Unavailable";ui.grid.innerHTML=`<p class="load-error">The recipe catalog could not be loaded. Please refresh the page or <a href="https://hyperlimn.github.io/Spencer.Family.Cookbook/?backup=1">open the backup cookbook</a>.</p>`;console.error(error)}
}
const isCookbookIOS=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isCookbookStandalone=()=>navigator.standalone||matchMedia('(display-mode: standalone)').matches;
const isLikelySafari=()=>/Version\/[\d.]+.*Safari\//.test(navigator.userAgent)&&!/CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo|FBAN|FBAV|Instagram|Line\//i.test(navigator.userAgent);
let safariHandoffDone=false;
function safariCookbookURL(){
  const url=new URL(location.href);url.searchParams.set('from','classic');url.searchParams.set('safari','1');
  try{url.searchParams.set('face',localStorage.getItem('cookbook-face')||'minimal');url.searchParams.set('theme',localStorage.getItem('cookbook-theme')||'light');}catch{}
  return 'x-safari-'+url.href;
}
function trySafariHandoff(){
  if(!isCookbookIOS()||isCookbookStandalone()||isLikelySafari()||safariHandoffDone)return;
  try{if(sessionStorage.getItem('cookbook-safari-attempt'))return;sessionStorage.setItem('cookbook-safari-attempt','1');}catch{}
  safariHandoffDone=true;
  try{location.href=safariCookbookURL();}catch{}
}
const homeGuideURL='/home-screen-guide.png?v=20261129';
let homeGuideFile=null,homeGuideLoading=null,homeGuideAdmin=false;
function prepareHomeGuide(){
  if(homeGuideFile)return Promise.resolve(homeGuideFile);
  if(homeGuideLoading)return homeGuideLoading;
  homeGuideLoading=fetch(homeGuideURL).then(r=>{if(!r.ok)throw Error('Guide unavailable');return r.blob()}).then(blob=>{if(blob.type!=='image/png')throw Error('Invalid guide image');homeGuideFile=new File([blob],'Cookbook Home Screen Guide.png',{type:'image/png'});return homeGuideFile;}).catch(()=>null).finally(()=>{homeGuideLoading=null;});
  return homeGuideLoading;
}
function openHomeGuide(admin=false){
  const d=document.querySelector('#home-guide-dialog'),img=document.querySelector('#home-guide-image');
  homeGuideAdmin=admin;document.querySelector('#home-guide-actions').hidden=!admin;
  document.querySelector('#home-guide-status').textContent='';
  if(!img.getAttribute('src'))img.src=homeGuideURL;
  if(!d.open)d.showModal();d.scrollTop=0;
  if(admin)prepareHomeGuide();
}
async function shareHomeGuide(){
  if(!homeGuideFile){openHomeGuide(true);const file=await prepareHomeGuide();document.querySelector('#home-guide-status').textContent=file?'Image ready. Tap Share image again.':'Use Save image or touch and hold the guide to share.';return;}
  try{if(navigator.share&&navigator.canShare?.({files:[homeGuideFile]})){await navigator.share({files:[homeGuideFile],title:'Save Cookbook to Home Screen'});return;}}catch(e){if(e.name==='AbortError')return;}
  openHomeGuide(true);document.querySelector('#home-guide-status').textContent='Use Save image or touch and hold the guide to share.';
}
function appendShareableGuides(admin){
  const section=document.createElement('section');section.className='shareable-guides';
  const h=document.createElement('h2');h.textContent='Shareable guides';section.append(h);
  const title=document.createElement('strong');title.textContent='Save Cookbook to Home Screen';section.append(title);
  const p=document.createElement('p');p.textContent='Send the illustrated iPhone instructions to family members.';section.append(p);
  const actions=document.createElement('div');actions.className='guide-admin-actions';
  addButton(actions,'View image',()=>openHomeGuide(true));addButton(actions,'Share image',shareHomeGuide);section.append(actions);admin.append(section);
  admin.addEventListener('toggle',()=>{if(admin.open)prepareHomeGuide()});if(admin.open)prepareHomeGuide();
}
document.querySelector('#welcome-help').addEventListener('click',()=>openHomeGuide(false));
for(const id of ['home-guide-back','home-guide-done'])document.querySelector('#'+id).addEventListener('click',()=>document.querySelector('#home-guide-dialog').close());
document.querySelector('#home-guide-share').addEventListener('click',shareHomeGuide);
document.querySelector('#home-guide-dialog').addEventListener('click',e=>{if(e.target===e.currentTarget)e.currentTarget.close()});
function showWelcome(){
  const d=document.querySelector('#welcome-dialog'),steps=document.querySelector('#welcome-steps'),intro=document.querySelector('#welcome-intro');
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const standalone=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
  const android=/Android/.test(navigator.userAgent);
  const needsSafari=ios&&!standalone&&!isLikelySafari();
  const safariLink=document.querySelector('#welcome-safari'),done=document.querySelector('#welcome-done');
  safariLink.hidden=!needsSafari;safariLink.href=needsSafari?safariCookbookURL():'#';
  steps.hidden=needsSafari;document.querySelector('#welcome-help').hidden=!ios||standalone||needsSafari;done.textContent=needsSafari?'Not now':'Done';
  done.classList.toggle('welcome-secondary',needsSafari);
  const icons={
    share:'<path d="M12 15V2m-4 4 4-4 4 4M8 8H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-3"/>',
    plus:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 7v10M7 12h10"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    menu:'<circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/>',
    star:'<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4L3 9.7l6.4-.9z"/>'
  };
  intro.textContent=standalone?'Your cookbook is ready to use.':needsSafari?'Open Safari to save your cookbook.':ios?'To keep the cookbook on your Home Screen:':android?'Save it to your home screen:':'Save it to your bookmarks:';
  const osMatch=navigator.userAgent.match(/(?:iPhone OS|CPU OS) (\d+)[_.]/);
  const olderIOS=osMatch&&Number(osMatch[1])<26;
  icons.more='<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>';
  const instructions=standalone?[['You’re all set!']]:ios?[...(olderIOS?[]:[['In Safari, tap the three dots ','more',' if shown.']]),['Tap Share ','share','.'],['Scroll down and tap Add to Home Screen (under View More if needed).'],['Tap Add.']]:android?[['Tap the browser menu ','menu','.'],['Tap Add to Home screen or Install app.'],['Tap Add.']]:[['Open your bookmarks menu ','star','.'],['Add Family Cookbook.']];
  steps.replaceChildren(...instructions.map(([before,icon,after])=>{const li=document.createElement('li');li.append(document.createTextNode(before));if(icon){const graphic=document.createElement('span');graphic.className='welcome-inline-icon';graphic.setAttribute('aria-hidden','true');graphic.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[icon]+'</svg>';li.append(graphic,document.createTextNode(after||''));}return li;}));
  if(!d.open){d.showModal();showPanelScrollHint(d);}
}
function importCookbookPreferences(){
  const url=new URL(location.href);if(url.searchParams.get('from')!=='classic')return false;
  try{const face=url.searchParams.get('face'),theme=url.searchParams.get('theme');if(['minimal','classic','playful','elegant','readable'].includes(face)&&!localStorage.getItem('cookbook-face'))localStorage.setItem('cookbook-face',face);if(['light','dark'].includes(theme)&&!localStorage.getItem('cookbook-theme'))localStorage.setItem('cookbook-theme',theme);}catch{}
  safariHandoffDone=url.searchParams.get('safari')==='1';url.searchParams.delete('from');url.searchParams.delete('face');url.searchParams.delete('theme');url.searchParams.delete('safari');history.replaceState(null,'',url.pathname+url.search+url.hash);
  try{return safariHandoffDone||!localStorage.getItem('cookbook-welcome-seen');}catch{return true;}
}
document.querySelector('#welcome-done').addEventListener('click',()=>{try{localStorage.setItem('cookbook-welcome-seen','1');}catch{}document.querySelector('#welcome-dialog').close();});
document.querySelector('#save-cookbook').addEventListener('click',showWelcome);
async function init(){const welcome=importCookbookPreferences();setAppearance();await refreshSettings();try{syncEditorMode((await api("session")).user);refreshEditorNotice()}catch{}await loadCatalog();let slug="";try{slug=decodeURIComponent(location.hash.slice(1));}catch{}if(slug){const aliases={"bread-pudding-127":"bread-pudding","creme-de-menthe-brownies-117":"creme-de-menthe-brownies","stromboli-245":"stromboli"};openRecipe(state.recipes.find(r=>r.slug===(Object.hasOwn(aliases,slug)?aliases[slug]:slug)));}if(welcome){showWelcome();trySafariHandoff();}}
init();
recordPageOpen();

// Pull to refresh the catalog at the top of the page. Never intercept a dialog or form.
function installPullToRefresh(){
  // In ordinary browser tabs, leave refresh and rubber-band behavior to the browser.
  if(!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches)return;
  const hint=document.getElementById('pull-refresh');
  if(!hint)return;
  const label=hint.querySelector('span'),threshold=180;
  let gesture=null,reloading=false;
  const modalOpen=()=>!!document.querySelector('dialog[open]');
  const atTop=()=>window.scrollY<=1;
  function reset(){
    gesture=null;hint.hidden=true;hint.classList.remove('ready','refreshing');
  }
  function nestedScroller(target){
    for(let el=target;el&&el!==document.body&&el!==document.documentElement;el=el.parentElement){
      if(el.scrollHeight>el.clientHeight+2&&/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY))return true;
    }
    return false;
  }
  document.addEventListener('touchstart',event=>{
    if(reloading)return;
    reset();
    if(event.touches.length!==1||!atTop()||modalOpen()||event.target.closest?.('dialog,input,textarea,select,[contenteditable]')||nestedScroller(event.target))return;
    const t=event.touches[0];
    gesture={id:t.identifier,x:t.clientX,y:t.clientY,active:false,ready:false};
  },{passive:true});
  document.addEventListener('touchmove',event=>{
    if(!gesture||reloading)return;
    if(event.touches.length!==1||modalOpen()||!atTop()){reset();return;}
    const t=event.touches[0];
    if(t.identifier!==gesture.id){reset();return;}
    const dy=t.clientY-gesture.y,dx=Math.abs(t.clientX-gesture.x);
    if(!gesture.active){
      if(dy<-8||dx>12&&dx>=Math.abs(dy)){reset();return;}
      if(dy<12||dy<dx*1.3)return;
      gesture.active=true;
    }
    // Observe the pull without preventing the native rubber-band motion.
    gesture.ready=dy>=threshold;
    hint.hidden=dy<12;
    hint.classList.toggle('ready',gesture.ready);
    label.textContent=gesture.ready?'Release to refresh':'Pull to refresh';
    hint.style.setProperty('--pull-distance',Math.min(60,Math.max(0,dy*.55))+'px');
  },{passive:true});
  document.addEventListener('touchend',event=>{
    if(!gesture||reloading)return;
    const ended=Array.from(event.changedTouches).some(t=>t.identifier===gesture.id);
    if(!ended||event.touches.length||!gesture.ready||modalOpen()||!atTop()){reset();return;}
    gesture=null;reloading=true;hint.hidden=false;hint.classList.add('refreshing');
    label.textContent='Refreshing…';
    // Let the native spring settle before replacing the page.
    setTimeout(()=>{if(!modalOpen())location.reload();else{reloading=false;reset();}},260);
  },{passive:true});
  document.addEventListener('touchcancel',()=>{if(!reloading)reset();},{passive:true});
  window.addEventListener('pageshow',()=>{reloading=false;reset();});
}
installPullToRefresh();
