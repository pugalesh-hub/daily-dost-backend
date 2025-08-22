const API = location.origin + '/api';
const ding = document.getElementById('ding');
ding.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQgAAAAA/////wAAAP///wAAAP///wAAAP///wAAAP7+/v7+/v7+/////w==';

// Tabs
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(x=>x.classList.remove('active'));
  b.classList.add('active');
  document.getElementById('tab-'+b.dataset.tab).classList.add('active');
});

// Voice reminders
let voiceOn = false; const voiceToggle = document.getElementById('voiceToggle');
voiceToggle.onchange = ()=> voiceOn = voiceToggle.checked;

// Voice input
document.getElementById('micBtn').onclick = ()=>{
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!R) return alert('Speech recognition not supported in this browser.');
  const r = new R(); r.lang = 'en-US'; r.interimResults = false;
  r.onresult = e => { const text = e.results[0][0].transcript; chatInput.value = text; chatForm.requestSubmit(); };
  r.start();
};

// ===== Tasks =====
const taskList = document.getElementById('taskList');
const title = document.getElementById('title');
const due = document.getElementById('due');
const repeat = document.getElementById('repeat');
const category = document.getElementById('category');
const priority = document.getElementById('priority');
const search = document.getElementById('search');
const status = document.getElementById('status');

const state = { tasks: [], timers:{} };

