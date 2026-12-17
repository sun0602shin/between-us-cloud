import {initializeApp,getApp,getApps} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth,signInAnonymously} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {getFirestore,collection,doc,onSnapshot,runTransaction} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
const PREFIX='bu_v9_cloud_lab_', ROOM='family-sync-v9-real', COLLECTION='records';
let auth,store,user=null,busy=false;
const byId=id=>document.getElementById(id);
const current=()=>window.v9Data;
const shared=(c,x)=> x && typeof x.id==='string' && typeof x.updatedAt==='string' && !( (c==='daily'||c==='messages')&&x.visibility==='private') && (x.owner==='mom'||x.owner==='daughter');
function refreshPanel(){const config=byId('cloudConfig');if(config&&!config.dataset.initialized){config.value=localStorage.getItem(PREFIX+'config')||'';config.dataset.initialized='1'}paint()}
async function connect(silent=false){if(busy)return;busy=true;try{const raw=byId('cloudConfig')?.value?.trim()||localStorage.getItem(PREFIX+'config');if(!raw)throw Error('Firebase 설정 JSON을 입력해 주세요.');let cfg;try{cfg=JSON.parse(raw)}catch{throw Error('중괄호 안의 설정을 정확한 JSON 형식으로 입력해주세요.')}for(const k of ['apiKey','authDomain','projectId','appId'])if(!cfg[k])throw Error(k+' 항목이 없어요.');const existing=getApps().find(x=>x.name==='between-us-v9-cloud-lab');if(existing&&JSON.stringify(existing.options)!==JSON.stringify(cfg))throw Error('설정이 변경되었습니다. Safari 탭을 새로 열어서 연결해 주세요.');const app=existing||initializeApp(cfg,'between-us-v9-cloud-lab');auth=getAuth(app);store=getFirestore(app);await auth.authStateReady();const result=auth.currentUser?{user:auth.currentUser}:await signInAnonymously(auth);user=result.user;localStorage.setItem(PREFIX+'config',JSON.stringify(cfg));start();if(!silent)alert('Firebase 연결 성공!\n현재 UID: '+user.uid+'\nUID를 복사하여 Firestore 규칙에 추가해야 동기화할 수 있습니다.')}catch(e){status('연결 오류: '+e.message)}finally{busy=false}}

