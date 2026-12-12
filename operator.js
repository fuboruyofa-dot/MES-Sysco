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

// nilai waktu terbaru dari mesin (MQTT). Dipakai rekap saat Ganti Matris, karena tidak ada LOGOUT yang memaksa mesin menyimpan angka akhir.
let LW=null;const WT="mesin/produksi/waktu";
mc.subscribe(WT);mc.on("connect",()=>mc.subscribe(WT));
mc.on("message",(t,m)=>{if(t!==WT)return;const a=m.toString().split(",");LW={rt:+a[1]||0,it:+a[2]||0,tp:+a[3]||0,m:(a[4]||"").trim(),at:Date.now()}});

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
// rekap matris aktif: dipakai Ganti Matris, Ganti Operator, dan Finish
//  cmd  = perintah ke mesin (LOGOUT / FINISH). Kosong = tidak kirim perintah ke mesin.
//  keep = true -> sesi operator dibiarkan (dipakai Ganti Matris, operator tidak logout)
async function recap(cmd,keep){
  if(!mc.connected)throw Error("MQTT terputus, rekap dibatalkan");
  const punch=count(),mat=X.mf.id_matris,jid=X.j.id_jadwal;
  await bank();await closePause();await pollTarget();
  const std=T.std||0,before=now();
  if(cmd){send(cmd);await wait(5000)}
  await load();
  const w=LW&&LW.m===mat&&Date.now()-LW.at<15000?LW:null;
  const l=(await q(sb.from("log_every_15m").select("*").eq("id_jadwal",jid).eq("id_matris",mat).order("tanggal",{ascending:false}).order("jam_update",{ascending:false}).limit(1)))[0]||{};
  const mf=(await q(sb.from("matris_factor").select("*").eq("id_jadwal",jid).eq("id_matris",mat)))[0];
  const tr=await q(sb.from("detail_matris_transactional").select("*").eq("id_matris_factor",mf.id));
  const ng=tr.reduce((a,t)=>a+(+t.not_good||0),0),good=tr.reduce((a,t)=>a+Math.max(0,(+t.Qty_hasil||0)-(+t.not_good||0)),0);
  const rt=Math.max(+l.runtime||0,+mf.actual_runtime||0,w?w.rt:0),it=Math.max(+l.idle_time||0,+mf.actual_idle||0,w?w.it:0),pt=Math.max(+l.tool_prep_time||0,+mf.actual_tool_prep||0,w?w.tp:0);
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
  if(!keep)await sesi({uid_kartu:"",matris_kerja:null,actual_operator:null});
  localStorage.removeItem("opTP");
}
// Ganti matris tanpa logout: rekap matris sekarang, lalu langsung pindah ke matris lain di jadwal hari ini.
// Operator tetap login (uid_kartu tidak diubah), tidak perlu tap kartu lagi. Setelah pindah, mulai dari Tool preparation.
async function switchMatris(id){
  if(!X.mf||!X.in)throw Error("Tidak ada sesi operator aktif");
  const to=X.mfs.find(m=>m.id_matris===id);
  if(!to)throw Error("Matris tidak ada di jadwal hari ini");
  if(to.id===X.mf.id)throw Error("Matris itu sedang berjalan");
  if(!mc.connected)throw Error("MQTT terputus, ganti matris dibatalkan");
  const uid=X.uid,wasPaused=X.paused,ops={operator_1:X.mf.operator_1,operator_2:X.mf.operator_2};
  await recap(null,true);
  // matris baru mewarisi operator sesi ini dan mulai dihitung dari sekarang
  await up("matris_factor",{...ops,start_time:to.start_time||now()},"id",to.id);
  if(X.j.finish_time)await up("jadwal_produksi",{finish_time:null},"id_jadwal",X.j.id_jadwal);
  if(wasPaused)send("RESUME");
  send("SET_COUNTER:"+(+to.actual_punch||0));
  send(`SET_TIME:${+to.actual_runtime||0},${+to.actual_idle||0},${+to.actual_tool_prep||0},${+to.target_punch||0}`);
  S.cycle=+to.actual_punch||0;localStorage.removeItem("opTP");
  await sesi({uid_kartu:uid,matris_kerja:to.id_matris});
}
// pop up pilih matris terjadwal hari ini
function openSwitch(){
  const opts=X.mfs.filter(m=>m.id!==X.mf.id);
  if(!opts.length)throw Error("Tidak ada matris lain di jadwal hari ini. Minta admin menambahkannya di menu Penjadwalan.");
  document.getElementById("op_mo")?.remove();
  const el=document.createElement("div");el.id="op_mo";el.className="mo on";
  const bs="min-height:64px;font-size:1.4rem;font-weight:700;width:100%;margin-bottom:10px";
  el.innerHTML=`<div class="md" style="max-width:560px"><h3 style="margin:0 0 6px;font-size:1.5rem">Ganti matris</h3>
    <p class="mu" style="margin:0 0 14px">Matris <b>${esc(X.mf.id_matris)}</b> akan direkap. Operator tetap login, tidak perlu tap kartu lagi. Pilih matris berikutnya:</p>
    ${opts.map(m=>`<button class="btn" style="${bs}" data-sw="${esc(m.id_matris)}">${esc(m.id_matris)}${m.finish_time?" (sudah direkap)":""}</button>`).join("")}
    <div class="tools" style="margin:6px 0 0"><button class="btn" id="op_sw_x" style="min-height:52px;font-size:1.2rem">Batal</button><span id="op_sw_m"></span></div></div>`;
  document.body.appendChild(el);
  const lock=v=>el.querySelectorAll("button").forEach(x=>x.disabled=v);
  el.onclick=async e=>{
    if(e.target===el||e.target.id==="op_sw_x"){if(!busy)el.remove();return}
    const b=e.target.closest("[data-sw]");if(!b||busy)return;
    if(!confirm("Simpan rekap "+X.mf.id_matris+" dan ganti ke "+b.dataset.sw+"?"))return;
    busy=true;lock(true);msg("Memproses…");
    try{await load();await switchMatris(b.dataset.sw);el.remove();msg("Tersimpan")}
    catch(err){const t=err.message||String(err);msg(t,0);const s=document.getElementById("op_sw_m");if(s)s.innerHTML=`<span style="color:var(--er)">${esc(t)}</span>`;lock(false)}
    busy=false;key="";tick();
  };
}
async function finishDay(){
  if(X.mf&&X.in)await recap("FINISH");else{send("FINISH");await sesi({uid_kartu:"",matris_kerja:null,actual_operator:null})}
  await up("jadwal_produksi",{finish_time:now()},"id_jadwal",X.j.id_jadwal);
}

