'use strict';
const crypto=require('node:crypto');
const E=require('./engine.cjs');
const {initializeApp,cert,getApps}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const PROJECT='pariksha-mitra-a3a95';
function mount(app) {
 // Opt-in. Missing configuration does not take the existing AI routes offline.
 if(process.env.PM_MOCK_ENABLE!=='true')return false;
 let db,auth;
 try{
  const service=JSON.parse(process.env.PM_FIREBASE_SERVICE_ACCOUNT_JSON||process.env.FIREBASE_SERVICE_ACCOUNT_JSON||'{}');
  if(service.project_id!==PROJECT)throw Error('project mismatch');
  const admin=getApps().find(a=>a.name==='pm-mock-v6064')||initializeApp({credential:cert(service),projectId:PROJECT},'pm-mock-v6064');
  db=getFirestore(admin);auth=getAuth(admin);
 }catch{console.error('PM mock: Firebase configuration unavailable');return false;}
 const base='/api/mock/v6064';
 const root=db.collection('pm_mock_v6064');
 const examKey=x=>E.hash(E.canonical(x));
 const meta=x=>root.doc('exam-'+examKey(x));
 const paper=(x,n)=>meta(x).collection('papers').doc(String(n));
 const draft=(x,n)=>meta(x).collection('drafts').doc(String(n));
 const userRef=uid=>root.doc('user-'+E.hash(uid));
 const resultRef=(uid,x,n)=>userRef(uid).collection('results').doc(examKey(x)+'-'+n);
 const data=s=>s.exists?s.data():{};
 const val=(x,max=10000)=>Number.isSafeInteger(x)&&x>=1&&x<=max;
 const safeExam=req=>{const exam=E.canonical(req.body?.exam);E.profile(exam);return exam;};
 const spec=p=>({n:p.n,minutes:p.minutes,points:p.points,pen:p.pen,ref:p.ref});
 const authUser=async req=>{
  const m=/^Bearer ([A-Za-z0-9._-]{20,8192})$/.exec(req.headers.authorization||'');if(!m)E.fail(401,'login_required');
  let u;try{u=await auth.verifyIdToken(m[1],true);}catch{E.fail(401,'invalid_login');}
  if(u.email_verified!==true||u.firebase?.sign_in_provider==='anonymous')E.fail(403,'verify_email');
  return u.uid;
 };
 const adminOk=req=>{
  const expected=process.env.ADMIN_TEST_TOKEN||'',provided=req.headers['x-admin-token']||'';
  if(typeof provided!=='string'||expected.length<32||provided.length>256||!crypto.timingSafeEqual(Buffer.from(E.hash(provided),'hex'),Buffer.from(E.hash(expected),'hex')))E.fail(401,'unauthorized');
 };
 // Local circuit protection only. Distributed request limits/App Check before public launch.
 const rate=new Map();let lastSweep=0;
 function limit(key,max){const now=Date.now(),window=Math.floor(now/60000);
  if(window!==lastSweep){rate.clear();lastSweep=window;}
  if(!rate.has(key)&&rate.size>=4096)E.fail(429,'busy');
  const n=(rate.get(key)||0)+1;rate.set(key,n);if(n>max)E.fail(429,'rate_limit');
 }
 function route(path,kind,fn){app.post(base+path,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   limit('ip:'+req.ip,120);
   if(!req.is('application/json')||!req.body||typeof req.body!=='object'||Array.isArray(req.body))E.fail(400,'json_required');
   let uid=null;if(kind==='admin'){adminOk(req);limit('admin',30);}else{uid=await authUser(req);limit('uid:'+E.hash(uid),25);}
   res.json({ok:true,...await fn(req,uid)});
  }catch(err){const status=Number.isInteger(err.status)&&err.status>=400&&err.status<=599?err.status:503;res.status(status).json({ok:false,error:status===503?'service_unavailable':typeof err.code==='string'?err.code:'request_failed'});}
 });}
 route('/status','student',async(req,uid)=>{
  const x=safeExam(req),p=E.profile(x),[m,u]=await Promise.all([meta(x).get(),userRef(uid).get()]),state=data(u),completed=state.progress?.[examKey(x)]||0;
  return {exam:x,completed,published:data(m).published||0,active:state.active||null,...spec(p)};
 });
 route('/start','student',async(req,uid)=>{
  const x=safeExam(req),slot=req.body.slot,p=E.profile(x);if(!val(slot))E.fail(400,'invalid_slot');
  return db.runTransaction(async tx=>{
   const ref=userRef(uid),[u,m,b]=await Promise.all([tx.get(ref),tx.get(meta(x)),tx.get(paper(x,slot))]);
   const state=data(u),completed=state.progress?.[examKey(x)]||0,a=state.active;
   E.allowedSlot(slot,completed,data(m).published||0);
   if(!b.exists)E.fail(409,'review_pending');
   if(a&&(a.exam!==x||a.slot!==slot))E.fail(409,'another_test_active');
   const now=Date.now(),test=a||{exam:x,slot,id:crypto.randomUUID(),started:now,end:now+p.minutes*60000};
   if(!a)tx.set(ref,{active:test},{merge:true});
   return {active:test,serverNow:now,qs:E.publicRows(b.data().questions),...spec(p)};
  });
 });
 route('/submit','student',async(req,uid)=>{
  const x=safeExam(req),slot=req.body.slot,id=req.body.id,p=E.profile(x);
  if(!val(slot)||typeof id!=='string'||id.length>64)E.fail(400,'invalid_attempt');
  return db.runTransaction(async tx=>{
   const ref=userRef(uid),rr=resultRef(uid,x,slot),[u,b,r]=await Promise.all([tx.get(ref),tx.get(paper(x,slot)),tx.get(rr)]);
   if(!b.exists)E.fail(409,'review_pending');const qs=b.data().questions;
   if(r.exists){const old=r.data();if(old.id!==id)E.fail(409,'invalid_attempt');return {result:old,qs,...spec(p)};}
   const state=data(u),a=state.active,completed=state.progress?.[examKey(x)]||0;
   if(!a||a.id!==id||a.exam!==x||a.slot!==slot||slot!==completed+1)E.fail(409,'invalid_attempt');
   const now=Date.now(),late=now>a.end+30000;
   // Validate even if late; late submissions score unanswered, no time extension.
   E.grade(qs,req.body.answers,p);
   const answers=late?Array(qs.length).fill(null):req.body.answers,score=E.grade(qs,answers,p);
   const result={id,exam:x,slot,started:a.started,at:now,answers,late,...score};
   tx.create(rr,result);tx.set(ref,{active:null,progress:{...(state.progress||{}),[examKey(x)]:slot}},{merge:true});
   return {result,qs,...spec(p)};
  });
 });
 route('/review','student',async(req,uid)=>{
  const x=safeExam(req),n=req.body.slot,p=E.profile(x);if(!val(n))E.fail(400,'invalid_slot');
  const [r,b]=await Promise.all([resultRef(uid,x,n).get(),paper(x,n).get()]);
  if(!r.exists||!b.exists)E.fail(404,'result_not_found');
  return {result:r.data(),qs:b.data().questions,...spec(p)};
 });
 // Admin-only generation, one bounded batch per request. One shared set per exam/slot.
 route('/admin/generate','admin',async req=>{
  const x=safeExam(req),p=E.profile(x),steps=E.plan(p),lease=crypto.randomUUID(),now=Date.now(),today=E.day();
  const max=Number(process.env.PM_GEMINI_DAILY_CALLS||'12');if(!val(max,100))E.fail(503,'invalid_budget');
  const quota=root.doc('quota-'+today),lock=root.doc('generation-lock');
  const reservation=await db.runTransaction(async tx=>{
   const [m,q,l]=await Promise.all([tx.get(meta(x)),tx.get(quota),tx.get(lock)]);
   const slot=(data(m).published||0)+1,dr=draft(x,slot),d=data(await tx.get(dr)),rows=d.rows||[],step=d.step||0;
   if(step>=steps.length)return {slot,complete:true,rows:rows.length,total:p.n};
   if(data(l).until>now)E.fail(409,'generator_busy');
   if((data(q).count||0)>=max)E.fail(429,'daily_generation_limit');
   tx.set(quota,{count:(data(q).count||0)+1});tx.set(lock,{lease,until:now+100000});
   tx.set(dr,{rows,step,lease,updated:now});
   return {slot,step,rows};
  });
  if(reservation.complete)return reservation;
  const {slot,step,rows}=reservation,dr=draft(x,slot);
  try{
   const latest=[];if(slot>1){const last=await paper(x,slot-1).get();if(last.exists)latest.push(...last.data().questions.map(q=>q.q));}
   const added=await E.generate(x,steps[step],rows.map(q=>q.q).concat(latest).slice(0,400));
   if(added.some(q=>rows.some(r=>r.key===q.key)))E.fail(422,'duplicate_draft');
   const duplicate=await db.getAll(...added.map(q=>meta(x).collection('questionKeys').doc(q.key)));
   if(duplicate.some(s=>s.exists))E.fail(422,'duplicate_previous_test');
   const next=rows.concat(added);
   await db.runTransaction(async tx=>{
    const [d,l]=await Promise.all([tx.get(dr),tx.get(lock)]);
    if(data(d).lease!==lease||data(l).lease!==lease)E.fail(409,'generation_lease_expired');
    tx.set(dr,{rows:next,step:step+1,lease:null,updated:Date.now()});tx.set(lock,{lease:null,until:0});
   });
   return {slot,complete:next.length===p.n,rows:next.length,total:p.n};
  }finally{
   await db.runTransaction(async tx=>{const l=await tx.get(lock);if(data(l).lease===lease)tx.set(lock,{lease:null,until:0});}).catch(()=>{});
  }
 });
 route('/admin/draft','admin',async req=>{
  const x=safeExam(req),m=data(await meta(x).get()),slot=(m.published||0)+1,d=data(await draft(x,slot).get());
  return {exam:x,slot,rows:d.rows||[],total:E.profile(x).n};
 });
 // Reviewer may supply corrected full JSON (or an existing reviewed bank). Never publish automatically.
 route('/admin/publish','admin',async req=>{
  const x=safeExam(req),p=E.profile(x),slot=req.body.slot;
  if(!val(slot)||req.body.confirm!=='REVIEWED_AND_APPROVED')E.fail(400,'approval_required');
  const rows=E.cleanFull(req.body.rows,p);
  const digest=E.hash(JSON.stringify(req.body.rows));if(req.body.digest!==digest)E.fail(400,'review_digest_mismatch');
  const qs=E.finalize(rows,p,x,slot),mr=meta(x);
  return db.runTransaction(async tx=>{
   const [m,b]=await Promise.all([tx.get(mr),tx.get(paper(x,slot))]);
   const published=data(m).published||0;
   if(b.exists&&b.data().digest===digest)return {exam:x,slot,published:true,already:true};
   if(slot!==published+1||b.exists)E.fail(409,'publish_out_of_order');
   const refs=rows.map(q=>mr.collection('questionKeys').doc(q.key)),hits=await tx.getAll(...refs);
   if(hits.some(s=>s.exists))E.fail(422,'duplicate_previous_test');
   refs.forEach(ref=>tx.create(ref,{slot}));tx.create(paper(x,slot),{questions:qs,digest,reviewedAt:Date.now(),profile:spec(p)});tx.set(mr,{published:slot},{merge:true});
   return {exam:x,slot,published:true,n:qs.length};
  });
 });
 return true;
}
module.exports={mount};
