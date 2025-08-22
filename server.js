// Daily Dost Pro server
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

// In-memory stores
let tasks = []; // {id,title,notes,dueISO,repeat,completed,priority,category}
let nextTaskId = 1;
let emails = [];
let chatHistory = [];

// Helpers
const categories = ['Personal','Work','Study','Health','Finance','Other'];
function classifyEmail({from='',subject='',body=''}){
  const t=(from+' '+subject+' '+body).toLowerCase();
  if(/invoice|payment|bank|transaction|receipt/.test(t)) return 'Finance';
  if(/sale|discount|offer|promo|deal/.test(t)) return 'Promotions';
  if(/meeting|client|deadline|project|jira|standup/.test(t)) return 'Work';
  if(/mom|dad|friend|family|party|dinner/.test(t)) return 'Personal';
  if(/urgent|asap|action required|security|password/.test(t)) return 'Important';
  return 'Other';
}
function naturalParse(s){
  // very small parser for "tomorrow 9am", "in 20 minutes", "2025-08-23 18:00"
  const now = new Date();
  s = String(s).toLowerCase();
  const inM = /in\s+(\d+)\s+min/.exec(s);
  if(inM){ const d=new Date(now.getTime()+Number(inM[1])*60000); return d.toISOString(); }
  const inH = /in\s+(\d+)\s+hour/.exec(s);
  if(inH){ const d=new Date(now.getTime()+Number(inH[1])*3600000); return d.toISOString(); }
  const tm = /tomorrow(?:\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/.exec(s);
  if(tm){
    const d=new Date(now); d.setDate(d.getDate()+1);
    let h = tm[1]?Number(tm[1]):9; let m=tm[2]?Number(tm[2]):0; const ap=tm[3];
    if(ap){ if(ap==='pm' && h<12) h+=12; if(ap==='am' && h===12) h=0; }
    d.setHours(h,m,0,0); return d.toISOString();
  }
  const at = /(?:today|at)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/.exec(s);
  if(at){
    const d=new Date(now);
    let h=Number(at[1]); let m=at[2]?Number(at[2]):0; const ap=at[3];
    if(ap){ if(ap==='pm' && h<12) h+=12; if(ap==='am' && h===12) h=0; }
    d.setHours(h,m,0,0); return d.toISOString();
  }
  const iso = /(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/.exec(s);
  if(iso){ return new Date(iso[1]+'T'+iso[2]).toISOString(); }
  return null;
}

// Health
app.get('/api/health', (_req,res)=>res.json({ok:true,time:new Date().toISOString()}));

// Tasks CRUD + search/filter
app.get('/api/tasks', (req,res)=>{
  const { q, status, category } = req.query;
  let data = tasks.slice();
  if (q) data = data.filter(t => (t.title+' '+(t.notes||'')).toLowerCase().includes(String(q).toLowerCase()));
  if (status==='open') data = data.filter(t => !t.completed);
  if (status==='done') data = data.filter(t => t.completed);
  if (category) data = data.filter(t => t.category===category);
  res.json(data);
});
app.post('/api/tasks', (req,res)=>{
  const { title, notes='', dueISO=null, repeat='none', priority='normal', category='Other' } = req.body||{};
  if(!title) return res.status(400).json({error:'title required'});
  const task = { id: nextTaskId++, title, notes, dueISO, repeat, completed:false, createdAt:new Date().toISOString(), priority, category };
  tasks.push(task);
  res.status(201).json(task);
});
app.put('/api/tasks/:id', (req,res)=>{
  const id = Number(req.params.id);
  const t = tasks.find(x=>x.id===id);
  if(!t) return res.status(404).json({error:'not found'});
  Object.assign(t, req.body||{});
  res.json(t);
});
app.delete('/api/tasks/:id', (req,res)=>{
  const id = Number(req.params.id);
  tasks = tasks.filter(x=>x.id!==id);
  res.json({ok:true});
});

// Chatbot with intents
app.post('/api/chat', (req,res)=>{
  const raw = String((req.body||{}).message||'').trim();
  const msg = raw.toLowerCase();
  if(!raw) return res.json({reply:"Say something 😊"});
  chatHistory.push({role:'user',content:raw,ts:Date.now()});

  // intents
  const help = "I can add/list/complete/delete tasks, set reminders like 'remind me to drink water in 20 minutes', schedule 'tomorrow 9am', set categories and priority, and classify demo emails.";
  if(/\bhelp\b/.test(msg) || /what can you do/.test(msg)) return res.json({reply:help, suggestions:['add pay bills at 2025-08-23 18:00','list','complete 1','add gym tomorrow 7am repeat daily']});

  if(/^list\b/.test(msg)){
    if(!tasks.length) return res.json({reply:"No tasks yet. Try 'add buy milk tomorrow 6pm'."});
    const lines = tasks.map(t=>`#${t.id} ${t.completed?'✅':'🟡'} ${t.title}${t.category?` [${t.category}]`:''}${t.priority!=='normal'?` (${t.priority})`:''}${t.dueISO?` ⏰ ${t.dueISO}`:''}${t.repeat!=='none'?` 🔁 ${t.repeat}`:''}`);
    return res.json({reply:"Your tasks:\n"+lines.join('\n')});
  }

  if(/^complete\s+(\d+)/.test(msg)){
    const id = Number(msg.match(/^complete\s+(\d+)/)[1]);
    const t = tasks.find(x=>x.id===id);
    if(!t) return res.json({reply:`Task #${id} not found.`});
    t.completed = true;
    return res.json({reply:`Marked #${id} complete ✅`});
  }

  if(/^delete\s+(\d+)/.test(msg)){
    const id = Number(msg.match(/^delete\s+(\d+)/)[1]);
    const before = tasks.length;
    tasks = tasks.filter(x=>x.id!==id);
    return res.json({reply: tasks.length<before ? `Deleted #${id} 🗑️` : `Task #${id} not found.`});
  }

  // add/schedule/remind
  if(/^(add|schedule|remind me to)\b/.test(msg)){
    let text = raw.replace(/^(add|schedule|remind me to)\s+/i,'');
    // category e.g. [Work], priority: high
    let category='Other';
    const cat = /\[(Personal|Work|Study|Health|Finance|Other)\]/i.exec(text);
    if(cat){ category = cat[1][0].toUpperCase()+cat[1].slice(1).toLowerCase(); text = text.replace(cat[0],'').trim(); }
    let priority='normal';
    const pr = /priority\s+(\w+)/i.exec(text);
    if(pr){ priority = pr[1].toLowerCase(); text = text.replace(pr[0],'').trim(); }

    let repeat='none';
    const rep = /\brepeat\s+(daily|weekly)\b/i.exec(text); if(rep){ repeat=rep[1].toLowerCase(); text=text.replace(rep[0],'').trim(); }
    let dueISO = null;
    const atIdx = text.toLowerCase().lastIndexOf(' at ');
    let title=text;
    if(atIdx>-1){
      title=text.slice(0,atIdx).trim();
      const tstr=text.slice(atIdx+4).trim();
      dueISO = naturalParse(tstr) || null;
    } else {
      const nat = naturalParse(text);
      if(nat){ dueISO = nat; title = text.replace(/tomorrow.*|in \d+ (?:min|hour)s?.*|today.*|at .*/i,'').trim(); }
    }
    if(!title) return res.json({reply:'Please include a task title.'});
    const task = { id: nextTaskId++, title, notes:'', dueISO, repeat, completed:false, createdAt:new Date().toISOString(), priority, category };
    tasks.push(task);
    return res.json({reply:`Added #${task.id}: "${title}"${dueISO?` ⏰ ${dueISO}`:''}${repeat!=='none'?` 🔁 ${repeat}`:''} [${category}] (${priority})`});
  }

  // fallback
  return res.json({reply:"Not sure yet—but I'm learning! Type 'help' for ideas."});
});

// Email demo endpoints
app.get('/api/emails', (_req,res)=>res.json(emails));
app.post('/api/emails', (req,res)=>{
  const { from='', subject='', body='' } = req.body||{};
  const label = classifyEmail({from,subject,body});
  const email = { id: emails.length+1, from, subject, body, label, receivedAt:new Date().toISOString() };
  emails.unshift(email);
  res.status(201).json(email);
});

// Serve static
app.use(express.static(__dirname));
app.get('*', (_req,res)=>res.sendFile(path.join(__dirname,'index.html')));

// Start with port fallback
const DEFAULT = 3000;
const srv = app.listen(DEFAULT, ()=>console.log(`🚀 Daily Dost Pro at http://localhost:${DEFAULT}`));
srv.on('error', (e)=>{
  if(e.code==='EADDRINUSE'){
    const alt = DEFAULT+1;
    app.listen(alt, ()=>console.log(`ℹ️ Port busy. Running on http://localhost:${alt}`));
  } else { console.error(e); }
});