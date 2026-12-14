const app=document.querySelector('#app'), nav=document.querySelector('#nav');
const weekdays=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const mondayFirst=[1,2,3,4,5,6,0];
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp'+n.toLocaleString('id-ID'), stamp=n=>new Date(n).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'});
const formatRating=new Intl.NumberFormat('id-ID',{minimumFractionDigits:1,maximumFractionDigits:1});
let state, position, lastShop, timer, stopOrderRefresh, renderId=0, orderFilter='Semua';
const search={text:'',area:'',sort:''};
function notice(text){document.querySelector('#notice').textContent=text;clearTimeout(timer);timer=setTimeout(()=>document.querySelector('#notice').textContent='',4500)}
async function api(path,data){
  const headers={'X-Halo-Portal':'customer'};
  const options=data===undefined?{cache:'no-store',headers}:{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(data)};
  const res=await fetch('/api/'+path,options),result=await res.json();
  if(!res.ok)throw Error(result.error||'Permintaan gagal.');
  return result;
}
function link(page,text,cls=''){return '<a class="'+cls+'" href="#'+page+'">'+text+'</a>'}
function field(name,title,type='text',value='',attrs='required'){return '<label>'+title+'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+attrs+'></label>'}
function go(page){if(location.hash==='#'+page)render();else location.hash=page}
function formData(f){return Object.fromEntries(new FormData(f))}
function bindForm(id,fn){const f=document.querySelector('#'+id);f.onsubmit=async ev=>{ev.preventDefault();const button=f.querySelector('[type=submit]');button.disabled=true;const error=f.querySelector('[role=alert]');error.textContent='';try{await fn(formData(f),f)}catch(ex){error.textContent=ex.message}finally{button.disabled=false}}}
const submit=text=>'<p class="err" role="alert"></p><button type="submit" class="primary">'+text+'</button>';
function menu(){
  nav.innerHTML=link('home','Jelajahi')+(state.user?link('orders','Pesanan')+'<button id="logout">Keluar</button>':link('login','Masuk pembeli','btn soft'));
  if(state.user)document.querySelector('#logout').onclick=async()=>{try{await api('logout',{});lastShop=null;orderFilter='Semua';go('home')}catch(ex){notice(ex.message)}};
}
function shopPhoto(s){return s.photo_url||'/photos/'+s.photo+'.jpg'}
function ratingLabel(s){
  if(!s.review_count)return '<span class="muted">Belum ada ulasan</span>';
  return '<strong class="ratingScore"><span aria-hidden="true">★ </span>'+formatRating.format(s.rating)+'</strong> <span class="muted">('+s.review_count+' ulasan)</span>';
}
function stars(rating){
  return '<span class="ratingScore ratingStars" role="img" aria-label="'+rating+' dari 5 bintang">'+'★'.repeat(rating)+'☆'.repeat(5-rating)+'</span>';
}
function mapsLink(s,text='Buka di Google Maps'){
  const query=Number.isFinite(s.lat)&&Number.isFinite(s.lon)?[s.lat,s.lon].join(','):s.address;
  const url=new URL('https://www.google.com/maps/search/');
  url.search=new URLSearchParams({api:'1',query});
  return '<a href="'+e(url)+'" target="_blank" rel="noopener noreferrer">'+e(text)+'</a>';
}
function distance(s){
  if(!position||s.lat==null||s.lon==null)return Infinity;
  const rad=n=>n*Math.PI/180,[lat,lon]=position;
  const a=Math.sin(rad(s.lat-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(s.lat))*Math.sin(rad(s.lon-lon)/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,a)));
}
function startingPrice(s){return s.services.length?Math.min(...s.services.map(x=>x.price))+state.fee:Infinity}
function compareShops(a,b){
  if(search.sort==='rating')return (b.rating??0)-(a.rating??0)||b.review_count-a.review_count||a.id-b.id;
  if(search.sort==='price')return startingPrice(a)-startingPrice(b)||a.id-b.id;
  return (position?distance(a)-distance(b):0)||a.id-b.id;
}
function shopCard(s){
  const km=distance(s), price=startingPrice(s);
  return '<article class="card"><img alt="" loading="lazy" src="'+e(shopPhoto(s))+'"><div class="inner"><small>'+e(s.category)+' · '+e(s.area)+'</small><h3>'+e(s.name)+'</h3><small>'+ratingLabel(s)+'</small>'+
    (position?'<small>'+(Number.isFinite(km)?km.toFixed(1)+' km':'Jarak belum tersedia')+'</small>':'')+
    '<p>'+(Number.isFinite(price)?'Mulai <b>'+rp(price)+'</b>':'Belum ada layanan aktif')+'</p><div class="actions">'+link('salon/'+s.id,'Lihat layanan')+mapsLink(s,'Maps')+'</div></div></article>';
}
function home(){
  const areas=[...new Set(state.shops.map(s=>s.area))].sort();
  const sorts=[['',position?'Terdekat':'Bawaan'],['rating','Rating tertinggi'],['price','Harga terendah']];
  app.innerHTML='<div class="hero"><h1>Temukan salon yang ngerti gayamu.</h1><div class="actions portalActions">'+(state.user?link('orders','Pesanan saya','btn primary'):link('login','Masuk pembeli','btn primary'))+'<a href="/mitra" class="btn soft">Masuk mitra</a></div><div class="filters"><label>Cari salon atau layanan<input id="query" type="search" placeholder="Wolf cut, barbershop, Darmo…" value="'+e(search.text)+'"></label><label>Wilayah<select id="area"><option value="">Semua wilayah</option>'+areas.map(a=>'<option '+(a===search.area?'selected':'')+'>'+e(a)+'</option>').join('')+'</select></label><button class="soft" id="near">'+(position?'Matikan lokasi':'Salon terdekat')+'</button></div></div><div class="row catalogControls"><h2>Jelajahi salon</h2><label>Urutkan<select id="sort">'+sorts.map(([value,label])=>'<option value="'+value+'" '+(value===search.sort?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div><div id="results"></div>';
  const list=()=>{
    const words=search.text.toLowerCase().trim().split(/\s+/);
    const shops=state.shops.filter(s=>(!search.area||s.area===search.area)&&words.every(w=>[s.name,s.area,s.category,s.address,...s.services.flatMap(x=>[x.name,x.description])].join(' ').toLowerCase().includes(w))).sort(compareShops);
    document.querySelector('#results').innerHTML='<small>'+shops.length+' salon'+(position&&!search.sort?' · Diurutkan berdasarkan jarak garis lurus':'')+'</small>'+(shops.length?'<div class="grid">'+shops.map(shopCard).join('')+'</div><small>Harga mulai sudah termasuk biaya platform untuk satu pesanan.</small>':'<div class="box">Belum ada hasil. Coba kata lain atau pilih semua wilayah.</div>');
  };
  document.querySelector('#query').oninput=ev=>{search.text=ev.target.value;list()};document.querySelector('#area').onchange=ev=>{search.area=ev.target.value;list()};
  document.querySelector('#sort').onchange=ev=>{search.sort=ev.target.value;list()};
  document.querySelector('#near').onclick=()=>{if(position){position=null;home();return}if(!navigator.geolocation){notice('Lokasi tidak tersedia. Gunakan filter wilayah.');return}navigator.geolocation.getCurrentPosition(p=>{position=[p.coords.latitude,p.coords.longitude];search.sort='';if(!location.hash||location.hash==='#home')home()},()=>notice('Lokasi belum tersedia. Izinkan lokasi atau pilih wilayah.'),{timeout:10000,maximumAge:60000})};list()
}
function clock(minutes){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function hoursLabel(day){return day?clock(day.opens)+'–'+clock(day.closes):'Tutup'}
function publicSchedule(hours){
  return '<details class="box"><summary>Jam operasional (WIB)</summary><dl class="hoursList">'+
    mondayFirst.map(day=>'<div><dt>'+weekdays[day]+'</dt><dd>'+hoursLabel(hours[day])+'</dd></div>').join('')+'</dl></details>';
}
function auth(reg){
  app.innerHTML='<section class="box narrow"><img class="authMark" src="/brand/h.png" alt="HaloBook"><h1>'+(reg?'Daftar pembeli':'Masuk pembeli')+'</h1><form id="auth">'+(reg?field('name','Nama'):'')+field('email','Email','email','','required autocomplete=username')+field('password','Password','password','',reg?'required minlength=8 maxlength=128 autocomplete=new-password':'required autocomplete=current-password')+submit(reg?'Daftar':'Masuk')+'</form><p>'+(reg?link('login','Sudah punya akun? Masuk'):link('register','Belum punya akun? Daftar'))+'</p><a href="/mitra">Masuk sebagai mitra</a></section>';
  bindForm('auth',async b=>{
    await api(reg?'register':'login',{...b,role:'customer'});
    go(lastShop?'salon/'+lastShop:'home');
  });
}
async function showReviews(shopId){
  const list=document.querySelector('#salon-reviews');
  try{
    const reviews=await api('shops/'+shopId+'/reviews');
    if(!list.isConnected)return;
    list.innerHTML=reviews.map(r=>'<article class="line reviewEntry"><div class="row"><strong>'+e(r.reviewer)+'</strong>'+stars(r.rating)+'</div>'+
      (r.comment?'<p>'+e(r.comment)+'</p>':'')+'<small>'+e(new Date(r.created).toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium'}))+'</small></article>').join('')||'<p class="muted">Belum ada ulasan dari pembeli.</p>';
  }catch(ex){if(list.isConnected)list.textContent=ex.message}
}
function salon(id){
  const s=state.shops.find(x=>x.id===id);if(!s){app.textContent='Salon tidak ditemukan.';return}lastShop=id;
  const serviceOptions=s.services.map(x=>'<label class="line check"><input type="checkbox" name="svc" value="'+x.id+'"><span class="serviceInfo">'+(x.photo_url?'<img class="servicePhoto" loading="lazy" src="'+e(x.photo_url)+'" alt="">':'')+'<span>'+e(x.name)+' · '+rp(x.price)+'<br><small>'+x.minutes+' menit'+(x.description?' · '+e(x.description):'')+'</small></span></span></label>').join('');
  const booking=serviceOptions?'<form id="booking" class="box"><h2>Layanan & jadwal</h2>'+serviceOptions+'<div class="cols">'+field('date','Tanggal','date','','required min="'+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jakarta'})+'"')+'<label>Jam mulai (WIB)<select name="time" required disabled><option value="">'+(state.user?'Pilih layanan dan tanggal':'Masuk untuk melihat jam')+'</option></select></label></div><p id="day-hours" class="muted" role="status"></p><div id="quote"></div>'+(state.user?submit('Ajukan booking'):link('login','Masuk untuk memesan','btn primary'))+'</form>':'<p class="box">Salon ini belum punya layanan aktif.</p>';
  app.innerHTML=link('home','Kembali ke pencarian')+'<img class="topPhoto" src="'+e(shopPhoto(s))+'" alt=""><small>'+e(s.category)+' · '+e(s.area)+'</small><h1>'+e(s.name)+'</h1><p>'+ratingLabel(s)+'</p><p>'+mapsLink(s,s.address)+'</p>'+publicSchedule(s.hours)+booking+'<section class="box"><h2>Ulasan terbaru</h2><div id="salon-reviews"><p class="muted">Memuat ulasan…</p></div></section>';
  showReviews(id);
  if(!serviceOptions)return;
  const f=document.querySelector('#booking'), selected=()=>s.services.filter(x=>f.querySelector('[value="'+x.id+'"][name=svc]').checked);
  function quote(){const items=selected(),sum=items.reduce((a,x)=>a+x.price,0);document.querySelector('#quote').innerHTML='<p>Harga layanan '+rp(sum)+'<br>Biaya platform '+rp(items.length?state.fee:0)+'<br><b>Total pelanggan '+rp(items.length?sum+state.fee:0)+'</b></p>';if(f.querySelector('[type=submit]'))f.querySelector('[type=submit]').disabled=!items.length}
  let availabilityRequest=0;
  async function availability(){
    const date=f.elements.date.valueAsDate;
    const dayText=f.querySelector('#day-hours');
    if(date){
      const weekday=date.getUTCDay(), hours=s.hours[weekday];
      dayText.textContent=weekdays[weekday]+' · '+hoursLabel(hours)+(hours?' WIB':'');
    }else dayText.textContent='';
    if(state.user?.role!=='customer')return;
    const request=++availabilityRequest,chosen=selected(),slot=f.elements.time,button=f.querySelector('[type=submit]');
    button.disabled=true;slot.disabled=true;slot.replaceChildren(new Option('Pilih layanan dan tanggal',''));
    if(!chosen.length||!f.elements.date.value)return;
    try{
      const times=await api('times',{shop:id,date:f.elements.date.value,minutes:chosen.reduce((a,x)=>a+x.minutes,0)});
      if(request!==availabilityRequest)return;
      slot.replaceChildren(...(times.length?times.map(t=>new Option(t,t)):[new Option('Tidak ada jam tersedia','')]));
      slot.disabled=!times.length;button.disabled=!times.length;
    }catch(ex){if(request===availabilityRequest)notice(ex.message)}
  }
  f.onchange=event=>{if(event.target.name!=='time'){quote();availability()}};quote();availability();let key=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  if(state.user?.role==='customer')bindForm('booking',async b=>{
    const items=selected();
    const booking=await api('book',{shop:id,ids:items.map(x=>x.id),date:b.date,time:b.time,key,minutes:items.reduce((a,x)=>a+x.minutes,0),total:items.reduce((a,x)=>a+x.price,state.fee)});
    orderFilter='Semua';
    notice('Booking HB-'+booking.id+' diajukan. Menunggu konfirmasi salon.');
    go('orders');
  });else f.onsubmit=ev=>ev.preventDefault();
}
async function orders(pageId){
  let rows=await api('orders');if(pageId!==renderId)return;
  const statuses=['Semua','Menunggu','Perlu Konfirmasi','Diterima','Ditolak','Dibatalkan','Selesai'];
  app.innerHTML='<div class="row"><h1>Pesanan saya</h1><button id="refresh">Perbarui</button></div><label>Status<select id="status">'+statuses.map(x=>'<option '+(x===orderFilter?'selected':'')+'>'+x+'</option>').join('')+'</select></label><div id="orderlist"></div>';
  const list=document.querySelector('#orderlist'), refresh=document.querySelector('#refresh');
  let refreshing=false;
  function canRefresh(manual){
    return pageId===renderId&&!list.querySelector('[data-next]:disabled, [data-review] [type=submit]:disabled')&&
      (manual||(!document.hidden&&!list.querySelector('details.orderReview[open]')));
  }
  async function refreshOrders(manual=false){
    if(refreshing||!canRefresh(manual))return;
    refreshing=true;
    if(manual)refresh.disabled=true;
    try{
      const updated=await api('orders');
      if(canRefresh(manual)&&JSON.stringify(rows)!==JSON.stringify(updated)){rows=updated;draw()}
    }catch(ex){if(manual&&pageId===renderId)notice(ex.message)}
    finally{refreshing=false;refresh.disabled=false}
  }
  function draw(){
    list.innerHTML=rows.filter(b=>orderFilter==='Semua'||orderFilter===b.status).map(b=>{
      let actions='';
      const proposed=b.status==='Perlu Konfirmasi';
      if(b.status==='Menunggu')actions=act(b,'Dibatalkan','Batalkan pesanan');
      if(proposed)actions=act(b,'Diterima','Terima jadwal','primary')+act(b,'Dibatalkan','Tolak usulan jadwal');
      return '<article class="box'+(proposed?' proposedOrder':'')+'"><div class="row"><small>HB-'+b.id+'</small><span class="tag">'+e(b.status)+'</span></div><h3>'+e(b.shop_name)+'</h3><p>'+(proposed?'<strong>Jadwal usulan</strong> · ':'')+stamp(b.start)+' WIB · '+((b.end-b.start)/60000)+' menit</p>'+b.items.map(x=>'<div class="row"><span>'+e(x.name)+'</span><b>'+rp(x.price)+'</b></div>').join('')+'<div class="line">Biaya platform '+rp(b.fee)+'</div><b>Total pelanggan '+rp(b.subtotal+b.fee)+'</b>'+(b.reason?'<p class="muted">'+e(b.reason)+'</p>':'')+(actions?'<div class="actions orderActions">'+actions+'</div>':'')+(b.status==='Selesai'?orderReview(b):'')+'</article>';
    }).join('')||'<div class="box">Belum ada pesanan untuk status ini.</div>';
    list.querySelectorAll('[data-next]').forEach(btn=>btn.onclick=async()=>{
      const question=btn.textContent==='Tolak usulan jadwal'?'Tolak usulan jadwal dan batalkan pesanan HB-':btn.textContent+' untuk pesanan HB-';
      if(!confirm(question+btn.dataset.id+'?'))return;
      btn.disabled=true;
      try{await api('status',{id:Number(btn.dataset.id),status:btn.dataset.next});notice('Status pesanan diperbarui.');render()}
      catch(ex){notice(ex.message);btn.disabled=false}
    });
    list.querySelectorAll('[data-review]').forEach(form=>bindForm(form.id,async b=>{
      await api('review',{id:Number(form.dataset.review),rating:Number(b.rating),comment:b.comment});
      notice('Ulasan diterbitkan.');render();
    }));
  }
  function act(b,status,label,cls=''){return '<button class="'+cls+'" data-id="'+b.id+'" data-next="'+status+'">'+label+'</button>'}
  document.querySelector('#status').onchange=ev=>{orderFilter=ev.target.value;draw()};
  refresh.onclick=()=>refreshOrders(true);
  draw();
  const poll=()=>refreshOrders();
  const interval=setInterval(poll,5000);
  document.addEventListener('visibilitychange',poll);
  stopOrderRefresh=()=>{
    clearInterval(interval);
    document.removeEventListener('visibilitychange',poll);
  };
}
function orderReview(b){
  if(b.rating)return '<div class="orderReview"><b>Ulasanmu</b> '+stars(b.rating)+(b.review_comment?'<p>'+e(b.review_comment)+'</p>':'')+'</div>';
  return '<details class="orderReview"><summary>Beri rating</summary><form id="review-'+b.id+'" data-review="'+b.id+'">'+
    '<label>Rating<select name="rating" required><option value="">Pilih jumlah bintang</option>'+[5,4,3,2,1].map(r=>'<option value="'+r+'">'+r+' bintang</option>').join('')+'</select></label>'+
    '<label>Ulasan (opsional)<textarea name="comment" maxlength="500" rows="3"></textarea></label><small>Rating, ulasan, dan nama depanmu akan tampil di halaman salon.</small>'+submit('Kirim ulasan')+'</form></details>';
}
async function render(){
  stopOrderRefresh?.();stopOrderRefresh=undefined;
  const id=++renderId;
  const [page,arg]=location.hash.slice(1).split('/');
  if(page==='studio'){location.replace('/mitra');return}
  try{
    const data=await api('home');if(id!==renderId)return;
    state=data;menu();
    if(!state.user&&['login','register','orders'].includes(page))auth(page==='register');
    else if(page==='salon')salon(Number(arg));
    else if(page==='orders')await orders(id);
    else home();
  }catch(ex){if(id===renderId){app.textContent=ex.message;notice(ex.message)}}
}
window.onhashchange=()=>{scrollTo(0,0);render()};render();
