// Panel Operator: dimuat setelah script utama dashboard admin
(()=>{
const CMD="mesin/produksi/command",REASON=["Problem PU","Problem Pisau","Problem As","Problem Axis","Lainnya"];
let X={},key="",busy=false;
const send=c=>{if(!mc.connected)throw Error("MQTT terputus, coba lagi");mc.publish(CMD,c)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const up=(t,v,k,id)=>q(sb.from(t).update(v).eq(k,id));
const sesi=v=>up("sesi_aktif",v,"id",1);
const count=()=>Math.trunc(S.cycle||S.dbCycle)||0;
const tp=v=>{if(v!==undefined)localStorage.setItem("opTP",X.mf.id+"|"+v);const[a,b]=(localStorage.getItem("opTP")||"").split("|");return a===X.mf?.id?b:"PENDING"};

async function load(){
  const sa=(await q(sb.from("sesi_aktif").select("*").eq("id",1)))[0]||{};
  const raw=String(sa.uid_kartu||""),uid=raw.replace(" [PAUSE]","").trim();
  const j=(await q(sb.from("jadwal_produksi").select("*").eq("tanggal_eksekusi",today())))[0];
  const mfs=j?await q(sb.from("matris_factor").select("*").eq("id_jadwal",j.id_jadwal)):[];
  const mf=mfs.find(m=>m.id_matris===sa.matris_kerja);
  const tr=mf?await q(sb.from("detail_matris_transactional").select("*").eq("id_matris_factor",mf.id).order("nama_item")):[];
  const dm=mf?await q(sb.from("detail_matris").select("*").eq("id_matris",mf.id_matris)):[];
  X={sa,uid,j,mfs,mf,tr,dm,paused:raw.includes("[PAUSE]"),in:!["","KOSONG","EMPTY","[]"].includes(uid)};
}
const pcs=t=>String(t.status_counting||"ON")==="OFF"?0:Math.floor(Math.max(0,count()-(+t.last_punch_reference||0))*(+X.dm.find(d=>d.nama_item===t.nama_item)?.qty_per_cetakan||1)*(+X.mf.jumlah_layer||1));
// simpan hitungan berjalan ke Qty_hasil lalu geser titik acuan
async function bank(ref=count()){
  await load();
  for(const t of X.tr)await up("detail_matris_transactional",{Qty_hasil:(+t.Qty_hasil||0)+(X.paused?0:pcs(t)),last_punch_reference:ref},"id",t.id);
}
async function closePause(){
  for(const p of await q(sb.from("pause_reason").select("*").eq("id_jadwal",X.j.id_jadwal).is("end",null)))
    await up("pause_reason",{end:now(),total_time:Math.max(0,Math.round((Date.now()-new Date(p.start.replace(" ","T")))/1000))},"id",p.id);
}
// rekap matris aktif: dipakai Ganti Matris dan Finish
async function recap(cmd){
  if(!mc.connected)throw Error("MQTT terputus, rekap dibatalkan");
  const punch=count(),mat=X.mf.id_matris,jid=X.j.id_jadwal;
  await bank();await closePause();await pollTarget();
  const std=T.std||0,before=now();
  send(cmd);await wait(5000);await load();
  const l=(await q(sb.from("log_every_15m").select("*").eq("id_jadwal",jid).eq("id_matris",mat).order("tanggal",{ascending:false}).order("jam_update",{ascending:false}).limit(1)))[0]||{};
  const mf=(await q(sb.from("matris_factor").select("*").eq("id_jadwal",jid).eq("id_matris",mat)))[0];
  const tr=await q(sb.from("detail_matris_transactional").select("*").eq("id_matris_factor",mf.id));
  const ng=tr.reduce((a,t)=>a+(+t.not_good||0),0),good=tr.reduce((a,t)=>a+Math.max(0,(+t.Qty_hasil||0)-(+t.not_good||0)),0);
  const rt=Math.max(+l.runtime||0,+mf.actual_runtime||0),it=Math.max(+l.idle_time||0,+mf.actual_idle||0),pt=Math.max(+l.tool_prep_time||0,+mf.actual_tool_prep||0);
  const mm=(await q(sb.from("master_matris").select("*").eq("id_matris",mat)))[0];
  const s30=mm?.id_standard?(await q(sb.from("master_standard").select("*").eq("id_standard",mm.id_standard)))[0]?.["standard/30min_"+(mf.operator_2?"2p":"1p")]||0:0;
  const c1=v=>+Math.max(0,Math.min(1,v||0)).toFixed(4);
  const A=c1((rt-it)/rt),P=c1(good/((rt/60)*(s30/30))),Q=c1(good/(good+ng)),pc=std?good/std*100:0;
  await up("matris_factor",{actual_punch:punch,actual_runtime:rt,actual_idle:it,actual_tool_prep:pt,standard:std,capaian_standard:good,persentase_standard:pc.toFixed(1),
    availability:+(A*100).toFixed(2),performance:+(P*100).toFixed(2),quality:+(Q*100).toFixed(2),oee:+(A*P*Q*100).toFixed(2),
    start_time:mf.start_time||X.j.start_time||before,finish_time:before},"id",mf.id);
  await up("master_matris",{matris_age:(+mm?.matris_age||0)+Math.max(0,punch-(+mf.actual_punch||0))},"id_matris",mat);
  await up("detail_matris_transactional",{status:"Done"},"id_matris_factor",mf.id);
  for(const name of[mf.operator_1,mf.operator_2].filter(Boolean)){
    const nm=name.replace("(Backup)","").trim(),e=(await q(sb.from("employee").select("EmployeeID").eq("Nama",nm)))[0];
    await q(sb.from("log_performa_operator").delete().eq("id_jadwal",jid).eq("matris",mat).eq("nama_operator",nm));
    await q(sb.from("log_performa_operator").insert({id_jadwal:jid,tanggal:today(),employee_id:e?.EmployeeID||null,nama_operator:nm,matris:mat,total_good:good,total_ng:ng,total_target:std,persentase_performa:+pc.toFixed(2),updated_at:now()}));
  }
  await sesi({uid_kartu:"",matris_kerja:null,actual_operator:null});
  localStorage.removeItem("opTP");
}
async function finishDay(){
  if(X.mf&&X.in)await recap("FINISH");else{send("FINISH");await sesi({uid_kartu:"",matris_kerja:null,actual_operator:null})}
  await up("jadwal_produksi",{finish_time:now()},"id_jadwal",X.j.id_jadwal);
}
const A={
  async pick(){
    const m=X.mfs.find(x=>x.id===$("#op_m").value),n=+$("#op_n").value;if(!m)throw Error("Pilih matris");
    send("SET_COUNTER:"+(+m.actual_punch||0));
    send(`SET_TIME:${+m.actual_runtime||0},${+m.actual_idle||0},${+m.actual_tool_prep||0},${+m.target_punch||0}`);
    S.cycle=+m.actual_punch||0;localStorage.removeItem("opTP");
    if(X.j.finish_time)await up("jadwal_produksi",{finish_time:null},"id_jadwal",X.j.id_jadwal);
    await sesi({uid_kartu:"",matris_kerja:m.id_matris,actual_operator:n});
  },
  async cancel(){await sesi({matris_kerja:null,actual_operator:null})},
  async tps(){send("TOOL_PREP_START");tp("ACTIVE")},
  async tpe(){send("TOOL_PREP_END");for(const t of X.tr)await up("detail_matris_transactional",{last_punch_reference:count()},"id",t.id);tp("DONE")},
  async pause(){
    const r=$("#op_r").value,k=$("#op_k").value.trim();if(!r)throw Error("Pilih alasan pause");if(r==="Lainnya"&&!k)throw Error("Isi keterangan");
    send("PAUSE");await bank();
    await q(sb.from("pause_reason").insert({id_jadwal:X.j.id_jadwal,id_matris:X.mf.id_matris,alasan_pause:r,keterangan:k||null,start:now()}));
    await sesi({uid_kartu:X.uid+" [PAUSE]"});
  },
  async resume(){send("RESUME");await bank();await closePause();await sesi({uid_kartu:X.uid})},
  async change(){if(confirm("Simpan rekap dan ganti matris?"))await recap("LOGOUT")},
  async finish(){if(confirm("Akhiri produksi hari ini?"))await finishDay()},
  async counter(){
    const v=$("#op_c").value;if(v===""||+v<0)throw Error("Isi angka counter");
    await bank(Math.trunc(+v));send("SET_COUNTER:"+Math.trunc(+v));S.cycle=Math.trunc(+v);
  },
  async ng(id){
    const n=Math.trunc(+$(`[data-ng="${id}"]`).value);if(!n)throw Error("Isi jumlah NG (minus untuk koreksi)");
    const t=X.tr.find(x=>x.id===id);await up("detail_matris_transactional",{not_good:Math.max(0,(+t.not_good||0)+n)},"id",id);
  },
  async toggle(id){
    await bank();const t=X.tr.find(x=>x.id===id);
    await up("detail_matris_transactional",{status_counting:t.status_counting==="OFF"?"ON":"OFF"},"id",id);
  }
};
const b=(a,l,main,id="")=>`<button class="btn ${main?"on":""}" data-op="${a}" data-id="${esc(id)}" style="min-height:52px;font-weight:700">${l}</button>`;
const card=(h,c)=>`<div class="card" style="margin-bottom:16px"><h3>${h}</h3>${c}</div>`;
function draw(){
  let h;
  if(!X.j)h=card("Belum ada jadwal hari ini","Minta admin membuat jadwal di menu Penjadwalan.");
  else if(!X.mf)h=card("Pilih matris",`<div class="tools"><select class="btn" id="op_m">${X.mfs.map(m=>`<option value="${esc(m.id)}">${esc(m.id_matris)}${m.finish_time?" (sudah direkap)":""}</option>`).join("")}</select>
    <select class="btn" id="op_n"><option value="1">1 operator</option><option value="2">2 operator</option></select>${b("pick","Siapkan mesin",1)}${b("finish","Finish hari ini")}</div>${X.j.finish_time?'<div class="mu">Hari ini sudah di-finish.</div>':""}`);
  else if(!X.in)h=card("Tap kartu di mesin",`<p>Matris <b>${esc(X.mf.id_matris)}</b>, ${esc(X.sa.actual_operator)} operator. Tunggu 5 detik sebelum tap.</p>${b("cancel","Ganti pilihan")}`);
  else{
    const s=tp(),head=`<p><b>${esc(X.uid)}</b>, matris <b>${esc(X.mf.id_matris)}</b></p>`;
    if(s!=="DONE")h=card("Tool preparation",head+`<div class="tools">${s==="PENDING"?b("tps","Start tool preparation",1):b("tpe","End tool preparation, mulai produksi",1)}${b("change","Ganti matris")}${b("finish","Finish hari ini")}</div>`);
    else h=card(X.paused?'<span style="color:var(--wa)">Produksi di-pause</span>':"Produksi berjalan",head+`<div class="big" id="op_live" style="font-size:3.5rem;margin-bottom:12px"></div>
      <div class="tools">${X.paused?b("resume","Resume",1):`<select class="btn" id="op_r"><option value="">Alasan pause</option>${REASON.map(r=>`<option>${r}</option>`).join("")}</select><input id="op_k" placeholder="Keterangan tambahan" style="flex:1;min-width:180px">${b("pause","Pause",1)}`}</div>
      <div class="tools">${b("change","Ganti matris / logout")}${b("finish","Finish hari ini")}<input type="number" min="0" id="op_c" placeholder="Counter benar" style="width:140px">${b("counter","Koreksi counter")}</div>`)
      +card("Not good dan hitungan per produk",X.tr.map(t=>`<div class="tools"><span style="flex:1;min-width:160px">${esc(t.nama_item)} <span class="mu">NG: ${+t.not_good||0}</span></span><input type="number" data-ng="${esc(t.id)}" placeholder="NG" style="width:90px">${b("ng","Tambah NG",0,t.id)}${b("toggle",t.status_counting==="OFF"?"Hitungan OFF":"Hitungan ON",t.status_counting!=="OFF",t.id)}</div>`).join(""))
      +card("Target",'<div id="tg_mon"></div><div id="tg_mp" hidden></div><div id="tg_ng" hidden></div>');
  }
  $("#op_body").innerHTML=h;
}
async function tick(){
  if(busy||!$("#op_body"))return;
  try{
    await pollLive();await load();
    const k=JSON.stringify([X.j?.id_jadwal,X.j?.finish_time,X.mfs?.map(m=>m.id+m.finish_time),X.mf?.id,X.in,X.uid,X.paused,X.mf&&tp(),X.tr.map(t=>[t.not_good,t.status_counting])]);
    if(k!==key){key=k;draw()}
    const el=$("#op_live");if(el)el.textContent=count()+" Plong";
    if($("#tg_mon"))await pollTarget();
  }catch(e){msg(e.message||String(e),0)}
}
function view(){
  key="";$("#view").innerHTML='<div id="msg" style="margin-bottom:8px"></div><div id="op_body" class="mu">Memuat…</div>';
  $("#view").onclick=async e=>{
    const el=e.target.closest("[data-op]");if(!el||busy)return;
    busy=true;el.disabled=true;msg("Memproses…");
    try{await load();await A[el.dataset.op](el.dataset.id);msg("Tersimpan")}catch(err){msg(err.message||String(err),0)}
    busy=false;el.disabled=false;key="";tick();
  };
  tick();timers.push(setInterval(tick,2000));
}
MENU.push({id:"op",l:"🧑‍🔧 Operator"});
$("#nav").insertAdjacentHTML("beforeend",'<button data-id="op">🧑‍🔧 Operator</button>');
const base=go;
go=id=>{
  if(id!=="op")return base(id);
  VW="#view";timers.forEach(clearInterval);timers=[];
  document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("on",x.dataset.id===id));view();
};
})();

