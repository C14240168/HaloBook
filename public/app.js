const app=document.querySelector('#app'), nav=document.querySelector('#nav');
const weekdays=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const mondayFirst=[1,2,3,4,5,6,0];
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp'+n.toLocaleString('id-ID'), stamp=n=>new Date(n).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'});
const formatRating=new Intl.NumberFormat('id-ID',{minimumFractionDigits:1,maximumFractionDigits:1});
const dayInJakarta=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'});
const dateLabel=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'full'});
let state, position, lastShop, timer, stopOrderRefresh, renderId=0, loginNext, bookingDraft, orderTab='active';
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
function bindForm(id,fn){const f=document.querySelector('#'+id);f.onsubmit=async ev=>{ev.preventDefault();const button=f.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;const error=f.querySelector('[role=alert]');error.textContent='';try{await fn(formData(f),f)}catch(ex){error.textContent=ex.message}finally{button.disabled=false}}}
const submit=text=>'<p class="err" role="alert"></p><button type="submit" class="primary">'+text+'</button>';
function menu(page){
  const secondary=page&&!['home','login','register'].includes(page);
  document.body.classList.toggle('buyer-flow',Boolean(secondary));
  nav.innerHTML=link('search','Jelajahi')+(state.user?link('orders','Pesanan')+(secondary?link('profile','Profil'):'')+'<button id="logout">Keluar</button>':link('login','Masuk pembeli','btn soft'));
  if(state.user)document.querySelector('#logout').onclick=logout;
}
async function logout(){
  try{
    await api('logout',{});
    saveDraft(null);lastShop=null;loginNext=null;orderTab='active';go('home');
  }catch(ex){notice(ex.message)}
}
function buyerScreen(title,back,content,action=''){
  app.innerHTML='<section class="buyerScreen"><div class="buyerHeading"><a class="backLink" href="#'+back+'" aria-label="Kembali">‹</a><h1>'+title+'</h1>'+action+'</div>'+content+'</section>';
}
function shopPhoto(s){return s.photo_url||'/photos/'+s.photo+'.jpg'}
function ratingLabel(s){
  const count=s.review_count||0;
  return '<strong class="ratingScore" aria-label="'+(count?formatRating.format(s.rating):'0')+' dari 5 bintang">'+(count?'★ '+formatRating.format(s.rating):'☆ 0')+'</strong> <span class="muted">('+count+' ulasan)</span>';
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
function salonPhone(s){
  if(!s.phone)return '';
  if(s.phone.includes('x'))return '<p class="muted">Telepon contoh '+e(s.phone)+'</p>';
  const number=s.phone.replace(/[^\d+]/g,'');
  return '<p><a href="tel:'+e(number)+'" aria-label="Telepon '+e(s.name)+'">'+e(s.phone)+'</a></p>';
}
function distance(s){
  if(!position||s.lat==null||s.lon==null)return Infinity;
  const rad=n=>n*Math.PI/180,[lat,lon]=position;
  const a=Math.sin(rad(s.lat-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(s.lat))*Math.sin(rad(s.lon-lon)/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,a)));
}
function startingPrice(s){return s.services.length?Math.min(...s.services.map(x=>x.price))+state.fee:Infinity}
function compareShops(a,b){
  if(search.sort==='rating'||search.sort==='rating-low'){
    const difference=(a.rating??0)-(b.rating??0);
    return (search.sort==='rating-low'?difference:-difference)||b.review_count-a.review_count||a.id-b.id;
  }
  if(search.sort==='price'||search.sort==='price-high'){
    const aPrice=startingPrice(a), bPrice=startingPrice(b);
    const descending=search.sort==='price-high'&&Number.isFinite(aPrice)&&Number.isFinite(bPrice);
    return (descending?bPrice-aPrice:aPrice-bPrice)||a.id-b.id;
  }
  return (position?distance(a)-distance(b):0)||a.id-b.id;
}
function shopCard(s){
  const km=distance(s), price=startingPrice(s);
  return '<article class="card"><img alt="" loading="lazy" src="'+e(shopPhoto(s))+'"><div class="inner"><small>'+e(s.category)+' · '+e(s.area)+'</small><h3>'+e(s.name)+'</h3><small>'+ratingLabel(s)+'</small>'+
    (position?'<small>'+(Number.isFinite(km)?km.toFixed(1)+' km':'Jarak belum tersedia')+'</small>':'')+
    '<p>'+(Number.isFinite(price)?'Mulai <b>'+rp(price)+'</b>':'Belum ada layanan aktif')+'</p><div class="actions">'+link('salon/'+s.id,'Lihat layanan')+mapsLink(s,'Maps')+'</div></div></article>';
}
function favoriteButton(shopId){
  const active=state.favorites.includes(shopId);
  return '<button type="button" class="heartButton" data-favorite="'+shopId+'" aria-pressed="'+active+'" aria-label="'+(active?'Hapus favorit':'Simpan favorit')+'">'+(active?'♥':'♡')+'</button>';
}
function bindFavorites(container,returnTo,onRemoved){
  container.querySelectorAll('[data-favorite]').forEach(button=>button.onclick=async()=>{
    if(!state.user){loginNext=returnTo;go('login');return}
    const shop=Number(button.dataset.favorite), active=!state.favorites.includes(shop), userId=state.user.id;
    button.disabled=true;
    try{
      await api('favorite',{shop,active});
      if(state.user?.id!==userId)return;
      state.favorites=active?[...new Set([...state.favorites,shop])]:state.favorites.filter(id=>id!==shop);
      button.setAttribute('aria-pressed',String(active));
      button.setAttribute('aria-label',active?'Hapus favorit':'Simpan favorit');
      button.textContent=active?'♥':'♡';
      if(!active&&button.isConnected)onRemoved?.();
    }catch(ex){notice(ex.message)}
    finally{button.disabled=false}
  });
}
function searchCard(s){
  const price=startingPrice(s), km=distance(s);
  return '<article class="salonResult"><a class="salonResultLink" href="#salon/'+s.id+'"><img src="'+e(shopPhoto(s))+'" alt="" loading="lazy"><div><h3>'+e(s.name)+'</h3><small>'+ratingLabel(s)+'</small><small>'+e(s.area)+(Number.isFinite(km)?' · '+km.toFixed(1)+' km':'')+'</small><small>'+(Number.isFinite(price)?'Mulai '+rp(price):'Belum ada layanan aktif')+'</small></div></a>'+favoriteButton(s.id)+'</article>';
}
function catalogFilters(){
  const areas=[...new Set(state.shops.map(s=>s.area))].sort();
  return '<div class="filters"><label>Cari salon atau layanan<input id="query" type="search" placeholder="Wolf cut, barbershop, Darmo…" value="'+e(search.text)+'"></label><label>Wilayah<select id="area"><option value="">Semua wilayah</option>'+areas.map(a=>'<option '+(a===search.area?'selected':'')+'>'+e(a)+'</option>').join('')+'</select></label><button class="soft" id="near">'+(position?'Matikan lokasi':'Salon terdekat')+'</button></div>';
}
function catalogSort(){
  const sorts=[['',position?'Terdekat':'Bawaan'],['rating','Rating tertinggi'],['rating-low','Rating terendah'],['price','Harga terendah'],['price-high','Harga tertinggi']];
  return '<label>Urutkan<select id="sort">'+sorts.map(([value,label])=>'<option value="'+value+'" '+(value===search.sort?'selected':'')+'>'+label+'</option>').join('')+'</select></label>';
}
function home(){
  app.innerHTML='<div class="hero"><h1>Temukan salon yang ngerti gayamu.</h1><div class="actions portalActions">'+(state.user?link('orders','Pesanan saya','btn primary'):link('login','Masuk pembeli','btn primary'))+'<a href="/mitra" class="btn soft">Masuk mitra</a></div>'+catalogFilters()+'</div><div class="row catalogControls"><h2>Jelajahi salon</h2>'+catalogSort()+'</div><div id="results"></div>';
  bindCatalog(false);
}
function searchPage(){
  buyerScreen('Pencarian','home','<div class="searchFilters">'+catalogFilters()+catalogSort()+'</div><div id="results"></div>');
  bindCatalog(true);
}
function bindCatalog(compact){
  const results=document.querySelector('#results');
  const list=()=>{
    const words=search.text.toLowerCase().trim().split(/\s+/);
    const shops=state.shops.filter(s=>(!search.area||s.area===search.area)&&words.every(w=>[s.name,s.area,s.category,s.address,...s.services.flatMap(x=>[x.name,x.description])].join(' ').toLowerCase().includes(w))).sort(compareShops);
    results.innerHTML='<small>'+shops.length+' salon'+(position&&!search.sort?' · Diurutkan berdasarkan jarak garis lurus':'')+'</small>'+(shops.length?'<div class="'+(compact?'salonResults':'grid')+'">'+shops.map(compact?searchCard:shopCard).join('')+'</div><small>Harga mulai sudah termasuk biaya platform untuk satu pesanan.</small>':'<div class="box">Belum ada hasil. Coba kata lain atau pilih semua wilayah.</div>');
    if(compact)bindFavorites(results,'search');
  };
  const query=document.querySelector('#query');
  query.oninput=ev=>{search.text=ev.target.value;list()};
  if(!compact)query.onkeydown=ev=>{if(ev.key==='Enter'&&!ev.isComposing)go('search')};
  document.querySelector('#area').onchange=ev=>{search.area=ev.target.value;list()};
  document.querySelector('#sort').onchange=ev=>{search.sort=ev.target.value;list()};
  const redraw=compact?searchPage:home;
  document.querySelector('#near').onclick=()=>{if(position){position=null;redraw();return}if(!navigator.geolocation){notice('Lokasi tidak tersedia. Gunakan filter wilayah.');return}navigator.geolocation.getCurrentPosition(p=>{position=[p.coords.latitude,p.coords.longitude];search.sort='';if(results.isConnected)redraw()},()=>notice('Lokasi belum tersedia. Izinkan lokasi atau pilih wilayah.'),{timeout:10000,maximumAge:60000})};list()
}
function clock(minutes){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function hoursLabel(day){return day?clock(day.opens)+'–'+clock(day.closes):'Tutup'}
function todayHours(hours){
  const now=new Date(Date.now()+7*3600000);
  const day=hours[now.getUTCDay()], minute=now.getUTCHours()*60+now.getUTCMinutes();
  const open=day&&minute>=day.opens&&minute<day.closes;
  return '<strong class="'+(open?'success':'muted')+'">'+(open?'Buka sekarang':'Tutup sekarang')+'</strong>'+(day?' · '+hoursLabel(day)+' WIB':'');
}
function publicSchedule(hours){
  return '<details class="box"><summary>Jam operasional (WIB)</summary><dl class="hoursList">'+
    mondayFirst.map(day=>'<div><dt>'+weekdays[day]+'</dt><dd>'+hoursLabel(hours[day])+'</dd></div>').join('')+'</dl></details>';
}
function auth(reg){
  app.innerHTML='<section class="box narrow"><img class="authMark" src="/brand/h.png" alt="HaloBook"><h1>'+(reg?'Daftar pembeli':'Masuk pembeli')+'</h1><form id="auth">'+(reg?field('name','Nama'):'')+field('email','Email','email','','required autocomplete=username')+field('password','Password','password','',reg?'required minlength=8 maxlength=128 autocomplete=new-password':'required autocomplete=current-password')+submit(reg?'Daftar':'Masuk')+'</form><p>'+(reg?link('login','Sudah punya akun? Masuk'):link('register','Belum punya akun? Daftar'))+'</p><a href="/mitra">Masuk sebagai mitra</a></section>';
  bindForm('auth',async b=>{
    await api(reg?'register':'login',{...b,role:'customer'});
    const next=loginNext||(lastShop?'salon/'+lastShop:'home');
    loginNext=null;go(next);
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
  const s=state.shops.find(x=>x.id===id);
  if(!s){buyerScreen('Salon','search','<p class="buyerPanel">Salon tidak ditemukan.</p>');return}
  lastShop=id;
  const tabs=[['services','Layanan'],['reviews','Ulasan'],['info','Info']];
  buyerScreen('Detail salon','search','<img class="salonCover" src="'+e(shopPhoto(s))+'" alt=""><section class="buyerPanel salonIntro"><p class="muted">'+e(s.category)+' · '+e(s.area)+'</p><h2>'+e(s.name)+'</h2><p>'+ratingLabel(s)+'</p><p>'+mapsLink(s,s.address)+'</p><p>'+todayHours(s.hours)+'</p>'+salonPhone(s)+'</section><div class="detailTabs" aria-label="Informasi salon">'+tabs.map(([key,name])=>'<button type="button" data-detail="'+key+'" aria-pressed="false">'+name+'</button>').join('')+'</div><div id="salon-detail"></div>'+(s.services.length?link('booking/'+id,'Booking','btn primary buyerAction'):''),favoriteButton(id));
  bindFavorites(app,'salon/'+id);
  const detail=document.querySelector('#salon-detail');
  const buttons=app.querySelectorAll('[data-detail]');
  function show(tab){
    buttons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.detail===tab)));
    if(tab==='reviews'){
      detail.innerHTML='<section class="buyerPanel"><h2>Ulasan</h2><div id="salon-reviews"><p class="muted">Memuat ulasan…</p></div></section>';
      showReviews(id);
    }else if(tab==='info'){
      detail.innerHTML='<section class="buyerPanel"><h2>Lokasi</h2><p>'+e(s.address)+'</p>'+mapsLink(s)+'</section>'+publicSchedule(s.hours);
    }else{
      detail.innerHTML='<section class="buyerPanel">'+(s.services.map(x=>'<div class="serviceRow"><div class="serviceInfo">'+servicePhoto(x)+'<div><strong>'+e(x.name)+'</strong><br><small>'+x.minutes+' menit'+(x.description?' · '+e(x.description):'')+'</small></div></div><b>'+rp(x.price)+'</b></div>').join('')||'<p class="muted">Salon ini belum punya layanan aktif.</p>')+'</section>';
    }
  }
  buttons.forEach(button=>button.onclick=()=>show(button.dataset.detail));
  show('services');
}
function servicePhoto(service){
  return service.photo_url?'<img class="servicePhoto" loading="lazy" src="'+e(service.photo_url)+'" alt="">':'';
}
function saveDraft(draft){
  bookingDraft=draft;
  try{
    const name='halobook.booking.'+state.user.id;
    if(draft)sessionStorage.setItem(name,JSON.stringify(draft));
    else sessionStorage.removeItem(name);
  }catch{}
}
function draftFor(shop){
  const user=state.user.id;
  if(!bookingDraft||bookingDraft.user!==user){
    try{bookingDraft=JSON.parse(sessionStorage.getItem('halobook.booking.'+user))}catch{bookingDraft=null}
  }
  if(bookingDraft?.user===user&&bookingDraft.shop===shop&&Array.isArray(bookingDraft.ids))return bookingDraft;
  return {shop,user,ids:[],date:'',time:'',key:null,quote:null};
}
function quoteFor(items){
  return {subtotal:items.reduce((sum,x)=>sum+x.price,0),minutes:items.reduce((sum,x)=>sum+x.minutes,0),fee:state.fee};
}
function priceSummary({subtotal,fee}){
  return '<dl class="bookingFacts priceSummary"><div><dt>Harga layanan</dt><dd>'+rp(subtotal)+'</dd></div><div><dt>Biaya platform</dt><dd>'+rp(fee)+'</dd></div><div class="bookingTotal"><dt>Total</dt><dd>'+rp(subtotal+fee)+'</dd></div></dl>';
}
function chooseBooking(id){
  const shop=state.shops.find(s=>s.id===id);
  if(!shop?.services.length){buyerScreen('Pilih layanan dan jadwal','salon/'+id,'<p class="buyerPanel">Layanan salon tidak tersedia.</p>');return}
  const draft=draftFor(id);
  const choices=shop.services.map(x=>'<label class="serviceRow serviceChoice"><span class="serviceInfo">'+servicePhoto(x)+'<span><strong>'+e(x.name)+'</strong><br><small>'+x.minutes+' menit</small></span></span><b>'+rp(x.price)+'</b><input type="checkbox" name="service" value="'+x.id+'" '+(draft.ids.includes(x.id)?'checked':'')+'></label>').join('');
  const now=Date.now();
  buyerScreen('Pilih layanan dan jadwal','salon/'+id,'<form id="booking" class="buyerPanel"><h2>'+e(shop.name)+'</h2><p>'+ratingLabel(shop)+'</p><fieldset class="bookingField"><legend>Pilih layanan</legend>'+choices+'</fieldset>'+field('date','Pilih tanggal','date',draft.date,'required min="'+dayInJakarta.format(now)+'" max="'+dayInJakarta.format(now+90*86400000)+'"')+'<fieldset class="bookingField"><legend>Pilih jam tersedia (WIB)</legend><div id="available-times" class="timeGrid"></div><p id="time-status" class="muted" role="status"></p></fieldset><div id="quote"></div>'+submit('Lanjut ke konfirmasi')+'</form>');
  const form=document.querySelector('#booking'), button=form.querySelector('[type=submit]');
  button.classList.add('buyerAction');
  const slots=document.querySelector('#available-times'), status=document.querySelector('#time-status'), quote=document.querySelector('#quote');
  let request=0;
  function selected(){
    const ids=new Set(new FormData(form).getAll('service').map(Number));
    return shop.services.filter(x=>ids.has(x.id));
  }
  async function loadTimes(){
    const version=++request, items=selected(), date=form.elements.date.value;
    const pricing=quoteFor(items);
    slots.replaceChildren();button.disabled=true;
    quote.innerHTML=items.length?priceSummary(pricing):'';
    status.textContent='Pilih layanan dan tanggal untuk melihat jam yang tersedia.';
    if(!items.length||!date||!form.elements.date.validity.valid)return;
    status.textContent='Memuat jam tersedia…';
    try{
      const times=await api('times',{shop:id,date,minutes:pricing.minutes});
      if(!form.isConnected||version!==request)return;
      if(draft.time&&!times.includes(draft.time)){
        draft.time='';draft.key=null;draft.quote=null;saveDraft(draft);
      }
      slots.innerHTML=times.map(time=>'<label class="timeChoice"><input type="radio" name="time" value="'+e(time)+'" required '+(time===draft.time?'checked':'')+'><span>'+e(time)+'</span></label>').join('');
      const checked=slots.querySelector('input:checked');
      if(checked)slots.scrollTop=checked.parentElement.offsetTop;
      status.textContent=times.length?(slots.scrollHeight>slots.clientHeight?'Geser daftar untuk melihat jam lainnya.':''):'Tidak ada jam tersedia untuk pilihan ini.';
      button.disabled=!draft.time;
    }catch(ex){if(form.isConnected&&version===request)status.textContent=ex.message}
  }
  form.onchange=event=>{
    draft.key=null;draft.quote=null;
    if(event.target.name==='time'){
      draft.time=event.target.value;
      button.disabled=false;
    }else{
      draft.ids=selected().map(x=>x.id);draft.date=form.elements.date.value;draft.time='';
      loadTimes();
    }
    saveDraft(draft);
  };
  bindForm('booking',async b=>{
    const items=selected();
    if(!items.length||!b.date||!b.time)throw Error('Pilih layanan, tanggal, dan jam.');
    if(items.length>30)throw Error('Pilih maksimal 30 layanan per booking.');
    draft.ids=items.map(x=>x.id);draft.date=b.date;draft.time=b.time;
    draft.quote={...quoteFor(items),prices:items.map(x=>[x.id,x.price,x.minutes])};
    draft.key??=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    saveDraft(draft);
    go('confirm/'+id);
  });
  loadTimes();
}
function bookingFacts(items,date,time){
  return '<dl class="bookingFacts"><div><dt>Layanan</dt><dd>'+items.map(x=>e(x.name)).join('<br>')+'</dd></div><div><dt>Tanggal</dt><dd>'+e(date)+'</dd></div><div><dt>Jam</dt><dd>'+e(time)+' WIB</dd></div></dl>';
}
function salonSummary(s){
  return s?'<div class="salonSummary"><img src="'+e(shopPhoto(s))+'" alt=""><div><strong>'+e(s.name)+'</strong><br><small>'+e(s.address)+'</small></div></div>':'';
}
function confirmBooking(id){
  const shop=state.shops.find(s=>s.id===id),draft=draftFor(id);
  if(!shop||!draft.quote||!draft.date||!draft.time||!draft.key){go('booking/'+id);return}
  const items=shop.services.filter(x=>draft.ids.includes(x.id)),pricing=quoteFor(items);
  const current={...pricing,prices:items.map(x=>[x.id,x.price,x.minutes])};
  if(!items.length||JSON.stringify(current)!==JSON.stringify(draft.quote)){
    buyerScreen('Konfirmasi booking','booking/'+id,'<p class="buyerPanel">Layanan atau harga berubah. Tinjau kembali pilihanmu.</p>'+link('booking/'+id,'Tinjau pilihan','btn primary buyerAction'));return;
  }
  buyerScreen('Konfirmasi booking','booking/'+id,'<form id="confirm-booking" class="buyerPanel">'+salonSummary(shop)+'<h2>Detail pemesanan</h2>'+bookingFacts(items,dateLabel.format(new Date(draft.date+'T00:00:00+07:00')),draft.time)+priceSummary(pricing)+submit('Konfirmasi booking')+link('booking/'+id,'Ubah pilihan','btn outline buyerAction')+'</form>');
  document.querySelector('#confirm-booking [type=submit]').classList.add('buyerAction');
  bindForm('confirm-booking',async(_,form)=>{
    const booking=await api('book',{shop:id,ids:draft.ids,date:draft.date,time:draft.time,key:draft.key,minutes:pricing.minutes,total:pricing.subtotal+pricing.fee});
    if(state.user?.id===draft.user&&draftFor(id).key===draft.key)saveDraft(null);
    if(form.isConnected){orderTab='active';go('success/'+booking.id)}
  });
}
async function bookingSuccess(id,pageId){
  const order=(await api('orders')).find(b=>b.id===id);
  if(pageId!==renderId)return;
  if(!order){buyerScreen('Booking','orders','<p class="buyerPanel">Pesanan tidak ditemukan.</p>');return}
  const shop=state.shops.find(s=>s.id===order.shop);
  const date=dateLabel.format(new Date(order.start)),time=new Date(order.start).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'});
  buyerScreen('Booking berhasil dikirim','home','<div class="successMark" aria-hidden="true">✓</div><p class="receiptLead"><strong>HB-'+order.id+'</strong> · '+e(order.status)+'</p><section class="buyerPanel">'+salonSummary(shop)+bookingFacts(order.items,date,time)+priceSummary(order)+'</section>'+link('orders','Riwayat booking','btn primary buyerAction')+link('home','Beranda','btn outline buyerAction'));
}
async function orders(pageId){
  let rows=await api('orders');if(pageId!==renderId)return;
  buyerScreen('Riwayat booking','home','<div class="orderToolbar"><div class="detailTabs" aria-label="Riwayat booking"><button type="button" data-order-tab="active">Mendatang</button><button type="button" data-order-tab="past">Selesai</button></div><button type="button" class="outline" id="refresh">Perbarui</button></div><div id="orderlist" class="orderCards"></div>');
  const list=document.querySelector('#orderlist'), refresh=document.querySelector('#refresh');
  const tabs=app.querySelectorAll('[data-order-tab]');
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
    const opened=new Set([...list.querySelectorAll('details[data-order][open]')].map(node=>Number(node.dataset.order)));
    const viewingActive=orderTab==='active';
    tabs.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.orderTab===orderTab)));
    list.innerHTML=rows.filter(b=>viewingActive===!['Selesai','Dibatalkan','Ditolak'].includes(b.status)).map(b=>{
      const shop=state.shops.find(s=>s.id===b.shop);
      let actions='';
      const proposed=b.status==='Perlu Konfirmasi';
      if(b.status==='Menunggu')actions=act(b,'Dibatalkan','Batalkan pesanan');
      if(proposed)actions=act(b,'Diterima','Terima jadwal','primary')+act(b,'Dibatalkan','Tolak usulan jadwal');
      const canReview=['Diterima','Selesai'].includes(b.status);
      return '<details class="buyerPanel orderCard'+(proposed?' proposedOrder':'')+'" data-order="'+b.id+'" '+(opened.has(b.id)||proposed?'open':'')+'><summary>'+(shop?'<img src="'+e(shopPhoto(shop))+'" alt="" loading="lazy">':'')+'<div><strong>'+e(b.shop_name)+'</strong><small>HB-'+b.id+' · '+stamp(b.start)+' WIB</small><small>'+b.items.map(x=>e(x.name)).join(', ')+'</small><span class="tag">'+e(b.status)+'</span> '+(b.rating?stars(b.rating):canReview?'<span class="reviewPrompt">Beri rating</span>':'')+'</div><span aria-hidden="true">›</span></summary><div class="orderDetails">'+(proposed?'<p><strong>Jadwal usulan</strong></p>':'')+priceSummary(b)+(b.reason?'<p class="muted">'+e(b.reason)+'</p>':'')+(actions?'<div class="actions orderActions">'+actions+'</div>':'')+(canReview?orderReview(b):'')+'</div></details>';
    }).join('')||'<p class="buyerPanel">'+(viewingActive?'Belum ada booking mendatang.':'Belum ada riwayat booking.')+'</p>';
    list.querySelectorAll('[data-next]').forEach(btn=>btn.onclick=async()=>{
      const question=btn.textContent==='Tolak usulan jadwal'?'Tolak usulan jadwal dan batalkan pesanan HB-':btn.textContent+' untuk pesanan HB-';
      if(!confirm(question+btn.dataset.id+'?'))return;
      btn.disabled=true;
      try{
        await api('status',{id:Number(btn.dataset.id),status:btn.dataset.next});
        if(pageId!==renderId)return;
        if(btn.dataset.next==='Dibatalkan')orderTab='past';
        notice('Status pesanan diperbarui.');render();
      }
      catch(ex){notice(ex.message);btn.disabled=false}
    });
    list.querySelectorAll('[data-review]').forEach(form=>bindForm(form.id,async b=>{
      await api('review',{id:Number(form.dataset.review),rating:Number(b.rating),comment:b.comment});
      if(pageId===renderId){notice('Ulasan diterbitkan.');render();}
    }));
  }
  function act(b,status,label,cls=''){return '<button class="'+cls+'" data-id="'+b.id+'" data-next="'+status+'">'+label+'</button>'}
  tabs.forEach(button=>button.onclick=()=>{orderTab=button.dataset.orderTab;draw()});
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
function profile(){
  const user=state.user;
  const initial=Array.from(user.name)[0]?.toLocaleUpperCase('id-ID')||'?';
  buyerScreen('Profil','home','<div class="profileIdentity"><span class="profileAvatar" aria-hidden="true">'+e(initial)+'</span><h2>'+e(user.name)+'</h2><p class="muted">'+e(user.email)+'</p></div><div class="buyerPanel profileMenu">'+link('orders','Riwayat booking <span aria-hidden="true">›</span>')+link('favorites','Favorit <span aria-hidden="true">›</span>')+link('edit-profile','Edit profil <span aria-hidden="true">›</span>')+'<button type="button" id="profile-logout">Keluar <span aria-hidden="true">›</span></button></div>');
  document.querySelector('#profile-logout').onclick=logout;
}
function editProfile(){
  buyerScreen('Edit profil','profile','<form id="edit-profile" class="buyerPanel">'+field('name','Nama','text',state.user.name,'required maxlength="80" autocomplete="name"')+field('email','Email','email',state.user.email,'readonly')+submit('Simpan profil')+'</form>');
  document.querySelector('#edit-profile [type=submit]').classList.add('buyerAction');
  bindForm('edit-profile',async b=>{await api('profile',{name:b.name});notice('Profil diperbarui.');go('profile')});
}
function favoritesPage(){
  const shops=state.shops.filter(s=>state.favorites.includes(s.id));
  buyerScreen('Favorit','profile',shops.length?'<div class="salonResults">'+shops.map(searchCard).join('')+'</div>':'<p class="buyerPanel">Belum ada salon favorit.</p>'+link('search','Cari salon','btn primary buyerAction'));
  bindFavorites(app,'favorites',favoritesPage);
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
    state={...data,favorites:data.favorites??[]};menu(page);
    if(!state.user&&['booking','confirm','success','orders','profile','edit-profile','favorites'].includes(page)){
      loginNext=location.hash.slice(1);auth(false);return;
    }
    if(!state.user&&['login','register'].includes(page))auth(page==='register');
    else if(page==='search')searchPage();
    else if(page==='salon')salon(Number(arg));
    else if(page==='booking')chooseBooking(Number(arg));
    else if(page==='confirm')confirmBooking(Number(arg));
    else if(page==='success')await bookingSuccess(Number(arg),id);
    else if(page==='orders')await orders(id);
    else if(page==='profile')profile();
    else if(page==='edit-profile')editProfile();
    else if(page==='favorites')favoritesPage();
    else home();
  }catch(ex){if(id===renderId){app.textContent=ex.message;notice(ex.message)}}
}
window.onhashchange=()=>{scrollTo(0,0);render()};render();
