const ui={
  search:document.querySelector("#search-input"),clearSearch:document.querySelector("#clear-search"),
  categories:document.querySelector("#categories"),contributors:document.querySelector("#contributors"),
  grid:document.querySelector("#recipe-grid"),
  empty:document.querySelector("#empty"),count:document.querySelector("#count"),mobileClearFilters:document.querySelector("#mobile-clear-filters"),
  title:document.querySelector("#result-title"),context:document.querySelector("#result-context"),
  dialog:document.querySelector("#recipe-dialog"),detail:document.querySelector("#recipe-detail"),
  face:document.querySelector("#face-select"),dark:document.querySelector("#dark-mode"),
  addDialog:document.querySelector("#add-dialog"),recent:document.querySelector("#recent-additions"),recentList:document.querySelector("#recent-list"),
  devDialog:document.querySelector("#dev-dialog"),devSearch:document.querySelector("#dev-search"),devList:document.querySelector("#dev-list"),
  submissionToast:document.querySelector("#submission-toast")
};
const state={recipes:[],query:"",category:"",contributor:""};
const repository="https://github.com/hyperlimn/Spencer.Family.Cookbook";
const liveCookbook="https://cookbook.spencer-family-cookbook.workers.dev";
function updatedCookbookURL(){const u=new URL(liveCookbook);u.searchParams.set('from','classic');try{u.searchParams.set('face',localStorage.getItem('cookbook-face')||'minimal');u.searchParams.set('theme',localStorage.getItem('cookbook-theme')||'light');}catch{}u.hash=location.hash;return u.href;}
let stayInBackup=new URLSearchParams(location.search).get('backup')==='1';
function showBackup(){document.querySelector('#update-title').textContent='Cookbook backup edition';document.querySelector('#update-description').textContent='Browse saved recipes here. To add or change a recipe, open the updated cookbook.';document.querySelector('#stay-backup').hidden=true;document.querySelector('#update-link').href=updatedCookbookURL();}
document.querySelector('#stay-backup').addEventListener('click',()=>{stayInBackup=true;const u=new URL(location.href);u.searchParams.set('backup','1');history.replaceState(null,'',u.href);showBackup();});
document.querySelector('#update-link').addEventListener('click',e=>{e.currentTarget.href=updatedCookbookURL();});
async function checkUpdatedCookbook(){if(stayInBackup){showBackup();return;}const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),2500);try{const r=await fetch(liveCookbook+'/api/transition-health',{signal:controller.signal,credentials:'omit',cache:'no-store'});if(r.ok&&(await r.json()).ok&&!stayInBackup){location.replace(updatedCookbookURL());return;}}catch{}finally{clearTimeout(timer);}showBackup();}