let message='⚪ 연결 설정 필요',stop,remote,working=false,queued=false,timer,epoch=0;
const last='bu_v92_lastSync';
const enabled=()=>localStorage.getItem(PREFIX+'live')==='yes'||!!localStorage.getItem(last);
function paint(){
 const label=message+(localStorage.getItem(last)?' · '+localStorage.getItem(last):'');
 for(const id of ['cloudStatus','syncQuickStatus'])if(byId(id))byId(id).textContent=label;
}
function status(m){message=m;paint()}
function offline(){status('🔴 오프라인 · 기기에 저장됨')}
function fail(e){
 status('🔴 동기화 실패 · '+(e.code==='permission-denied'?'더보기에서 UID와 서버 권한을 확인하세요':e.message));
 if(['unavailable','aborted','deadline-exceeded'].includes(e.code)){
   clearTimeout(timer);timer=setTimeout(resume,8000);
 }
}
function start(){
 const generation=++epoch;
 stop?.();stop=null;remote=null;
 if(!enabled())return status('⚪ 동기화를 눌러 실시간 공유 시작');
 if(!navigator.onLine)return offline();
 status('🟡 동기화 중');
 stop=onSnapshot(collection(store,'rooms',ROOM,COLLECTION),{includeMetadataChanges:true},snap=>{
   if(generation!==epoch||snap.metadata.hasPendingWrites)return;
   if(snap.metadata.fromCache){remote=null;return status(navigator.onLine?'🟡 서버 연결 대기': '🔴 오프라인 · 기기에 저장됨')}
   remote=new Map(snap.docs.map(d=>[d.id,d.data()]));
   changed();
 },e=>{if(generation===epoch){remote=null;stop=null;fail(e)}});
}
function changed(){
 if(!navigator.onLine)return offline();
 if(!remote||!current()?.ensureReady())return;
 queued=true;
 if(!working)drain();
}
function permitted(c,x,role){
 return x.owner===role || (role==='mom'&&x.owner==='daughter'&&
 ((c==='proposals'&&x.decidedBy==='mom')||
 (c==='requests'&&['approved','used','cancelled'].includes(x.status))));
}
function usable(c,x){return shared(c,x)&&x.visibility!=='private'&&x.id&&!x.id.includes('/')}
function compare(a,b){return Date.parse(a.updatedAt)-Date.parse(b.updatedAt)}
async function drain(){
 working=true;
 try{
 while(queued&&remote&&navigator.onLine){
   queued=false;
   const api=current(),local=api.getState(),role=api.getRole(),generation=epoch;
   const uploads=[],snapshot=remote;
   let dirty=false,conflicts=0;
   status('🟡 동기화 중');
   for(const c of api.collections){
     const rows=new Map(local[c].map(x=>[x.id,x]));
     for(const [key,r] of snapshot){
       if(r.collection!==c||!usable(c,r.record)||key!==c+'__'+r.record.id)continue;
       const x=rows.get(r.record.id);
       if(!x){local[c].push(structuredClone(r.record));dirty=true}
       else if(x.visibility!=='private'&&(!x.updatedAt||compare(r.record,x)>0||
         (compare(r.record,x)===0&&JSON.stringify(x)!==JSON.stringify(r.record)))){
         local[c][local[c].indexOf(x)]=structuredClone(r.record);dirty=true;
       }
     }
     for(let x of local[c]){
       const key=c+'__'+x.id,r=snapshot.get(key);
       if(r&&(r.collection!==c||r.record?.id!==x.id||!usable(c,r.record))){conflicts++;continue}
       if(x.visibility==='private'){
         // Retract a formerly shared entry without sending its private content.
         if(!r||r.record.deleted||x.owner!==role||r.record.owner!==role)continue;
         x={id:x.id,owner:role,visibility:'shared',deleted:true,updatedAt:x.updatedAt};
       }
       if(!usable(c,x)||(r&&!(compare(x,r.record)>0)))continue;
       if(!permitted(c,x,role)){if(r)conflicts++;continue}
       if(c==='requests'&&role==='mom'&&x.owner==='daughter')x={...x,decidedBy:'mom',decidedAt:x.decidedAt||x.updatedAt};
       uploads.push({c,key,record:JSON.parse(JSON.stringify(x))});
     }
   }
   if(dirty){await api.write();api.render()}
   if(uploads.length>100)throw Error('전송 대기 100건 초과 · 백업 확인 필요');
   for(const {c,key,record} of uploads){
     if(epoch!==generation||role!==api.getRole()||!navigator.onLine)break;
     const ref=doc(store,'rooms',ROOM,COLLECTION,key);
     await runTransaction(store,async tx=>{
       const found=await tx.get(ref);
       const live=api.getState()[c].find(x=>x.id===record.id);
       if(epoch!==generation||role!==api.getRole()||!live||live.updatedAt!==record.updatedAt||
         (live.visibility==='private'&&!record.deleted))return;
       if(found.exists()){
         const other=found.data();
         if(other.collection!==c||other.record?.id!==record.id||!usable(c,other.record))throw Error('서버 기록 형식 확인 필요');
         if(!(compare(record,other.record)>0))return;
       }
       tx.set(ref,{collection:c,record,ownerUid:user.uid});
     });
   }
   if(generation===epoch&&remote&&navigator.onLine&&!queued){
     localStorage.setItem(last,'최근 성공 '+new Date().toLocaleString('ko-KR'));
     status(conflicts?'🟡 권한 확인 필요 '+conflicts+'건':'🟢 실시간 연결 중');
   }
 }
 }catch(e){queued=false;fail(e)}finally{working=false}
}
function sync(){
 if(!user)return connect();
 if(!enabled()){
   if(!confirm('이 기기의 공유 기록을 가족 서버와 병합하고 이후 자동으로 동기화할까요? 나만 보기 내용은 전송하지 않아요.'))return;
   localStorage.setItem(PREFIX+'live','yes');
 }
 start();
}
function resume(){
 if(!navigator.onLine)return offline();
 if(user){if(!stop||!remote)start();else paint()}
 else if(localStorage.getItem(PREFIX+'config'))connect(true);
}
window.v9cloud={connect,sync,refreshPanel,changed,isConnected:()=>!!user&&!!store};
window.addEventListener('online',resume);
window.addEventListener('offline',()=>{epoch++;stop?.();stop=null;remote=null;offline()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume()});
refreshPanel();resume();
