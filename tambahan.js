// Tambahan revisi: dimuat SETELAH operator.js  ->  <script src="tambahan.js"></script>
(()=>{
const WT="mesin/produksi/waktu",C={run:"#22C55E",idle:"#EAB308",tool:"#3B82F6",pause:"#F97316",off:"#D1D5DB"};
const PX_MENIT=8; // skala timeline sesi aktif: 8 px per menit (480 px per jam). Ubah untuk lebih rapat / lebih lebar.
let LV=null,ST={state:"RUN"},TL={rows:[],pz:[]},tlT=0;
const fresh=()=>LV&&Date.now()-LV.at<10000;
const hm=d=>d.toTimeString().slice(0,5);

// ---------- status mesin: ON / IDLE / TOOL PREP / PAUSE (dari MQTT "waktu", tanpa ubah firmware) ----------
mc.subscribe(WT);mc.on("connect",()=>mc.subscribe(WT));
mc.on("message",(t,m)=>{
  if(t!==WT)return;const a=m.toString().split(",");if(a[0]!=="T")return;
  const n={rt:+a[1]||0,it:+a[2]||0,tp:+a[3]||0,m:(a[4]||"").trim(),at:Date.now()};
  if(LV&&LV.m===n.m&&n.rt>LV.rt)ST.state=n.tp>LV.tp?"TOOL":n.it>LV.it?"IDLE":"RUN";
  LV=n;renderLive();if(!tlT)tlT=setTimeout(()=>{tlT=0;tlDraw()},2000);
});
const ST_C={ON:["var(--ok)","rgba(34,197,94,.12)"],IDLE:["var(--ye)","rgba(234,179,8,.18)"],"TOOL PREP":[C.tool,"rgba(59,130,246,.12)"],PAUSE:[C.pause,"rgba(249,115,22,.14)"],OFF:["var(--er)","rgba(239,68,68,.10)"]};
const stateNow=()=>{
  const t=S.status!=="ON"?"OFF":S.paused?"PAUSE":fresh()&&ST.state==="IDLE"?"IDLE":fresh()&&ST.state==="TOOL"?"TOOL PREP":"ON";
  return{t,c:ST_C[t][0],bg:ST_C[t][1]};
};
const baseLive=renderLive;
renderLive=()=>{baseLive();const b=document.querySelector("#live .big");if(!b)return;
  const s=stateNow(),k=b.closest(".card");b.textContent=s.t;b.style.color=s.c;
  if(k){k.style.transition="background .4s,border-color .4s";k.style.background=s.bg;k.style.borderColor=s.c;k.style.borderWidth="2px"}};

// ---------- timeline sesi aktif ----------
const ldt=(t,j)=>tparse(String(t).slice(0,10)+" "+(j||"00:00:00"));
async function tlLoad(){
  try{
    const jid=(await q(sb.from("jadwal_produksi").select("id_jadwal").eq("tanggal_eksekusi",today())))[0]?.id_jadwal;
    if(!jid){TL={rows:[],pz:[]};return tlDraw()}
    const lg=await q(sb.from("log_every_15m").select("*").eq("id_jadwal",jid).order("tanggal",{ascending:true}).order("jam_update",{ascending:true}));
    const mat=S.matris||lg[lg.length-1]?.id_matris||"";
    const pz=mat?await q(sb.from("pause_reason").select("*").eq("id_jadwal",jid).eq("id_matris",mat)):[];
    TL={mat,rows:lg.filter(l=>l.id_matris===mat).map(l=>({t:ldt(l.tanggal,l.jam_update),rt:+l.runtime||0,it:+l.idle_time||0,tp:+l.tool_prep_time||0})).filter(r=>r.t),
      pz:pz.map(p=>({a:tparse(p.start),b:tparse(p.end)||new Date()})).filter(p=>p.a)};
  }catch(e){TL.err=e.message}
  tlDraw();
}
window.tlStart=()=>{tlLoad();timers.push(setInterval(tlLoad,15000))};
const lastTot=()=>{const r=TL.rows[TL.rows.length-1];return fresh()&&(!TL.mat||LV.m===TL.mat)?LV:r||null};

// Skala waktu tetap (PX_MENIT): data baru memanjangkan bar ke KANAN, segmen lama tidak menyempit.
// Bar kecil (22px), area bar bisa digeser ke samping dan otomatis mengikuti data terbaru.
function tlDraw(){
  const el=document.getElementById("tl");if(!el)return;
  const rows=[...TL.rows];if(fresh()&&(!TL.mat||LV.m===TL.mat))rows.push({t:new Date(),rt:LV.rt,it:LV.it,tp:LV.tp});
  if(!rows.length){el.innerHTML='<div class="mu">Belum ada data sesi. Garis waktu muncul setelah log 15 menit pertama atau saat mesin mengirim data.</div>';return}
  const seg=[];let p=null;
  for(const r of rows){
    if(!p){const d=Math.min(r.rt,900);if(d>0){const k=d/r.rt;seg.push({a:new Date(r.t-d*1000),b:r.t,rt:d,it:r.it*k,tp:r.tp*k})}}
    else{const dt=(r.t-p.t)/1000;if(dt>0)seg.push({a:p.t,b:r.t,rt:Math.max(0,r.rt-p.rt),it:Math.max(0,r.it-p.it),tp:Math.max(0,r.tp-p.tp)})}
    p=r;
  }
  if(!seg.length){el.innerHTML='<div class="mu">Menunggu data runtime pertama…</div>';return}

  const PAD=14,H=44,BY=2,BH=16,ZY=21,ZH=4;
  const x0=+seg[0].a,x1=+seg[seg.length-1].b,pxs=PX_MENIT/60000;
  const X=t=>PAD+(t-x0)*pxs,W=Math.ceil(X(x1))+PAD;
  let s="";
  for(const g of seg){
    const dt=(g.b-g.a)/1000,tool=Math.min(g.tp,dt),idle=Math.min(g.it,dt-tool),run=Math.max(0,Math.min(g.rt,dt)-tool-idle),off=Math.max(0,dt-tool-idle-run);
    let x=X(+g.a);const lebar=X(+g.b)-X(+g.a);
    for(const[v,c]of[[run,C.run],[idle,C.idle],[tool,C.tool],[off,C.off]]){const w=v/dt*lebar;if(w>0)s+=`<rect x="${x.toFixed(2)}" y="${BY}" width="${w.toFixed(2)}" height="${BH}" fill="${c}"/>`;x+=w}
  }
  for(const z of TL.pz){const a=Math.max(+z.a,x0),b=Math.min(+z.b,x1);if(b>a)s+=`<rect x="${X(a)}" y="${ZY}" width="${Math.max(2,X(b)-X(a))}" height="${ZH}" rx="2" fill="${C.pause}"/>`}
  const stp=(x1-x0)<36e5?3e5:18e5; // label tiap 5 menit jika data < 1 jam, selain itu tiap 30 menit
  for(let t=Math.ceil(x0/stp)*stp;t<=x1;t+=stp)s+=`<line x1="${X(t)}" x2="${X(t)}" y1="${BY+BH}" y2="${ZY+ZH+4}" stroke="#9CA3AF"/><text x="${X(t)}" y="${H-4}" font-size="10" text-anchor="middle" fill="var(--mu)">${hm(new Date(t))}</text>`;

  const L=lastTot(),ef=L&&L.rt>0?Math.max(0,Math.min(100,(1-L.it/L.rt)*100)):0,ec=ef>=85?"var(--ok)":ef>=60?"var(--ye)":"var(--er)";
  const lg=([c,n])=>`<span><span style="display:inline-block;width:10px;height:10px;background:${c};border-radius:2px;margin-right:4px"></span>${n}</span>`;

  // simpan posisi scroll sebelum digambar ulang
  const lama=el.querySelector(".tl-sc"),diUjung=!lama||lama.scrollLeft+lama.clientWidth>=lama.scrollWidth-24,posisi=lama?lama.scrollLeft:0;
  el.innerHTML=`<div style="display:flex;gap:14px;align-items:center">
      <div class="tl-sc" style="flex:1;min-width:0;overflow-x:auto;overflow-y:hidden"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">${s}</svg></div>
      <div style="text-align:center;min-width:70px;flex-shrink:0"><div class="mu" style="font-size:.65rem">Efisiensi</div><div style="font-size:1.1rem;font-weight:800;line-height:1.1;color:${ec}">${Math.round(ef)}%</div></div></div>
    <div class="mu" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:4px;font-size:.75rem">${[[C.run,"Runtime"],[C.idle,"Idle"],[C.tool,"Tool prep"],[C.pause,"Pause"],[C.off,"Tidak berjalan"]].map(lg).join("")}<span>Matris ${esc(TL.mat||"-")} · ${hm(new Date(x0))}–${hm(new Date(x1))}</span></div>`;
  const sc=el.querySelector(".tl-sc");sc.scrollLeft=diUjung?sc.scrollWidth:posisi;
}
window.tlDraw=tlDraw;

// ---------- patch fungsi lama lewat sumbernya (sama dengan pola operator.js) ----------
const patch=(name,pairs)=>{
  let src=window[name].toString();
  for(const[a,b]of pairs){if(!src.includes(a))console.warn("Patch "+name+" dilewati:",a.slice(0,50));else src=src.replace(a,()=>b)}
  (0,eval)(name+"="+src);
};
patch("viewDash",[
  ['<div class="card" style="margin-top:16px"><h3>Log Progress Terakhir (15 menit)</h3><div id="lg"></div></div>',''],
  ['<div id="rt" class="mu">Memuat…</div></div>','<div id="rt" class="mu">Memuat…</div><div style="border-top:1px solid var(--bd);margin-top:10px;padding-top:8px"><div class="mu" style="font-size:.8rem;margin-bottom:4px">📈 Timeline Sesi Aktif</div><div id="tl" class="mu">Memuat…</div></div></div>'],
  ['tbl($("#lg"),"log_every_15m","id",15);',''],
  ['renderLive();pollLive();pollRuntime();pollTarget();','renderLive();pollLive();pollRuntime();pollTarget();tlStart();']]);
// ---------- Penjadwalan: indikator status target + tombol pindah ke hari ini ----------
// hijau  = target semua produk tercapai dan matris sudah selesai (direkap / hari di-finish)
// kuning = sudah dikerjakan tetapi belum mencapai target (atau tercapai tetapi belum direkap)
// merah  = belum dikerjakan sama sekali
const ada=v=>v&&!["","None","NULL","-"].includes(String(v).trim());
const goodOf=t=>Math.max(0,(+t.Qty_hasil||0)-(+t.not_good||0));
window.jadwalStatus=(m,tr,j)=>{
  const jalan=(+m.actual_punch||0)>0||ada(m.start_time)||ada(m.finish_time)||tr.some(t=>(+t.Qty_hasil||0)>0||(+t.not_good||0)>0);
  const capai=tr.length>0&&tr.every(t=>goodOf(t)>=(+t.Qty||0));
  const selesai=ada(m.finish_time)||ada(j.finish_time);
  const hariIni=String(j.tanggal_eksekusi||"").slice(0,10)===today();
  if(!jalan)return{k:"er",t:"Belum dikerjakan",mv:!hariIni&&tr.length>0};
  if(capai&&selesai)return{k:"ok",t:"Target tercapai dan sudah selesai",mv:false};
  if(capai)return{k:"ye",t:"Target tercapai, belum direkap",mv:false};
  return{k:"ye",t:"Sudah dikerjakan, belum mencapai target",mv:!hariIni&&tr.length>0};
};
window.jadwalInd=(m,tr,j)=>{
  const s=window.jadwalStatus(m,tr,j),c={ok:"var(--ok)",ye:"var(--ye)",er:"var(--er)"}[s.k];
  return`<span title="${esc(s.t)}" style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${c};margin-left:8px;vertical-align:middle"></span>`+
    (s.mv?` <button class="btn" data-mv="${esc(m.id)}" title="Pindahkan ke jadwal hari ini" style="padding:1px 8px;font-size:.72rem;margin-left:6px">↪ Hari ini</button>`:"");
};
// Merah  : seluruh matris (beserta produknya) dipindah ke jadwal hari ini.
// Kuning : sisa target tiap produk dibuat sebagai matris baru di jadwal hari ini; target di jadwal lama
//          disesuaikan menjadi jumlah yang sudah dikerjakan (riwayat produksi tidak berubah).
window.moveToday=async mfid=>{
  const hari=today();
  const mf=(await q(sb.from("matris_factor").select("*").eq("id",mfid)))[0];
  if(!mf)throw Error("Data matris tidak ditemukan");
  const jd=(await q(sb.from("jadwal_produksi").select("*").eq("id_jadwal",mf.id_jadwal)))[0]||{};
  const tgl=String(jd.tanggal_eksekusi||"").slice(0,10);
  if(tgl===hari)throw Error("Matris ini sudah berada di jadwal hari ini");
  const tr=await q(sb.from("detail_matris_transactional").select("*").eq("id_matris_factor",mf.id));
  const st=window.jadwalStatus(mf,tr,jd);
  if(!st.mv)throw Error("Matris ini tidak perlu dipindahkan");
  const tj=(await q(sb.from("jadwal_produksi").select("*").eq("tanggal_eksekusi",hari)))[0];
  if(tj&&(await q(sb.from("matris_factor").select("id").eq("id_jadwal",tj.id_jadwal).eq("id_matris",mf.id_matris))).length)
    throw Error("Matris "+mf.id_matris+" sudah ada di jadwal hari ini");
  const sisa=tr.map(t=>({t,rem:Math.max(0,(+t.Qty||0)-goodOf(t))})).filter(x=>x.rem>0);
  if(!sisa.length)throw Error("Tidak ada sisa target yang perlu dipindahkan");
  const daftar=sisa.map(x=>x.t.nama_item+" ("+x.rem+" pcs)").join("\n");
  const merah=st.k==="er";
  if(!confirm(merah?"Pindahkan "+mf.id_matris+" dari jadwal "+tgl+" ke jadwal hari ini ("+hari+")?\n\n"+daftar
    :"Pindahkan SISA target "+mf.id_matris+" ke jadwal hari ini ("+hari+")?\n\n"+daftar+"\n\nTarget di jadwal "+tgl+" akan disesuaikan menjadi jumlah yang sudah dikerjakan."))return;
  let jid=tj?.id_jadwal;
  if(!jid){const jp=await q(sb.from("jadwal_produksi").insert({tanggal_eksekusi:hari}).select("id_jadwal"));jid=jp[0]?.id_jadwal;if(!jid)throw Error("Gagal membuat jadwal hari ini")}
  if(merah){await q(sb.from("matris_factor").update({id_jadwal:jid}).eq("id",mf.id));return}
  // kuning: bagi target
  const dm=await q(sb.from("detail_matris").select("nama_item,qty_per_cetakan").eq("id_matris",mf.id_matris));
  const layer=+mf.jumlah_layer||1,qc=n=>+dm.find(d=>d.nama_item===n)?.qty_per_cetakan||1;
  const plong=a=>Math.max(0,...a.map(([n,v])=>Math.ceil(v/(qc(n)*layer))));
  const nf=(await q(sb.from("matris_factor").insert({id_jadwal:jid,id_matris:mf.id_matris,jumlah_layer:mf.jumlah_layer,target_punch:plong(sisa.map(x=>[x.t.nama_item,x.rem])),operator_1:null,operator_2:null}).select("id")))[0];
  try{
    await q(sb.from("detail_matris_transactional").insert(sisa.map(x=>({id_matris_factor:nf.id,nama_item:x.t.nama_item,Qty:x.rem,status:"Plan",last_punch_reference:0}))));
  }catch(e){await q(sb.from("matris_factor").delete().eq("id",nf.id));throw e}
  const tetap=[];
  for(const x of sisa){
    const t=x.t,kosong=(+t.Qty_hasil||0)===0&&(+t.not_good||0)===0;
    if(kosong)await q(sb.from("detail_matris_transactional").delete().eq("id",t.id));
    else{const g=goodOf(t);await q(sb.from("detail_matris_transactional").update({Qty:g}).eq("id",t.id));tetap.push([t.nama_item,g])}
  }
  for(const t of tr)if(!sisa.some(x=>x.t.id===t.id))tetap.push([t.nama_item,+t.Qty||0]);
  const tp=plong(tetap);
  if(tp>0)await q(sb.from("matris_factor").update({target_punch:tp}).eq("id",mf.id));
};
const dotL=c=>'<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:'+c+';margin-right:5px;vertical-align:middle"></span>';
patch("viewJadwal",[
  ['M.push({id:b.dataset.pick','M.unshift({id:b.dataset.pick'],
  ['start_time,actual_punch"','start_time,actual_punch,finish_time"'],
  ['"id_matris_factor,nama_item,Qty")','"id_matris_factor,nama_item,Qty,Qty_hasil,not_good")'],
  ['${esc(m.target_punch)}</td>','${esc(m.target_punch)}${jadwalInd(m,trBy[m.id]||[],j)}</td>'],
  ['<div id="jl" class="mu">Memuat…</div>','<div class="mu" style="font-size:.8rem;margin:0 0 8px;display:flex;gap:16px;flex-wrap:wrap"><span>'+dotL("var(--ok)")+'Target tercapai dan selesai</span><span>'+dotL("var(--ye)")+'Sudah dikerjakan, belum mencapai target</span><span>'+dotL("var(--er)")+'Belum dikerjakan</span></div><div id="jl" class="mu">Memuat…</div>'],
  ['if(b.dataset.e)openJ(b.dataset.e);','if(b.dataset.mv){moveToday(b.dataset.mv).then(loadJ).catch(e=>alert("Gagal memindahkan: "+(e.message||e)))}else if(b.dataset.e)openJ(b.dataset.e);']]);
patch("viewMatris",[['<div class="card" style="margin-top:16px"><h3>🕒 Log Perbaikan Matris</h3><div id="mg"></div></div>','<div id="mg" hidden></div>']]);

// ---------- Data Log: + Log Perbaikan Matris ----------
window.viewLogMatris=async()=>{
  $(VW).innerHTML='<div class="card">Memuat…</div>';
  let dt;try{dt=await fetchAll("downtime_matris")}catch(e){return errBox(e)}
  const dur=d=>{const a=tparse(d.timestamp_OFF),b=tparse(d.timestamp_ON);if(!a||!b)return"-";const m=Math.max(0,Math.round((b-a)/6e4));return m>=60?Math.floor(m/60)+" j "+m%60+" m":m+" m"};
  const raw=[...dt].sort((a,b)=>String(b.timestamp_OFF||"0").localeCompare(String(a.timestamp_OFF||"0"))).map(d=>({m:String(d.id_matris),age:Math.trunc(+d.punch_when_break)||0,off:String(d.timestamp_OFF||"-"),on:d.timestamp_ON?String(d.timestamp_ON):"Masih OFF",du:dur(d),k:d.keterangan||"-"}));
  $(VW).innerHTML=`<div class="card"><div class="tools"><h3 style="margin:0;flex:1;min-width:200px">🕒 Log Perbaikan Matris</h3><button class="btn" id="gx">⬇ Excel</button><button class="btn" id="gp">⬇ PDF</button></div>
  <div class="tools"><label class="mu">Dari <input type="date" id="gf"></label><label class="mu">Sampai <input type="date" id="gt"></label><input id="gm" placeholder="🔍 Kode matris / keterangan"><button class="btn" id="gr">Reset</button><span class="mu" id="gn"></span></div><div class="tw" id="gb"></div></div>`;
  const vis=()=>{const a=$("#gf").value,b=$("#gt").value,k=$("#gm").value.trim().toLowerCase();
    return raw.filter(r=>{const d=r.off.slice(0,10);return(!a||d>=a)&&(!b||d<=b)&&(!k||(r.m+" "+r.k).toLowerCase().includes(k))})};
  const draw=()=>{const v=vis();$("#gn").textContent=v.length+" baris";
    $("#gb").innerHTML=v.length?`<table><thead><tr><th>No</th><th>ID Matris</th><th>Umur Saat Rusak</th><th>Waktu OFF</th><th>Waktu ON</th><th>Durasi</th><th>Keterangan</th></tr></thead><tbody>${v.map((r,i)=>`<tr><td>${i+1}</td><td><b>${esc(r.m)}</b></td><td>${r.age.toLocaleString("id-ID")} plong</td><td>${esc(r.off)}</td><td>${r.on==="Masih OFF"?'<span style="color:var(--er)">⚠️ Masih OFF</span>':esc(r.on)}</td><td>${r.du}</td><td style="white-space:normal;min-width:220px">${esc(r.k)}</td></tr>`).join("")}</tbody></table>`:'<div class="mu" style="padding:12px">Tidak ada data sesuai filter.</div>'};
  ["gf","gt","gm"].forEach(i=>$("#"+i).oninput=draw);$("#gr").onclick=()=>{["gf","gt","gm"].forEach(i=>$("#"+i).value="");draw()};
  const H=["No","ID Matris","Umur Saat Rusak (plong)","Waktu OFF","Waktu ON","Durasi","Keterangan"],rows=()=>vis().map((r,i)=>[i+1,r.m,r.age,r.off,r.on,r.du,r.k]);
  $("#gx").onclick=()=>{if(!vis().length)return alert("Tidak ada data");exportXlsx("log_perbaikan_matris_"+today(),H,rows())};
  $("#gp").onclick=()=>{if(!vis().length)return alert("Tidak ada data");exportPdf("Log Perbaikan Matris",($("#gf").value||"awal")+" s/d "+($("#gt").value||"sekarang"),H,rows())};
  draw();
};

window.viewLogPause=async()=>{
  $(VW).innerHTML='<div class="card">Memuat…</div>';
  let pr;try{pr=await fetchAll("pause_reason")}catch(e){return errBox(e)}
  const dt=v=>v?String(v).replace("T"," ").slice(0,19):"-";
  const raw=[...pr].sort((a,b)=>String(b.start||"0").localeCompare(String(a.start||"0"))).map(p=>{
    const a=tparse(p.start),e=tparse(p.end),sec=+p.total_time>0?+p.total_time:(a&&e?Math.round((e-a)/1000):0);
    return{j:String(p.id_jadwal||"-"),m:String(p.id_matris||"-"),r:p.alasan_pause||"-",k:p.keterangan||"-",a:dt(p.start),b:p.end?dt(p.end):"Berjalan",sec,d:p.end?fmtW(sec):"Berjalan"}});
  $(VW).innerHTML=`<div class="card"><div class="tools"><h3 style="margin:0;flex:1;min-width:200px">⏸️ Log Pause</h3><button class="btn" id="zx">⬇ Excel</button><button class="btn" id="zp">⬇ PDF</button></div>
  <div class="tools"><label class="mu">Dari <input type="date" id="zf"></label><label class="mu">Sampai <input type="date" id="zt"></label><input id="zm" placeholder="🔍 Matris / alasan / keterangan"><button class="btn" id="zr">Reset</button><span class="mu" id="zn"></span></div><div class="tw" id="zb"></div></div>`;
  const vis=()=>{const a=$("#zf").value,b=$("#zt").value,k=$("#zm").value.trim().toLowerCase();
    return raw.filter(r=>{const d=r.a.slice(0,10);return(!a||d>=a)&&(!b||d<=b)&&(!k||(r.m+" "+r.r+" "+r.k).toLowerCase().includes(k))})};
  const draw=()=>{const v=vis(),tot=v.reduce((s,r)=>s+r.sec,0);$("#zn").textContent=v.length+" pause · total "+fmtW(tot);
    $("#zb").innerHTML=v.length?`<table><thead><tr><th>No</th><th>ID Jadwal</th><th>Matris</th><th>Alasan</th><th>Keterangan</th><th>Mulai</th><th>Selesai</th><th>Durasi</th></tr></thead><tbody>${v.map((r,i)=>`<tr><td>${i+1}</td><td>${esc(r.j)}</td><td><b>${esc(r.m)}</b></td><td>${esc(r.r)}</td><td style="white-space:normal;min-width:180px">${esc(r.k)}</td><td>${esc(r.a)}</td><td>${r.b==="Berjalan"?'<span style="color:var(--wa)">Berjalan</span>':esc(r.b)}</td><td>${esc(r.d)}</td></tr>`).join("")}</tbody></table>`:'<div class="mu" style="padding:12px">Tidak ada data sesuai filter.</div>'};
  ["zf","zt","zm"].forEach(i=>$("#"+i).oninput=draw);$("#zr").onclick=()=>{["zf","zt","zm"].forEach(i=>$("#"+i).value="");draw()};
  const H=["No","ID Jadwal","Matris","Alasan","Keterangan","Mulai","Selesai","Durasi"],rows=()=>vis().map((r,i)=>[i+1,r.j,r.m,r.r,r.k,r.a,r.b,r.d]);
  $("#zx").onclick=()=>{if(!vis().length)return alert("Tidak ada data");exportXlsx("log_pause_"+today(),H,rows())};
  $("#zp").onclick=()=>{if(!vis().length)return alert("Tidak ada data");exportPdf("Log Pause",($("#zf").value||"awal")+" s/d "+($("#zt").value||"sekarang"),H,rows())};
  draw();
};

// ---------- Analytics: satu halaman penuh dengan filter bersama ----------
window.anaPage=async()=>{
  $("#view").innerHTML='<div class="card">Memuat data analytics…</div>';
  let lg,jp,mf,tr,pr,lo,es;
  try{[lg,jp,mf,tr,pr,lo,es]=await Promise.all([fetchAll("log_every_15m","tanggal,id_jadwal,id_matris,jumlah"),fetchAll("jadwal_produksi"),fetchAll("matris_factor","id,id_jadwal,actual_runtime,actual_idle,actual_tool_prep"),fetchAll("detail_matris_transactional","id_matris_factor,Qty_hasil"),fetchAll("pause_reason"),fetchAll("log_performa_operator"),q(sb.from("employee").select("Nama,Departemen"))])}
  catch(e){return errBox(e)}
  const pm={};lg.forEach(l=>{const t=String(l.tanggal||"").slice(0,10),k=t+"_"+l.id_jadwal+"_"+l.id_matris,v=Math.trunc(+l.jumlah)||0;if(t&&l.id_jadwal&&l.id_matris&&(!pm[k]||v>pm[k].v))pm[k]={t,v}});
  const P=Object.values(pm),jm={};jp.forEach(j=>jm[j.id_jadwal]=String(j.tanggal_eksekusi||"").slice(0,10));
  const fm={};mf.forEach(m=>{if(jm[m.id_jadwal])fm[m.id]=jm[m.id_jadwal]});
  const PR=tr.map(t=>({t:fm[t.id_matris_factor],v:Math.trunc(+t.Qty_hasil)||0})).filter(r=>r.t&&r.v>0);
  const RT=mf.map(m=>({t:jm[m.id_jadwal],rt:(+m.actual_runtime||0)/60,it:(+m.actual_idle||0)/60,tp:(+m.actual_tool_prep||0)/60})).filter(r=>r.t);
  const PZ=pr.filter(p=>p.start&&(+p.total_time||0)>0).map(p=>({t:String(p.start).replace("T"," ").slice(0,10),k:p.alasan_pause||"Tanpa Keterangan",v:(+p.total_time)/60}));
  const names=[...new Set([...es.filter(e=>e.Nama&&["Produksi","Fabrikasi"].includes(e.Departemen)).map(e=>String(e.Nama).trim()),...lo.map(r=>String(r.nama_operator||"").trim()).filter(Boolean)])].sort();
  const y=new Date().getFullYear(),cd='style="background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:16px;min-width:0"';
  $("#view").innerHTML=`<div class="card"><div class="tools"><h3 style="margin:0;flex:1;min-width:160px">📊 Analytics</h3>
    <select id="an_m" class="btn"><option value="d">Harian (Senin–Sabtu)</option><option value="w">Mingguan (per bulan)</option><option value="m">Bulanan (per tahun)</option></select>
    <input type="date" id="an_d" value="${today()}"><select id="an_bl" class="btn" style="display:none">${monthOpts()}</select><input type="number" id="an_y" value="${y}" style="width:90px;display:none">
    <select id="an_n" class="btn"><option value="">Karyawan (Man Power)</option>${names.map(n=>`<option>${esc(n)}</option>`).join("")}</select></div></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:16px;margin-top:16px">
    <div ${cd}><h3>📉 Total Punch (plong)</h3><div id="an1"></div></div><div ${cd}><h3>📈 Produksi (pcs)</h3><div id="an2"></div></div>
    <div ${cd}><h3>⏱️ Runtime vs Non-Produktif</h3><div id="an3"></div></div><div ${cd}><h3>🚧 Analisis Problem (menit)</h3><div id="an4"></div></div>
    <div ${cd} id="an5c"><h3>👷 Man Power (% performa)</h3><div id="an5"></div></div></div>`;
  const bk=()=>{const m=$("#an_m").value,yy=$("#an_y").value;
    if(m==="d"){const d0=new Date($("#an_d").value+"T00:00"),mon=new Date(d0);mon.setDate(d0.getDate()-((d0.getDay()+6)%7));const e=new Date(mon);e.setDate(mon.getDate()+5);
      return{b:HARI.map((l,i)=>{const x=new Date(mon);x.setDate(mon.getDate()+i);const k=ymd(x);return{l:l.slice(0,3)+" "+k.slice(8),f:t=>t===k}}),a:ymd(mon),z:ymd(e)}}
    if(m==="w"){const pre=yy+"-"+pad($("#an_bl").value);return{b:[0,1,2,3].map(i=>({l:"Minggu "+(i+1),f:t=>t.startsWith(pre)&&wkOf(+t.slice(8,10))===i})),a:pre+"-01",z:pre+"-31"}}
    return{b:BLN.map((l,i)=>({l:l.slice(0,3),f:t=>t.startsWith(yy+"-"+pad(i+1))})),a:yy+"-01-01",z:yy+"-12-31"}};
  const draw=()=>{
    const{b,a,z}=bk(),agg=r=>b.map(x=>({l:x.l,v:sumBy(r,e=>x.f(e.t))})),div=$("#an_m").value==="m"?60:1;
    box($("#an1"),agg(P),"#fd7e14","punch");box($("#an2"),agg(PR),"#28a745","produksi");
    sbox($("#an3"),b.map(x=>{const s=k=>RT.filter(r=>x.f(r.t)).reduce((u,r)=>u+r[k],0)/div;return{l:x.l,it:s("it"),tp:s("tp"),rt:s("rt")}}),"runtime",div===60?"jam":"menit");
    const g={};PZ.filter(r=>r.t>=a&&r.t<=z).forEach(r=>g[r.k]=(g[r.k]||0)+r.v);
    box($("#an4"),Object.entries(g).sort((u,w)=>w[1]-u[1]).map(([l,v])=>({l,v})),"#e74c3c","problem",true);
    const n=$("#an_n").value;
    if(!n){$("#an5").innerHTML='<div class="mu" style="padding:8px">Pilih nama karyawan di filter atas.</div>';return}
    const h={};lo.filter(x=>String(x.nama_operator).trim()===n&&String(x.tanggal).slice(0,10)>=a&&String(x.tanggal).slice(0,10)<=z).forEach(x=>{const t=String(x.tanggal).slice(0,10),e=h[t]??={g:0,t:0,p:[]};e.g+=+x.total_good||0;e.t+=+x.total_target||0;e.p.push(+x.persentase_performa||0)});
    box($("#an5"),Object.keys(h).sort().map(t=>({l:t.slice(5),v:h[t].t>0?h[t].g/h[t].t*100:h[t].p.reduce((u,w)=>u+w,0)/h[t].p.length})),"#28a745","man_power_"+n.replace(/\s+/g,"_"));
  };
  ["an_m","an_d","an_bl","an_y","an_n"].forEach(i=>$("#"+i).onchange=()=>{const m=$("#an_m").value;
    $("#an_d").style.display=m==="d"?"":"none";$("#an_bl").style.display=m==="w"?"":"none";$("#an_y").style.display=m==="d"?"none":"";draw()});
  draw();
};
// routing: Analytics satu halaman, Data Log + tab Log Perbaikan
const prevGo=go;
go=id=>{
  if(id!=="ana"&&id!=="dlog")return prevGo(id);
  VW="#view";timers.forEach(clearInterval);timers=[];$(VW).onclick=null;
  document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("on",x.dataset.id===id));
  if(id==="ana")anaPage();else subTabs("#view",[["📁 Log Laporan",viewLaporan],["⏱️ Log Progress",viewLog15],["🕒 Log Perbaikan Matris",viewLogMatris],["⏸️ Log Pause",viewLogPause]]);
};

// ---------- Laman operator: huruf besar + runtime / idle / tool prep ----------
document.head.insertAdjacentHTML("beforeend",`<style>
#op_body .card{padding:28px}#op_body .card h3{font-size:2.2rem;margin-bottom:16px}#op_body p{font-size:1.9rem;line-height:1.4}
#op_body .btn,#op_body select,#op_body input{font-size:1.6rem;min-height:76px;padding:12px 26px;border-radius:12px}
#op_body .btn[data-op]{font-size:1.8rem}#op_body .tools{gap:16px;margin-bottom:16px}#op_body .mu{font-size:1.3rem}
#ml .tw{max-height:calc(100vh - 200px)}
#op_stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-bottom:18px}
#op_stats .k{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:16px;text-align:center}
#op_stats .k b{display:block;font-size:2.6rem;line-height:1.15}#op_stats .k span{color:var(--mu);font-size:1.15rem}
</style>`);
let sh="";
setInterval(()=>{
  const b=document.getElementById("op_body");if(!b)return;
  let el=document.getElementById("op_stats");if(!el){el=document.createElement("div");el.id="op_stats";b.prepend(el);sh=""}
  const s=stateNow(),L=lastTot(),rt=L?L.rt:0,it=L?L.it:0,tp=L?L.tp:0,ef=rt>0?Math.round(Math.max(0,Math.min(100,(1-it/rt)*100))):0;
  const k=(l,v,c)=>`<div class="k"><span>${l}</span><b${c?` style="color:${c}"`:""}>${v}</b></div>`;
  const h=k("Status Mesin",s.t,s.c)+k("Total Plong",(S.cycle||S.dbCycle)+"")+k("Runtime",fmtW(rt))+k("Idle Time",fmtW(it),"var(--ye)")+k("Tool Prep",fmtW(tp),C.tool)+k("Efisiensi",ef+"%");
  if(h!==sh){sh=h;el.innerHTML=h}
},1000);
go("dash");
})();