const escapeHtml=value=>String(value??"").replace(/[&<>'"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[char]));
const normalize=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const countBy=key=>state.recipes.reduce((result,recipe)=>{const value=recipe[key];if(value)result[value]=(result[value]||0)+1;return result},{});

function setAppearance(){
  const savedFace=localStorage.getItem("cookbook-face")||"minimal";
  const savedTheme=localStorage.getItem("cookbook-theme")||"light";
  document.documentElement.dataset.face=savedFace;document.documentElement.dataset.theme=savedTheme;
  ui.face.value=savedFace;ui.dark.checked=savedTheme==="dark";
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

function appendRecipeAlternative(recipe){
  const a=recipe.alternative;
  if(!a||!Array.isArray(a.ingredients)||!a.ingredients.length||!Array.isArray(a.directions)||!a.directions.length)return;
  const d=document.createElement("details");d.className="recipe-alternative";
  d.innerHTML='<summary>Alternative version</summary><div class="alternative-content"><h2 class="alternative-title">'+escapeHtml(a.title||"Modified recipe")+'</h2>'+(a.contributor?'<p class="detail-by">Contributed by '+escapeHtml(a.contributor)+'</p>':'')+'<div class="detail-grid"><section><h2>Ingredients</h2><ul class="ingredients">'+a.ingredients.map(x=>'<li>'+escapeHtml(x)+'</li>').join("")+'</ul></section><section class="directions"><h2>Directions</h2>'+a.directions.map(x=>'<p>'+escapeHtml(x)+'</p>').join("")+'</section></div>'+(a.yield?'<p>Yield: '+escapeHtml(a.yield)+'</p>':'')+(a.notes?'<p>Family note: '+escapeHtml(a.notes)+'</p>':'')+'</div>';
  ui.detail.append(d);
}
function openRecipe(recipe){
  if(!recipe)return;
  const firstPage=recipe.source_pages?.[0];const sourceLink=firstPage?`<a href="cookbook-reading-order.pdf#page=${firstPage+2}" target="_blank">Original page${recipe.source_pages.length>1?"s":""} ${recipe.source_pages.join(", ")}</a>`:"";
  ui.detail.innerHTML=`<button type="button" class="close" aria-label="Close recipe">×</button><span class="detail-category">${escapeHtml(recipe.category)}</span><h1 class="detail-title">${escapeHtml(recipe.title)}</h1><p class="detail-by">${recipe.contributor?`Contributed by ${escapeHtml(recipe.contributor)}`:"From the family collection"}</p><div class="detail-grid"><section><h2>Ingredients</h2><ul class="ingredients">${recipe.ingredients.length?recipe.ingredients.map(item=>`<li>${escapeHtml(item)}</li>`).join(""):'<li>See original page</li>'}</ul></section><section class="directions"><h2>Directions</h2>${recipe.directions.map(step=>`<p>${escapeHtml(step)}</p>`).join("")}</section></div><div class="source-note">${sourceLink}<button type="button" class="expand-recipe">Full screen</button></div>`;
  for(const [label,value] of [["Servings",recipe.yield],["Family note",recipe.notes]])if(value){const p=document.createElement("p");p.textContent=label+": "+value;ui.detail.querySelector(".source-note").before(p);}
  appendRecipeAlternative(recipe);openScrollableRecipePanel(ui.dialog);history.replaceState(null,"",`#${recipe.slug}`);ui.detail.querySelector(".close").addEventListener("click",closeRecipe);ui.detail.querySelector(".expand-recipe").addEventListener("click",toggleRecipeSize);
}
function toggleRecipeSize(){const expanded=ui.dialog.classList.toggle("expanded");ui.detail.querySelector(".expand-recipe").textContent=expanded?"Exit full screen":"Full screen";ui.dialog.scrollTop=0}
function closeRecipe(){ui.dialog.classList.remove("expanded");ui.dialog.close();history.replaceState(null,"",location.pathname+location.search)}
function reset(){state.query=state.category=state.contributor="";ui.search.value="";render()}
function repositoryPath(file){return file.split("/").map(encodeURIComponent).join("/")}
function renderDevList(){
  const query=normalize(ui.devSearch.value).trim();const recipes=state.recipes.filter(recipe=>!query||normalize(`${recipe.title} ${recipe.contributor||""}`).includes(query)).slice(0,100);
  ui.devList.innerHTML=recipes.map(recipe=>`<div class="dev-row"><span><strong>${escapeHtml(recipe.title)}</strong><small>${escapeHtml(recipe.contributor||recipe.category)}</small></span><span class="dev-actions"><a href="${repository}/edit/main/${repositoryPath(recipe.file)}" target="_blank">Edit</a>${recipe.date_added?`<a class="delete" href="${repository}/delete/main/${repositoryPath(recipe.file)}" target="_blank">Delete</a>`:""}</span></div>`).join("");
}
function openDevMenu(){document.querySelector("#dev-trigger").classList.remove("unlocking");ui.devSearch.value="";renderDevList();ui.devDialog.showModal()}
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
ui.face.addEventListener("change",event=>{document.documentElement.dataset.face=event.currentTarget.value;localStorage.setItem("cookbook-face",event.currentTarget.value)});
ui.dark.addEventListener("change",event=>{const theme=event.currentTarget.checked?"dark":"light";document.documentElement.dataset.theme=theme;localStorage.setItem("cookbook-theme",theme)});
document.addEventListener("click",event=>{const category=event.target.closest("[data-category]");const contributor=event.target.closest("[data-contributor]");const card=event.target.closest("[data-recipe]");if(category){state.category=state.category===category.dataset.category?"":category.dataset.category;render()}if(contributor){state.contributor=state.contributor===contributor.dataset.contributor?"":contributor.dataset.contributor;render()}if((category||contributor)&&mobileQuery.matches&&document.querySelector("#mobile-menu-dialog").open)document.querySelector("#mobile-menu-dialog").close();if(card)openRecipe(state.recipes.find(recipe=>recipe.slug===card.dataset.recipe))});
const surprise=()=>openRecipe(state.recipes[Math.floor(Math.random()*state.recipes.length)]);
document.querySelector("#surprise").addEventListener("click",surprise);
document.querySelector("#add-recipe").addEventListener("click",()=>location.assign(updatedCookbookURL()));
document.querySelector("#close-add").addEventListener("click",()=>ui.addDialog.close());
ui.addDialog.addEventListener("click",event=>{if(event.target===ui.addDialog)ui.addDialog.close()});
document.querySelector("#close-dev").addEventListener("click",()=>ui.devDialog.close());ui.devDialog.addEventListener("click",event=>{if(event.target===ui.devDialog)ui.devDialog.close()});ui.devSearch.addEventListener("input",renderDevList);
document.querySelector("#mobile-menu-button").addEventListener("click",()=>document.querySelector("#mobile-menu-dialog").showModal());document.querySelector("#close-mobile-menu").addEventListener("click",()=>document.querySelector("#mobile-menu-dialog").close());document.querySelector("#mobile-surprise").addEventListener("click",surprise);mobileQuery.addEventListener("change",syncMobileLayout);syncMobileLayout();
document.querySelector("#recipe-form").addEventListener("submit",event=>{event.preventDefault();location.assign(updatedCookbookURL());});
ui.dialog.addEventListener("click",event=>{if(event.target===ui.dialog)closeRecipe()});
document.addEventListener("keydown",event=>{if(event.key==="/"&&!/input|textarea|select/i.test(event.target.tagName)){event.preventDefault();ui.search.focus()}});

function validateCatalog(data){if(!data||!Array.isArray(data.recipes)||!data.recipes.length||!Array.isArray(data.contributors))throw Error("Invalid recipe catalog");const slugs=new Set();for(const recipe of data.recipes){if(!recipe||typeof recipe.slug!=="string"||!/^[a-z0-9][a-z0-9-]*$/.test(recipe.slug)||slugs.has(recipe.slug)||typeof recipe.title!=="string"||!recipe.title.trim()||typeof recipe.category!=="string"||!(recipe.contributor==null||typeof recipe.contributor==="string")||!["ingredients","directions"].every(k=>Array.isArray(recipe[k])&&recipe[k].every(x=>typeof x==="string")))throw Error("Invalid recipe record");slugs.add(recipe.slug);}const contributors=[...new Set(data.recipes.map(r=>r.contributor).filter(Boolean))].sort();if(data.contributors.some(x=>typeof x!=="string")||JSON.stringify([...data.contributors].sort())!==JSON.stringify(contributors))throw Error("Invalid contributor index");return data;}
async function readBackupCatalog(fetcher=fetch){for(const path of ["data/live-recipes.json","data/recipes.json"]){try{const response=await fetcher(path,{cache:"no-store"});if(!response.ok)throw Error("Catalog "+response.status);return validateCatalog(await response.json());}catch(error){}}throw Error("No usable catalog available");}
async function init(){
  setAppearance();document.querySelector("#update-link").href=updatedCookbookURL();checkUpdatedCookbook();
  try{
    const data=await readBackupCatalog();state.recipes=data.recipes.map(recipe=>({...recipe,searchText:normalize([recipe.title,recipe.contributor,recipe.category,...recipe.ingredients,...recipe.directions].join(" "))}));
    document.querySelector("#collection-stats").textContent=`${state.recipes.length} recipes · ${data.contributors.length} contributors`;
    if(data.synced_at){const date=new Date(data.synced_at);document.querySelector("#collection-stats").textContent+=` · Backup: ${date.toLocaleDateString()}`;}
    renderFilters();render();let slug="";try{slug=decodeURIComponent(location.hash.slice(1));}catch{}const aliases={"bread-pudding-127":"bread-pudding","creme-de-menthe-brownies-117":"creme-de-menthe-brownies","stromboli-245":"stromboli"};if(slug)openRecipe(state.recipes.find(recipe=>recipe.slug===(Object.hasOwn(aliases,slug)?aliases[slug]:slug)));
  }catch(error){ui.count.textContent="Unavailable";ui.grid.innerHTML=`<p class="load-error">The recipe catalog could not be loaded. Please refresh the page.</p>`;console.error(error)}
}
init();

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