// ---- Not good + hitungan per produk: satu dropdown produk, sebaris dengan Koreksi counter ----
let sel="";
const cur=()=>X.tr.find(t=>String(t.id)===sel)||X.tr[0];
const optLbl=t=>`${t.nama_item} · NG ${+t.not_good||0}${t.status_counting==="OFF"?" · OFF":""}`;
const ctl="min-height:52px;font-size:1rem;box-sizing:border-box";
// perbarui label tombol Hitungan ON/OFF saat dropdown produk diganti (tanpa render ulang)
function sync(){
  const c=cur(),tg=document.querySelector('[data-op="toggle"]');
  if(!c||!tg)return;
  tg.textContent=c.status_counting==="OFF"?"Hitungan OFF":"Hitungan ON";
  tg.classList.toggle("on",c.status_counting!=="OFF");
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
  // Ganti matris: buka pop up, operator tidak logout
  async change(){openSwitch()},
  // Ganti operator: cara lama. Rekap, logout, lalu tap kartu dari awal dan pilih matris lagi
  async operator(){if(confirm("Simpan rekap dan logout? Operator baru perlu tap kartu dari awal dan memilih matris lagi."))await recap("LOGOUT")},
  async finish(){if(confirm("Akhiri produksi hari ini?"))await finishDay()},
  async counter(){
    const v=$("#op_c").value;if(v===""||+v<0)throw Error("Isi angka counter");
    await bank(Math.trunc(+v));send("SET_COUNTER:"+Math.trunc(+v));S.cycle=Math.trunc(+v);
  },
  async ng(){
    const t=cur();if(!t)throw Error("Pilih produk");
    const n=Math.trunc(+$("#op_ng").value);if(!n)throw Error("Isi jumlah NG (minus untuk koreksi)");
    await up("detail_matris_transactional",{not_good:Math.max(0,(+t.not_good||0)+n)},"id",t.id);
  },
  async toggle(){
    await bank();const t=cur();if(!t)throw Error("Pilih produk");
    await up("detail_matris_transactional",{status_counting:t.status_counting==="OFF"?"ON":"OFF"},"id",t.id);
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
    if(s!=="DONE")h=card("Tool preparation",head+`<div class="tools">${s==="PENDING"?b("tps","Start tool preparation",1):b("tpe","End tool preparation, mulai produksi",1)}${b("change","Ganti matris")}${b("operator","Ganti operator")}${b("finish","Finish hari ini")}</div>`);
    else{
      const c=cur();
      const prod=c?`<span style="width:1px;align-self:stretch;background:#ddd;margin:0 8px"></span>
        <select class="btn" id="op_p" style="${ctl};min-width:260px;max-width:380px">${X.tr.map(t=>`<option value="${esc(t.id)}"${t===c?" selected":""}>${esc(optLbl(t))}</option>`).join("")}</select>
        <input type="number" id="op_ng" placeholder="Jumlah NG" style="${ctl};width:130px">
        ${b("ng","Tambah NG")}${b("toggle",c.status_counting==="OFF"?"Hitungan OFF":"Hitungan ON",c.status_counting!=="OFF")}`:"";
      h=card(X.paused?'<span style="color:var(--wa)">Produksi di-pause</span>':"Produksi berjalan",head+`<div class="big" id="op_live" style="font-size:3.5rem;margin-bottom:12px"></div>
      <div class="tools">${X.paused?b("resume","Resume",1):`<select class="btn" id="op_r"><option value="">Alasan pause</option>${REASON.map(r=>`<option>${r}</option>`).join("")}</select><input id="op_k" placeholder="Keterangan tambahan" style="flex:1;min-width:180px">${b("pause","Pause",1)}`}</div>
      <div class="tools">${b("change","Ganti matris")}${b("operator","Ganti operator")}${b("finish","Finish hari ini")}
        <input type="number" min="0" id="op_c" placeholder="Counter benar" style="${ctl};width:170px">${b("counter","Koreksi counter")}${prod}</div>`)
      +card("Target",'<div id="tg_mon"></div><div id="tg_mp" hidden></div><div id="tg_ng" hidden></div>');
    }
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
  key="";document.getElementById("op_mo")?.remove();
  $("#view").innerHTML='<div id="msg" style="margin-bottom:8px"></div><div id="op_body" class="mu">Memuat…</div>';
  $("#view").onclick=async e=>{
    const el=e.target.closest("[data-op]");if(!el||busy)return;
    busy=true;el.disabled=true;msg("Memproses…");
    try{await load();await A[el.dataset.op](el.dataset.id);msg("Tersimpan")}catch(err){msg(err.message||String(err),0)}
    busy=false;el.disabled=false;key="";tick();
  };
  // ganti produk di dropdown: simpan pilihan dan perbarui label tombol Hitungan
  $("#view").onchange=e=>{if(e.target.id==="op_p"){sel=e.target.value;sync()}};
  tick();timers.push(setInterval(tick,2000));
}
MENU.push({id:"op",l:"🧑‍🔧 Operator"});
$("#nav").insertAdjacentHTML("beforeend",'<button data-id="op">🧑‍🔧 Operator</button>');
const base=go;
go=id=>{
  document.getElementById("op_mo")?.remove();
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

// ===== JADWAL: target per produk, dan tetap bisa diedit setelah berjalan =====
window.simpanJadwal=async(jid,d,R)=>{
  let id=jid;
  if(!jid&&(await q(sb.from("jadwal_produksi").select("id_jadwal").eq("tanggal_eksekusi",d))).length)throw Error("Tanggal "+d+" sudah punya jadwal. Edit jadwal yang ada.");
  const old=jid?await q(sb.from("matris_factor").select("*").eq("id_jadwal",jid)):[];
  const sa=(await q(sb.from("sesi_aktif").select("matris_kerja").eq("id",1)))[0]||{};
  const plan=[];
  // periksa semua dulu, baru menulis
  for(const m of old){
    const tr=await q(sb.from("detail_matris_transactional").select("*").eq("id_matris_factor",m.id));
    const r=R.find(x=>x.id===m.id_matris),aktif=d===today()&&sa.matris_kerja===m.id_matris;
    const jalan=aktif||+m.actual_punch>0||!!m.start_time||!!m.finish_time||tr.some(t=>+t.Qty_hasil>0||+t.not_good>0);
    if(!r&&jalan)throw Error("Matris "+m.id_matris+" sudah berjalan, tidak bisa dihapus.");
    const hapus=r?tr.filter(t=>!r.items.some(x=>x.n===t.nama_item)):tr;
    if(r&&jalan&&r.layer!==+m.jumlah_layer)throw Error("Layer "+m.id_matris+" tidak bisa diubah setelah berjalan.");
    if(r&&hapus.some(t=>aktif||+t.Qty_hasil>0||+t.not_good>0))throw Error("Produk di "+m.id_matris+" sudah/sedang diproduksi. Pakai tombol Hitungan OFF di menu Operator.");
    if(r&&aktif&&!S.mqtt&&r.items.some(x=>!tr.some(t=>t.nama_item===x.n)))throw Error("MQTT terputus, produk belum bisa ditambahkan ke matris aktif.");
    plan.push({m,tr,r,hapus,aktif});
  }
  if(!id){const jp=await q(sb.from("jadwal_produksi").insert({tanggal_eksekusi:d}).select("id_jadwal"));id=jp[0]?.id_jadwal;if(!id)throw Error("Gagal mendapatkan ID jadwal baru")}
  const baris=(mfid,x,ref)=>({id_matris_factor:mfid,nama_item:x.n,Qty:x.v,status:"Plan",last_punch_reference:ref});
  for(const{m,tr,r,hapus,aktif}of plan){
    for(const t of hapus)await q(sb.from("detail_matris_transactional").delete().eq("id",t.id));
    if(!r){await q(sb.from("matris_factor").delete().eq("id",m.id));continue}
    await q(sb.from("matris_factor").update({jumlah_layer:r.layer,target_punch:r.req}).eq("id",m.id));
    // produk baru mulai dihitung dari counter saat ini, bukan dari nol
    const ref=aktif?Math.trunc(S.cycle||S.dbCycle)||0:+m.actual_punch||0;
    for(const x of r.items){
      const t=tr.find(t=>t.nama_item===x.n);
      if(t)await q(sb.from("detail_matris_transactional").update({Qty:x.v}).eq("id",t.id));
      else await q(sb.from("detail_matris_transactional").insert(baris(m.id,x,ref)));
    }
  }
  for(const r of R.filter(r=>!old.some(m=>m.id_matris===r.id))){
    const mf=await q(sb.from("matris_factor").insert({id_jadwal:id,id_matris:r.id,jumlah_layer:r.layer,target_punch:r.req}).select("id"));
    await q(sb.from("detail_matris_transactional").insert(r.items.map(x=>baris(mf[0].id,x,0))));
  }
};
(()=>{
  let src=viewJadwal.toString(),ok=true;
  const ganti=(a,b)=>{if(!src.includes(a))ok=false;src=src.replace(a,()=>b)};
  ganti('qty:tr.reduce((a,x)=>a+(+x.Qty||0),0)||1000','qty:Math.max(0,...tr.map(x=>+x.Qty||0))||1000');
  ganti('lub=a.reduce((s,x)=>s+x.q,0),req=lub?Math.ceil(m.qty/(lub*m.layer)):0;','req=Math.max(0,...a.map(x=>Math.ceil(m.qty/(x.q*m.layer))));');
  ganti('Target <input type="number"','Target per produk <input type="number"');
  ganti('= ${req} plong','· total ${m.qty*a.length} pcs = ${req} plong');
  ganti('const lub=a.reduce((s,x)=>s+x.q,0),req=Math.ceil(m.qty/(lub*m.layer));','const req=Math.max(...a.map(x=>Math.ceil(m.qty/(x.q*m.layer))));');
  ganti('v:Math.floor(req*x.q*m.layer)','v:m.qty');
  const i=src.indexOf('let id=jid;'),j=src.indexOf('},()=>{close();loadJ()});',i);
  if(i<0||j<0)ok=false;else src=src.slice(0,i)+'await simpanJadwal(jid,d,R);\n    '+src.slice(j);
  if(ok)(0,eval)("viewJadwal="+src);
  else alert("Perubahan Penjadwalan tidak diterapkan: HTML admin berbeda dari versi yang diharapkan.");
})();