function msUntil(iso){ const n = new Date(iso).getTime() - Date.now(); return isNaN(n)?null:Math.max(0,n); }
async function loadTasks(){
  const params = new URLSearchParams();
  if(search.value) params.set('q',search.value);
  if(status.value) params.set('status',status.value);
  const res = await fetch(API + '/tasks?' + params.toString());
  state.tasks = await res.json();
  state.tasks.forEach(scheduleReminder);
  renderTasks();
}
function scheduleReminder(t){
  if(state.timers[t.id]){ clearTimeout(state.timers[t.id]); delete state.timers[t.id]; }
  if(!t.dueISO) return;
  const ms = msUntil(t.dueISO); if(ms===null) return;
  state.timers[t.id] = setTimeout(async ()=>{
    try{ ding.currentTime=0; await ding.play(); }catch{}
    if ('Notification' in window && Notification.permission === 'granted'){
      new Notification('Daily Dost ⏰', { body: t.title, tag:'task-'+t.id });
    } else { alert('Reminder: ' + t.title); }
    if(voiceOn){ speechSynthesis.speak(new SpeechSynthesisUtterance('Reminder: '+t.title)); }
    if(t.repeat && t.repeat!=='none'){
      const d = new Date(t.dueISO);
      if(t.repeat==='daily') d.setDate(d.getDate()+1);
      if(t.repeat==='weekly') d.setDate(d.getDate()+7);
      t.dueISO = d.toISOString();
      await fetch(API+'/tasks/'+t.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({dueISO:t.dueISO})});
      scheduleReminder(t); renderTasks();
    }
  }, ms);
}
function renderTasks(){
  taskList.innerHTML = '';
  state.tasks.forEach(t=>{
    const li = document.createElement('li');
    if(t.completed) li.classList.add('done');
    li.innerHTML = `
      <input type="checkbox" ${t.completed?'checked':''} data-id="${t.id}">
      <div>
        <div class="title">${t.title} <span class="badge">${t.category||'Other'}</span> <span class="badge">${t.priority||'normal'}</span></div>
        <div class="meta">${t.dueISO?('⏰ '+new Date(t.dueISO).toLocaleString()+' · '):''}${t.repeat && t.repeat!=='none' ? '🔁 '+t.repeat+' · ' : ''}${t.notes||''}</div>
      </div>
      <div class="actions">
        <button data-act="edit" data-id="${t.id}" class="chip">Edit</button>
        <button data-act="del" data-id="${t.id}" class="chip">Delete</button>
      </div>`;
    taskList.appendChild(li);
  });
}
document.getElementById('taskForm').onsubmit = async (e)=>{
  e.preventDefault();
  const payload = {
    title: title.value.trim(), dueISO: due.value?new Date(due.value).toISOString():null,
    repeat: repeat.value, category: category.value, priority: priority.value
  }; if(!payload.title) return;
  const res = await fetch(API+'/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const created = await res.json(); state.tasks.push(created); scheduleReminder(created); renderTasks(); e.target.reset();
};
taskList.onclick = async (e)=>{
  const id = Number(e.target.getAttribute('data-id')); if(!id) return;
  if(e.target.type==='checkbox'){
    const checked = e.target.checked;
    await fetch(API+'/tasks/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({completed:checked})});
    const t = state.tasks.find(x=>x.id===id); if(t) t.completed = checked; renderTasks(); return;
  }
  const act = e.target.getAttribute('data-act');
  if(act==='del'){ await fetch(API+'/tasks/'+id,{method:'DELETE'}); state.tasks = state.tasks.filter(x=>x.id!==id); renderTasks(); }
  if(act==='edit'){
    const t = state.tasks.find(x=>x.id===id); if(!t) return;
    const nt = prompt('Title', t.title) ?? t.title;
    const np = prompt('Priority (low|normal|high)', t.priority||'normal') || t.priority||'normal';
    const nc = prompt('Category', t.category||'Other') || t.category||'Other';
    await fetch(API+'/tasks/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:nt,priority:np,category:nc})});
    Object.assign(t,{title:nt,priority:np,category:nc}); renderTasks();
  }
};
search.oninput = ()=> loadTasks();
status.onchange = ()=> loadTasks();

// ===== Chat =====
const chat = document.getElementById('chat');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sugs = document.getElementById('sugs');

function pushMsg(text,who='bot'){
  const row = document.createElement('div'); row.className='msg '+(who==='user'?'user':'bot');
  const b = document.createElement('div'); b.className='bubble'; b.textContent=text; row.appendChild(b); chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
}
function typing(show=true){
  if(show){ const el=document.createElement('div'); el.className='msg bot'; el.innerHTML='<div class="bubble typing">Daily Dost is typing…</div>'; el.id='t-ind'; chat.appendChild(el); }
  else { const el=document.getElementById('t-ind'); if(el) el.remove(); }
  chat.scrollTop = chat.scrollHeight;
}
function showSugs(items=[]){
  sugs.innerHTML=''; items.forEach(t=>{ const b=document.createElement('button'); b.className='chip'; b.textContent=t; b.onclick=()=>{ chatInput.value=t; chatForm.requestSubmit(); }; sugs.appendChild(b); });
}
pushMsg("Hello! I'm Daily Dost Pro. Type 'help' to see options.");

chatForm.onsubmit = async (e)=>{
  e.preventDefault();
  const text = chatInput.value.trim(); if(!text) return;
  pushMsg(text,'user'); chatInput.value=''; typing(true);
  try{
    const res = await fetch(API+'/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text})});
    const data = await res.json(); typing(false);
    pushMsg(data.reply||'Ok.'); showSugs(data.suggestions||[]);
    if(/^Added #/i.test(data.reply||'')) loadTasks();
  }catch{ typing(false); pushMsg('Error reaching server. Is it running?'); }
};

// ===== Email sorter demo =====
const emailForm = document.getElementById('emailForm');
const emailFilters = document.getElementById('emailFilters');
const emailList = document.getElementById('emailList');
const emailLabels = ['All','Work','Personal','Promotions','Finance','Important','Other'];
function renderFilters(sel='All'){
  emailFilters.innerHTML=''; emailLabels.forEach(l=>{ const b=document.createElement('button'); b.className='chip'+(sel===l?' sel':''); b.textContent=l; b.onclick=()=>{ renderFilters(l); renderEmails(l); }; emailFilters.appendChild(b); });
}
function renderEmails(filter='All'){
  emailList.innerHTML='';
  fetch(API+'/emails').then(r=>r.json()).then(arr=>{
    arr.filter(e=>filter==='All'||e.label===filter).forEach(e=>{
      const li=document.createElement('li'); li.innerHTML=`<div class="title">${e.subject||'(no subject)'} <span class="badge">${e.label}</span></div><div class="meta">${e.from}</div>`; emailList.appendChild(li);
    });
  });
}
emailForm.onsubmit = async (e)=>{
  e.preventDefault();
  const from = document.getElementById('from').value.trim();
  const subject = document.getElementById('subject').value.trim();
  const body = document.getElementById('body').value.trim();
  await fetch(API+'/emails',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from,subject,body})});
  renderEmails(document.querySelector('.chip.sel')?.textContent||'All'); emailForm.reset();
};

// ===== Focus timer =====
const disp = document.getElementById('timerDisplay');
const startBtn = document.getElementById('startPom');
const breakBtn = document.getElementById('breakPom');
const resetBtn = document.getElementById('resetPom');
let timer=null, remain=25*60;
function tick(){ if(remain<=0){ clearInterval(timer); try{ding.currentTime=0; ding.play()}catch{}; if(voiceOn) speechSynthesis.speak(new SpeechSynthesisUtterance('Time up!')); return; } remain--; const m=String(Math.floor(remain/60)).padStart(2,'0'); const s=String(remain%60).padStart(2,'0'); disp.textContent=`${m}:${s}`; }
startBtn.onclick=()=>{ clearInterval(timer); remain=25*60; disp.textContent='25:00'; timer=setInterval(tick,1000); };
breakBtn.onclick=()=>{ clearInterval(timer); remain=5*60; disp.textContent='05:00'; timer=setInterval(tick,1000); };
resetBtn.onclick=()=>{ clearInterval(timer); remain=25*60; disp.textContent='25:00'; };

// Init
(async ()=>{
  if('Notification' in window && Notification.permission!=='granted'){ try{ await Notification.requestPermission(); }catch{} }
  await loadTasks(); renderFilters('All'); renderEmails('All');
  // preload sample items once
  if(!localStorage.getItem('ddp_loaded')){
    await fetch(API+'/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'Team standup',dueISO:new Date(Date.now()+3600000).toISOString(),repeat:'daily',priority:'high',category:'Work'})});
    await fetch(API+'/emails',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from:'sales@shop.com',subject:'50% OFF Today!',body:'Big deals inside'})});
    localStorage.setItem('ddp_loaded','1');
    loadTasks(); renderEmails('All');
  }
})();