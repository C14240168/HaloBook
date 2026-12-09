import {bindLocationPicker} from './location.js';

const app=document.querySelector('#app'), nav=document.querySelector('#nav');
const portal=location.pathname.replace(/\/$/,'')==='/mitra'?'seller':'customer';
const isMerchant=portal==='seller';
const portalName=isMerchant?'Mitra':'Pembeli';
const weekdays=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const mondayFirst=[1,2,3,4,5,6,0];
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp'+n.toLocaleString('id-ID'), stamp=n=>new Date(n).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'});
let state, position, lastShop, timer, disposeLocationPicker, renderId=0;
const search={text:'',area:''};
function notice(text){document.querySelector('#notice').textContent=text;clearTimeout(timer);timer=setTimeout(()=>document.querySelector('#notice').textContent='',4500)}
async function api(path,data){
  const headers={'X-Halo-Portal':portal};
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
  const u=state.user;
  nav.innerHTML=isMerchant?'<a href="/">Lihat halaman pembeli</a>':link('home','Jelajahi');
  nav.innerHTML+=u?(isMerchant?link('studio','Studio salon'):'')+link('orders','Pesanan')+'<button id="logout">Keluar</button>':link('login','Masuk '+portalName.toLowerCase(),'btn soft');
  if(u)document.querySelector('#logout').onclick=async()=>{try{await api('logout',{});lastShop=null;go(isMerchant?'login':'home')}catch(ex){notice(ex.message)}};
}
function shopPhoto(s){return s.photo_url||'/photos/'+s.photo+'.jpg'}
function mapsLink(s,text='Buka di Google Maps'){
  const query=Number.isFinite(s.lat)&&Number.isFinite(s.lon)?[s.lat,s.lon].join(','):s.address;
  const url=new URL('https://www.google.com/maps/search/');
  url.search=new URLSearchParams({api:'1',query});
  return '<a href="'+e(url)+'" target="_blank" rel="noopener noreferrer">'+e(text)+'</a>';
}
function photoInput(label,url){
  return '<div class="photoField">'+(url?'<img class="uploadPreview" src="'+e(url)+'" alt="Foto saat ini">':'')+
    '<label>'+label+'<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><small>JPG, PNG, atau WebP · Maks. 2 MB</small></div>';
}
async function readPhoto(file){
  if(!file?.size){if(file?.name)throw Error('File foto kosong.');return undefined}
  if(file.size>2*1024*1024)throw Error('Ukuran foto maksimal 2 MB.');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(Error('Foto gagal dibaca. Coba pilih file lagi.'));
    reader.readAsDataURL(file);
  });
}
function distance(s){
  if(!position||s.lat==null||s.lon==null)return Infinity;
  const rad=n=>n*Math.PI/180,[lat,lon]=position;
  const a=Math.sin(rad(s.lat-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(s.lat))*Math.sin(rad(s.lon-lon)/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,a)));
}
function home(){
  const areas=[...new Set(state.shops.map(s=>s.area))].sort();
  app.innerHTML='<div class="hero"><h1>Temukan salon yang ngerti gayamu.</h1><div class="actions portalActions">'+(state.user?link('orders','Pesanan saya','btn primary'):link('login','Masuk pembeli','btn primary'))+'<a href="/mitra" class="btn soft">Masuk mitra</a></div><div class="filters"><label>Cari salon atau layanan<input id="query" type="search" placeholder="Wolf cut, barbershop, Darmo…" value="'+e(search.text)+'"></label><label>Wilayah<select id="area"><option value="">Semua wilayah</option>'+areas.map(a=>'<option '+(a===search.area?'selected':'')+'>'+e(a)+'</option>').join('')+'</select></label><button class="soft" id="near">'+(position?'Matikan lokasi':'Salon terdekat')+'</button></div></div><div id="results"></div>';
  const list=()=>{
    const words=search.text.toLowerCase().trim().split(/\s+/);
    const shops=state.shops.filter(s=>(!search.area||s.area===search.area)&&words.every(w=>[s.name,s.area,s.category,s.address,...s.services.flatMap(x=>[x.name,x.description])].join(' ').toLowerCase().includes(w))).sort((a,b)=>position?distance(a)-distance(b):a.id-b.id);
    document.querySelector('#results').innerHTML='<div class="row"><h2>'+(position?'Salon terdekat':'Jelajahi salon')+'</h2><small>'+shops.length+' salon</small></div>'+(position?'<p class="muted">Diurutkan berdasarkan jarak garis lurus. Salon tanpa koordinat ditampilkan terakhir.</p>':'')+(shops.length?'<div class="grid">'+shops.map(s=>'<article class="card"><img alt="" src="'+e(shopPhoto(s))+'"><div class="inner"><small>'+e(s.category)+' · '+e(s.area)+'</small><h3>'+e(s.name)+'</h3>'+(position?'<small>'+(Number.isFinite(distance(s))?distance(s).toFixed(1)+' km':'Jarak belum tersedia')+'</small>':'')+'<p>'+(s.services.length?'Mulai <b>'+rp(Math.min(...s.services.map(x=>x.price))+state.fee)+'</b>':'Belum ada layanan aktif')+'</p><div class="actions">'+link('salon/'+s.id,'Lihat layanan')+mapsLink(s,'Maps')+'</div></div></article>').join('')+'</div><small>Harga mulai sudah termasuk biaya platform untuk satu pesanan.</small>':'<div class="box">Belum ada hasil. Coba kata lain atau pilih semua wilayah.</div>');
  };
  document.querySelector('#query').oninput=ev=>{search.text=ev.target.value;list()};document.querySelector('#area').onchange=ev=>{search.area=ev.target.value;list()};
  document.querySelector('#near').onclick=()=>{if(position){position=null;home();return}if(!navigator.geolocation){notice('Lokasi tidak tersedia. Gunakan filter wilayah.');return}navigator.geolocation.getCurrentPosition(p=>{position=[p.coords.latitude,p.coords.longitude];if(!location.hash||location.hash==='#home')home()},()=>notice('Lokasi belum tersedia. Izinkan lokasi atau pilih wilayah.'),{timeout:10000,maximumAge:60000})};list()
}
function shopInputs(s={}){
  const location=`<details data-location-picker>
    <summary>Pilih lokasi di peta</summary>
    <p class="muted mapHelp">Klik peta atau geser pin ke lokasi salon.</p>
    <div class="locationMap" role="region" aria-label="Peta lokasi salon"></div>
    <div class="actions mapActions">
      <button type="button" data-locate>Gunakan lokasi saya</button>
      <button type="button" data-clear-pin>Gunakan alamat tanpa pin</button>
    </div>
    <p class="muted" role="status"></p>
    <details><summary>Masukkan koordinat manual</summary><div class="cols">
      ${field('lat','Lintang','number',s.lat??'','min="-90" max="90" step="any"')}
      ${field('lon','Bujur','number',s.lon??'','min="-180" max="180" step="any"')}
    </div></details>
  </details>`;
  return field('shopName','Nama salon','text',s.name||'','required maxlength=80')+'<label>Kategori<select name="category"><option>Salon</option><option '+(s.category==='Barbershop'?'selected':'')+'>Barbershop</option></select></label>'+field('area','Wilayah / kecamatan','text',s.area||'','required placeholder="Contoh: Rungkut"')+field('address','Alamat lengkap dan kota','text',s.address||'','required maxlength=200')+location;
}
function coordinateFields(b){for(const k of ['lat','lon'])b[k]=b[k]!==''&&b[k]!=null?Number(b[k]):null;return b}
function clock(minutes){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function clockMinutes(value){
  const [hours,minutes]=value.split(':').map(Number);
  return hours*60+minutes;
}
function hoursLabel(day){return day?clock(day.opens)+'–'+clock(day.closes):'Tutup'}
function publicSchedule(hours){
  return '<details class="box"><summary>Jam operasional (WIB)</summary><dl class="hoursList">'+
    mondayFirst.map(day=>'<div><dt>'+weekdays[day]+'</dt><dd>'+hoursLabel(hours[day])+'</dd></div>').join('')+'</dl></details>';
}
function scheduleForm(hours){
  const rows=mondayFirst.map(day=>{
    const saved=hours[day], disabled=saved?'required':'required disabled';
    return '<div class="scheduleRow" role="group" aria-label="'+weekdays[day]+'"><b>'+weekdays[day]+'</b>'+
      '<label class="check"><input name="open-'+day+'" type="checkbox" '+(saved?'checked':'')+'>Buka</label>'+
      field('opens-'+day,'Jam buka','time',saved?clock(saved.opens):'09:00',disabled)+
      field('closes-'+day,'Jam tutup','time',saved?clock(saved.closes%1440):'21:00',disabled)+'</div>';
  }).join('');
  return '<details class="box" id="schedule-panel"><summary>Jadwal salon</summary><form id="schedule">'+
    '<p class="muted scheduleHelp">Atur jam buka dan tutup tiap hari dalam WIB. Kosongkan centang Buka untuk hari libur. Jam tutup 00:00 berarti tengah malam.</p>'+
    rows+submit('Simpan jadwal')+'</form></details>';
}
function bindScheduleForm(){
  const form=document.querySelector('#schedule');
  for(const day of mondayFirst){
    const toggle=form.elements['open-'+day];
    toggle.onchange=()=>{
      form.elements['opens-'+day].disabled=!toggle.checked;
      form.elements['closes-'+day].disabled=!toggle.checked;
    };
  }
  bindForm('schedule',async(b,f)=>{
    const hours=weekdays.map((name,day)=>{
      if(!f.elements['open-'+day].checked)return null;
      const opens=clockMinutes(b['opens-'+day]), end=clockMinutes(b['closes-'+day]);
      const closes=end===0?1440:end;
      if(closes<=opens)throw Error('Jam tutup '+name+' harus sesudah jam buka.');
      return {opens,closes};
    });
    await api('schedule',{hours});
    notice('Jadwal salon disimpan.');
  });
}
function auth(reg){
  app.innerHTML='<section class="box narrow"><img class="authMark" src="/brand/h.png" alt="HaloBook"><h1>'+(reg?'Daftar ':'Masuk ')+portalName+'</h1><form id="auth">'+(reg?field('name','Nama'):'')+field('email','Email','email','','required autocomplete=username')+field('password','Password','password','',reg?'required minlength=8 maxlength=128 autocomplete=new-password':'required autocomplete=current-password')+(reg&&isMerchant?shopInputs():'')+submit(reg?'Daftar':'Masuk')+'</form><p>'+(reg?link('login','Sudah punya akun? Masuk'):link('register','Belum punya akun? Daftar'))+'</p>'+(isMerchant?'':'<a href="/mitra">Masuk sebagai mitra</a>')+'</section>';
  if(reg&&isMerchant)disposeLocationPicker=bindLocationPicker(document.querySelector('#auth'));
  bindForm('auth',async b=>{
    await api(reg?'register':'login',{...coordinateFields(b),role:portal});
    go(isMerchant?'studio':lastShop?'salon/'+lastShop:'home');
  });
}
function salon(id){
  const s=state.shops.find(x=>x.id===id);if(!s){app.textContent='Salon tidak ditemukan.';return}lastShop=id;
  const serviceOptions=s.services.map(x=>'<label class="line check"><input type="checkbox" name="svc" value="'+x.id+'"><span class="serviceInfo">'+(x.photo_url?'<img class="servicePhoto" loading="lazy" src="'+e(x.photo_url)+'" alt="">':'')+'<span>'+e(x.name)+' · '+rp(x.price)+'<br><small>'+x.minutes+' menit'+(x.description?' · '+e(x.description):'')+'</small></span></span></label>').join('');
  app.innerHTML=link('home','Kembali ke pencarian')+'<img class="topPhoto" src="'+e(shopPhoto(s))+'" alt=""><small>'+e(s.category)+' · '+e(s.area)+'</small><h1>'+e(s.name)+'</h1><p>'+mapsLink(s,s.address)+'</p>'+publicSchedule(s.hours)+'<form id="booking" class="box"><h2>Layanan & jadwal</h2>'+serviceOptions+'<div class="cols">'+field('date','Tanggal','date','','required min="'+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jakarta'})+'"')+'<label>Jam mulai (WIB)<select name="time" required disabled><option value="">'+(state.user?'Pilih layanan dan tanggal':'Masuk untuk melihat jam')+'</option></select></label></div><p id="day-hours" class="muted" role="status"></p><div id="quote"></div>'+(state.user?submit('Ajukan booking'):link('login','Masuk untuk memesan','btn primary'))+'</form>';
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
  if(state.user?.role==='customer')bindForm('booking',async b=>{const items=selected();await api('book',{shop:id,ids:items.map(x=>x.id),date:b.date,time:b.time,key,minutes:items.reduce((a,x)=>a+x.minutes,0),total:items.reduce((a,x)=>a+x.price,state.fee)});notice('Booking diajukan. Menunggu konfirmasi salon.');go('orders')});else f.onsubmit=ev=>ev.preventDefault()
}
async function studio(pageId){
  const s=await api('merchant');if(pageId!==renderId)return;
  app.innerHTML='<small>Studio mitra · '+e(state.user.name)+'</small><div class="row"><h1>'+e(s.name)+'</h1>'+link('orders','Pesanan masuk','btn primary')+'</div><div class="actions"><a href="/#salon/'+s.id+'">Lihat salon di halaman pembeli</a>'+mapsLink(s)+'</div><details class="box"><summary>Edit profil dan lokasi salon</summary><form id="shop">'+photoInput('Foto profil salon',shopPhoto(s))+shopInputs(s)+submit('Simpan profil salon')+'</form></details>'+scheduleForm(s.hours)+'<div class="row"><h2>Katalog layanan</h2><button id="new">Tambah layanan</button></div><div id="editor"></div>'+s.services.map(x=>'<div class="box row"><div class="serviceInfo">'+(x.photo_url?'<img class="servicePhoto" loading="lazy" src="'+e(x.photo_url)+'" alt="">':'')+'<div><b>'+e(x.name)+'</b> <small>'+(x.active?'Aktif':'Nonaktif')+'</small><p>'+rp(x.price)+' · '+x.minutes+' menit</p></div></div><button data-edit="'+x.id+'">Edit</button></div>').join('');
  bindScheduleForm();
  disposeLocationPicker=bindLocationPicker(document.querySelector('#shop'));
  bindForm('shop',async b=>{
    await api('shop',{...coordinateFields(b),photo:await readPhoto(b.photo)});
    notice('Profil salon disimpan.');render();
  });
  function editor(x={active:1,minutes:45}){
    document.querySelector('#editor').innerHTML='<form class="box" id="service"><h3>'+(x.id?'Edit layanan':'Layanan baru')+'</h3>'+field('name','Nama layanan','text',x.name||'','required placeholder="Misalnya Wolf Cut" maxlength=90')+field('description','Deskripsi','text',x.description||'','maxlength=300')+photoInput('Foto layanan',x.photo_url)+'<div class="cols">'+field('price','Harga dasar salon (Rp)','number',x.price??'','required min=1 max=10000000')+field('minutes','Durasi (menit)','number',x.minutes,'required min=5 max=720')+'</div><label class="check"><input name="active" type="checkbox" '+(x.active?'checked':'')+'>Tampilkan di katalog pelanggan</label><small>Biaya platform '+rp(state.fee)+' ditambahkan sekali per booking.</small>'+submit('Simpan layanan')+'</form>';
    document.querySelector('#service input').focus();
    bindForm('service',async(b,f)=>{
      await api('service',{...b,id:x.id,price:Number(b.price),minutes:Number(b.minutes),active:f.elements.active.checked,photo:await readPhoto(b.photo)});
      notice('Layanan disimpan.');render();
    });
  }
  document.querySelector('#new').onclick=()=>editor();app.querySelectorAll('[data-edit]').forEach(btn=>btn.onclick=()=>editor(s.services.find(x=>x.id===Number(btn.dataset.edit))))
}
async function orders(pageId){
  const rows=await api('orders');if(pageId!==renderId)return;
  const seller=state.user.role==='seller';
  app.innerHTML='<div class="row"><h1>'+(seller?'Pesanan masuk':'Pesanan saya')+'</h1><button id="refresh">Perbarui</button></div><label>Status<select id="status"><option>Semua</option>'+['Menunggu','Perlu Konfirmasi','Diterima','Ditolak','Dibatalkan','Selesai'].map(x=>'<option>'+x+'</option>').join('')+'</select></label><div id="orderlist"></div>';
  function draw(){
    const status=document.querySelector('#status').value;
    document.querySelector('#orderlist').innerHTML=rows.filter(b=>status==='Semua'||status===b.status).map(b=>{
      let actions='';
      if(b.status==='Menunggu')actions=seller?act(b,'Diterima','Terima')+act(b,'Ditolak','Tolak'):act(b,'Dibatalkan','Batalkan');
      else if(b.status==='Perlu Konfirmasi'&&!seller)actions=act(b,'Diterima','Terima jadwal')+act(b,'Dibatalkan','Tolak usulan jadwal');
      else if(seller&&b.status==='Diterima'&&b.end<=Date.now())actions=act(b,'Selesai','Tandai selesai');
      return '<article class="box"><div class="row"><small>HB-'+b.id+'</small><span class="tag">'+e(b.status)+'</span></div><h3>'+e(seller?b.customer_name:b.shop_name)+'</h3><p>'+stamp(b.start)+' WIB · '+((b.end-b.start)/60000)+' menit</p>'+b.items.map(x=>'<div class="row"><span>'+e(x.name)+'</span><b>'+rp(x.price)+'</b></div>').join('')+'<div class="line">Biaya platform '+rp(b.fee)+'</div><b>Total pelanggan '+rp(b.subtotal+b.fee)+'</b>'+(seller?'<p>Porsi salon '+rp(b.subtotal)+'</p>':'')+(b.reason?'<p>Catatan: '+e(b.reason)+'</p>':'')+'<div class="actions">'+actions+'</div></article>'
    }).join('')||'<div class="box">Belum ada pesanan untuk status ini.</div>';
    app.querySelectorAll('[data-next]').forEach(btn=>btn.onclick=async()=>{
      const status=btn.dataset.next;let reason='';
      if(status==='Ditolak'){reason=prompt('Alasan penolakan untuk pelanggan:');if(!reason?.trim())return}
      else if(!confirm(btn.textContent+' untuk pesanan HB-'+btn.dataset.id+'?'))return;
      btn.disabled=true;
      try{await api('status',{id:Number(btn.dataset.id),status,reason});notice('Status pesanan diperbarui.');render()}
      catch(ex){notice(ex.message);btn.disabled=false}
    })
  }
  function act(b,status,label){return '<button data-id="'+b.id+'" data-next="'+status+'">'+label+'</button>'}
  document.querySelector('#status').onchange=draw;document.querySelector('#refresh').onclick=render;draw()
}
async function render(){
  const id=++renderId;
  const [page,arg]=location.hash.slice(1).split('/');
  if(!isMerchant&&page==='studio'){location.replace('/mitra');return}
  try{
    const data=await api('home');if(id!==renderId)return;
    disposeLocationPicker?.();disposeLocationPicker=undefined;
    state=data;menu();
    if(isMerchant){
      if(!state.user)auth(page==='register');
      else if(page==='orders')await orders(id);
      else await studio(id);
    }else if(!state.user&&['login','register','orders'].includes(page))auth(page==='register');
    else if(page==='salon')salon(Number(arg));
    else if(page==='orders')await orders(id);
    else home();
  }catch(ex){if(id===renderId){disposeLocationPicker?.();disposeLocationPicker=undefined;app.textContent=ex.message;notice(ex.message)}}
}
window.onhashchange=()=>{scrollTo(0,0);render()};render();
