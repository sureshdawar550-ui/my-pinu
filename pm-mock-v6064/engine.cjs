'use strict';
const crypto=require('node:crypto');
const {profiles,canonical}=require('./profiles.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]+/gu,'');
const fail=(status,code)=>{throw Object.assign(new Error(code),{status,code});};
function profile(exam){if(typeof exam!=='string'||!Object.hasOwn(profiles,exam))fail(400,'unsupported_exam');return profiles[exam];}
function plan(p){const out=[];for(const [n,cats] of p.groups)for(let left=n;left>0;left-=10)out.push({n:Math.min(10,left),cats});return out;}
function validText(s,max){return typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[<>\uFFFD]/.test(s);}
function cleanRows(raw,step){
 if(!Array.isArray(raw)||raw.length!==step.n)fail(422,'wrong_question_count');
 const seen=new Set();
 return raw.map(q=>{
  if(!q||!step.cats.includes(q.cat)||!validText(q.q,350)||!validText(q.expl,450)||!['easy','medium','hard'].includes(q.difficulty)||!Array.isArray(q.options)||q.options.length!==4||!q.options.every(x=>validText(x,180))||new Set(q.options.map(norm)).size!==4||!Number.isInteger(q.answer)||q.answer<0||q.answer>3)fail(422,'invalid_question');
  const key=hash(norm(q.q));if(seen.has(key))fail(422,'duplicate_question');seen.add(key);
  return {cat:q.cat,q:q.q.trim(),options:q.options.map(x=>x.trim()),answer:q.answer,expl:q.expl.trim(),difficulty:q.difficulty,key};
 });
}
function cleanFull(raw,p){
 if(!Array.isArray(raw)||raw.length!==p.n)fail(422,'wrong_question_count');
 let offset=0;const out=plan(p).flatMap(step=>{const v=cleanRows(raw.slice(offset,offset+step.n),step);offset+=step.n;return v;});
 if(new Set(out.map(q=>q.key)).size!==out.length)fail(422,'duplicate_question');
 return out;
}
function shuffle(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function finalize(raw,p,exam,slot){
 // Balanced A/B/C/D (counts differ by at most 1); randomly assign positions.
 const positions=shuffle(raw.map((_,i)=>i%4));
 return shuffle(raw.map((q,i)=>{
  const answer=q.options[q.answer],wrong=shuffle(q.options.filter((_,j)=>j!==q.answer)),target=positions[i];wrong.splice(target,0,answer);
  return {id:'cloud-'+hash(canonical(exam)).slice(0,12)+'-'+slot+'-'+i,cat:q.cat,q:q.q,options:wrong,answer:target,expl:q.expl,difficulty:q.difficulty};
 }));
}
function publicRows(qs){return qs.map(({id,cat,q,options})=>({id,cat,q,options}));}
function grade(qs,answers,p){
 if(!Array.isArray(answers)||answers.length!==qs.length||answers.some(a=>a!==null&&(!Number.isInteger(a)||a<0||a>3)))fail(400,'invalid_answers');
 let correct=0,wrong=0,skip=0;for(let i=0;i<qs.length;i++){if(answers[i]===null)skip++;else if(answers[i]===qs[i].answer)correct++;else wrong++;}
 return {correct,wrong,skip,score:Math.round((correct*p.points-wrong*p.pen)*100)/100};
}
function allowedSlot(requested,completed,published){if(requested!==completed+1)fail(409,'test_locked');if(requested>published)fail(409,'review_pending');}
const day=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
async function generate(exam,step,exclude){
 const key=process.env.GEMINI_API_KEY,model=(process.env.GEMINI_MODEL||'gemini-3.1-flash-lite').replace(/^models\//,'');
 if(!key||!/^gemini-[a-z0-9.-]+$/.test(model))fail(503,'gemini_config');
 const schema={type:'array',minItems:step.n,maxItems:step.n,items:{type:'object',properties:{cat:{type:'string',enum:step.cats},q:{type:'string'},options:{type:'array',items:{type:'string'},minItems:4,maxItems:4},answer:{type:'integer',minimum:0,maximum:3},expl:{type:'string'},difficulty:{type:'string',enum:['easy','medium','hard']}},required:['cat','q','options','answer','expl','difficulty']}};
 const prompt='Write '+step.n+' ORIGINAL competition practice MCQs in clear Hindi (English grammar questions in English). Exam: '+exam+'. Allowed subject codes: '+step.cats.join(', ')+'. Mix conceptual and application questions, easy/medium/hard. Exactly four distinct options, one unambiguous correct zero-based answer, concise explanation, independently solvable. No current affairs, changing statistics, official-paper claims, images, invented sources, or multiple correct choices. Do not repeat the following questions or paraphrase them: '+JSON.stringify(exclude);
 let r;try{r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',redirect:'error',signal:AbortSignal.timeout(65000),headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema,maxOutputTokens:8192,temperature:.4}})});}catch{fail(502,'gemini_unavailable');}
 if(!r.ok)fail(502,'gemini_http_'+r.status);
 let result;try{const j=await r.json(),c=j.candidates?.[0];if(c?.finishReason!=='STOP')throw Error('incomplete');result=JSON.parse(c.content.parts.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join(''));}catch{fail(502,'gemini_invalid_json');}
 return cleanRows(result,step);
}
module.exports={hash,profile,plan,cleanRows,cleanFull,finalize,publicRows,grade,allowedSlot,day,generate,fail,canonical};