// ===== REALTIME OEE, RUNTIME, DAN LOG LAPORAN =====
(()=>{
const TW="mesin/produksi/waktu";let L=null,rows=[];
const live=m=>L&&Date.now()-L.at<10000&&L.m===m;
const baseLive=renderLive;
renderLive=()=>{if(live(S.matris)){S.rt=L.rt;S.it=L.it}baseLive()};
function drawRt(){
  const el=$("#rt");if(!el)return;
  let r=0,i=0,t=0;
  for(const x of rows){const l=live(x.m);r+=l?L.rt:x.r;i+=l?L.it:x.i;t+=l?L.tp:x.t}
  const tot=r+i+t||1,bar=(n,v,c)=>`<div class="bar"><div class="t"><span>${n}</span><b>${f1(v/60)} menit</b></div><div class="tr"><div class="f" style="width:${v/tot*100}%;background:${c}"></div></div></div>`;
  el.innerHTML=bar("Runtime",r,"var(--ok)")+bar("Idle Time",i,"var(--wa)")+bar("Tool Prep",t,"var(--ac)");
}
pollRuntime=async()=>{
  try{
    const j=(await q(sb.from("jadwal_produksi").select("id_jadwal").eq("tanggal_eksekusi",today())))[0];
    if(!j){rows=[];return drawRt()}
    const mf=await q(sb.from("matris_factor").select("*").eq("id_jadwal",j.id_jadwal));
    const lg=await q(sb.from("log_every_15m").select("*").eq("id_jadwal",j.id_jadwal));
    rows=mf.map(m=>{const a=lg.filter(l=>l.id_matris===m.id_matris),mx=(k,v)=>Math.max(+v||0,...a.map(l=>+l[k]||0));
      return{m:m.id_matris,r:mx("runtime",m.actual_runtime),i:mx("idle_time",m.actual_idle),t:mx("tool_prep_time",m.actual_tool_prep)}});
    drawRt();
  }catch(e){console.error(e)}
};
mc.subscribe(TW);mc.on("connect",()=>mc.subscribe(TW));
mc.on("message",(t,msg)=>{
  if(t!==TW)return;
  const[,rt,it,tp,m]=msg.toString().split(",");
  L={rt:+rt,it:+it,tp:+tp,m,at:Date.now()};renderLive();drawRt();
});
setInterval(()=>{if($("#rt"))pollRuntime()},10000);

// Log Laporan: tampilkan juga matris yang sudah direkap walau hari belum di-Finish
const baseLap=viewLaporan;
viewLaporan=async()=>{
  const orig=fetchAll;
  const all=Promise.all([orig("jadwal_produksi"),orig("matris_factor")]);
  fetchAll=async(t,c)=>{
    if(t!=="jadwal_produksi"&&t!=="matris_factor")return orig(t,c);
    const[jp,mf]=await all,done=new Set(jp.filter(j=>j.finish_time).map(j=>j.id_jadwal));
    if(t==="matris_factor")return mf.filter(m=>done.has(m.id_jadwal)||m.finish_time);
    return jp.map(j=>({...j,finish_time:j.finish_time||mf.find(m=>m.id_jadwal===j.id_jadwal&&m.finish_time)?.finish_time}));
  };
  try{await baseLap()}finally{fetchAll=orig}
};
go("dash");
})();

// ===== OEE STABIL: selama data dimuat ulang, tampilkan data lengkap terakhir =====
(()=>{
const KEYS=["trs","map","rt","it","std","layer"];
const ambil=()=>Object.fromEntries(KEYS.map(k=>[k,S[k]]));
let snap=null,proses=null;
const baseLoad=loadOEE,baseRender=renderLive;
loadOEE=()=>{
  if(proses)return proses; // cegah dua pemuatan bertumpuk
  snap=ambil();
  proses=baseLoad().catch(e=>{Object.assign(S,snap);throw e}).finally(()=>{proses=null;snap=null});
  return proses;
};
renderLive=()=>{
  if(!snap)return baseRender();
  const sementara=ambil();
  Object.assign(S,snap);
  try{baseRender()}finally{Object.assign(S,sementara)}
};
})();

// ===== OEE: A, P, Q dibatasi 0–100% dulu, baru dikalikan (sama dengan rekap database) =====
(()=>{
const baseCompute=compute,batas=v=>Math.max(0,Math.min(v,100));
compute=()=>{
  const r=baseCompute(),A=batas(r.A),P=batas(r.P),Q=batas(r.Q);
  return{...r,A,P,Q,oee:A*P*Q/10000};
};
renderLive();
})();
