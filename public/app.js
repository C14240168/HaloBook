const app=document.querySelector('#app'), nav=document.querySelector('#nav');
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp'+n.toLocaleString('id-ID'), stamp=n=>new Date(n).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'});
let state, position, lastShop, timer, renderId=0;
const search={text:'',area:''};
function notice(text){document.querySelector('#notice').textContent=text;clearTimeout(timer);timer=setTimeout(()=>document.querySelector('#notice').textContent='',4500)}
async function api(path,data){const res=await fetch('/api/'+path,data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await res.json();if(!res.ok)throw Error(result.error||'Permintaan gagal.');return result}
function link(page,text,cls=''){return '<a class="'+cls+'" href="#'+page+'">'+text+'</a>'}
function field(name,title,type='text',value='',attrs='required'){return '<label>'+title+'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+attrs+'></label>'}
function go(page){if(location.hash==='#'+page)render();else location.hash=page}
function formData(f){return Object.fromEntries(new FormData(f))}
function bindForm(id,fn){const f=document.querySelector('#'+id);f.onsubmit=async ev=>{ev.preventDefault();const button=f.querySelector('[type=submit]');button.disabled=true;const error=f.querySelector('[role=alert]');error.textContent='';try{await fn(formData(f),f)}catch(ex){error.textContent=ex.message}finally{button.disabled=false}}}
const submit=text=>'<p class="err" role="alert"></p><button type="submit" class="primary">'+text+'</button>';
function menu(){const u=state.user;nav.innerHTML=link('home','Jelajahi')+(u?(u.role==='seller'?link('studio','Studio salon'):'')+link('orders','Pesanan')+'<button id="logout">Keluar</button>':link('login','Masuk','btn soft'));if(u)document.querySelector('#logout').onclick=async()=>{try{await api('logout',{});lastShop=null;go('home')}catch(ex){notice(ex.message)}}}
function distance(s){
  if(!position||s.lat==null||s.lon==null)return Infinity;
  const rad=n=>n*Math.PI/180,[lat,lon]=position;
  const a=Math.sin(rad(s.lat-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(s.lat))*Math.sin(rad(s.lon-lon)/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,a)));
}
function home(){
  const areas=[...new Set(state.shops.map(s=>s.area))].sort();
  app.innerHTML='<div class="hero"><h1>Temukan salon yang ngerti gayamu.</h1><div class="filters"><label>Cari salon atau layanan<input id="query" type="search" placeholder="Wolf cut, barbershop, Darmo…" value="'+e(search.text)+'"></label><label>Wilayah<select id="area"><option value="">Semua wilayah</option>'+areas.map(a=>'<option '+(a===search.area?'selected':'')+'>'+e(a)+'</option>').join('')+'</select></label><button class="soft" id="near">'+(position?'Matikan lokasi':'Salon terdekat')+'</button></div></div><div id="results"></div>';
  const list=()=>{
    const words=search.text.toLowerCase().trim().split(/\s+/);
    const shops=state.shops.filter(s=>(!search.area||s.area===search.area)&&words.every(w=>[s.name,s.area,s.category,s.address,...s.services.flatMap(x=>[x.name,x.description])].join(' ').toLowerCase().includes(w))).sort((a,b)=>position?distance(a)-distance(b):a.id-b.id);
    document.querySelector('#results').innerHTML='<div class="row"><h2>'+(position?'Salon terdekat':'Jelajahi salon')+'</h2><small>'+shops.length+' salon</small></div>'+(position?'<p class="muted">Diurutkan berdasarkan jarak garis lurus. Salon tanpa koordinat ditampilkan terakhir.</p>':'')+(shops.length?'<div class="grid">'+shops.map(s=>'<article class="card"><img alt="" src="/photos/'+e(s.photo)+'.jpg"><div class="inner"><small>'+e(s.category)+' · '+e(s.area)+'</small><h3>'+e(s.name)+'</h3>'+(position?'<small>'+(Number.isFinite(distance(s))?distance(s).toFixed(1)+' km':'Jarak belum tersedia')+'</small>':'')+'<p>'+(s.services.length?'Mulai <b>'+rp(Math.min(...s.services.map(x=>x.price))+state.fee)+'</b>':'Belum ada layanan aktif')+'</p>'+link('salon/'+s.id,'Lihat layanan')+'</div></article>').join('')+'</div><small>Harga mulai sudah termasuk biaya platform untuk satu pesanan.</small>':'<div class="box">Belum ada hasil. Coba kata lain atau pilih semua wilayah.</div>');
  };
  document.querySelector('#query').oninput=ev=>{search.text=ev.target.value;list()};document.querySelector('#area').onchange=ev=>{search.area=ev.target.value;list()};
  document.querySelector('#near').onclick=()=>{if(position){position=null;home();return}if(!navigator.geolocation){notice('Lokasi tidak tersedia. Gunakan filter wilayah.');return}navigator.geolocation.getCurrentPosition(p=>{position=[p.coords.latitude,p.coords.longitude];if(!location.hash||location.hash==='#home')home()},()=>notice('Lokasi belum tersedia. Izinkan lokasi atau pilih wilayah.'),{timeout:10000,maximumAge:60000})};list()
}
function shopInputs(s={}){return field('shopName','Nama salon','text',s.name||'','required maxlength=80')+'<label>Kategori<select name="category"><option>Salon</option><option '+(s.category==='Barbershop'?'selected':'')+'>Barbershop</option></select></label>'+field('area','Wilayah / kecamatan','text',s.area||'','required placeholder="Contoh: Rungkut"')+field('address','Alamat lengkap dan kota','text',s.address||'')+'<details '+(s.lat!=null?'open':'')+'><summary>Titik lokasi salon untuk rekomendasi terdekat</summary><div class="cols">'+field('lat','Lintang','number',s.lat??'','min="-90" max="90" step="any"')+field('lon','Bujur','number',s.lon??'','min="-180" max="180" step="any"')+'</div></details>'}
function coordinateFields(b){for(const k of ['lat','lon'])b[k]=b[k]!==''&&b[k]!=null?Number(b[k]):null;return b}
function auth(reg){
  app.innerHTML='<section class="box narrow"><img class="authMark" src="/brand/h.png" alt="HaloBook"><h1>'+(reg?'Buat akun':'Masuk ke HaloBook')+'</h1><form id="auth">'+(reg?field('name','Nama')+'<label>Jenis akun<select name="role"><option value="customer">Pelanggan</option><option value="seller">Mitra salon</option></select></label>':'')+field('email','Email','email','','required autocomplete=username')+field('password','Password','password','',reg?'required minlength=8 maxlength=128 autocomplete=new-password':'required autocomplete=current-password')+'<div id="salonfields"></div>'+submit(reg?'Daftar':'Masuk')+'</form><p>'+(reg?link('login','Sudah punya akun? Masuk'):link('register','Belum punya akun? Daftar'))+'</p></section>';
  if(reg)document.querySelector('[name=role]').onchange=ev=>{document.querySelector('#salonfields').innerHTML=ev.target.value==='seller'?shopInputs():''};
  bindForm('auth',async b=>{const user=await api(reg?'register':'login',coordinateFields(b));go(user.role==='seller'?'studio':lastShop?'salon/'+lastShop:'home')})
}
function salon(id){
  const s=state.shops.find(x=>x.id===id);if(!s){app.textContent='Salon tidak ditemukan.';return}lastShop=id;
  app.innerHTML=link('home','Kembali ke pencarian')+'<img class="topPhoto" src="/photos/'+s.photo+'.jpg" alt=""><small>'+e(s.category)+' · '+e(s.area)+'</small><h1>'+e(s.name)+'</h1><p>'+e(s.address)+' · 09.00–21.00 WIB</p><form id="booking" class="box"><h2>Layanan & jadwal</h2>'+s.services.map(x=>'<label class="line check"><input type="checkbox" name="svc" value="'+x.id+'"><span>'+e(x.name)+' · '+rp(x.price)+'<br><small>'+x.minutes+' menit · '+e(x.description)+'</small></span></label>').join('')+'<div class="cols">'+field('date','Tanggal','date','','required min="'+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jakarta'})+'"')+'<label>Jam mulai (WIB)<select name="time">'+Array.from({length:48},(_,i)=>'<option>'+String(9+Math.floor(i/4)).padStart(2,'0')+':'+['00','15','30','45'][i%4]+'</option>').join('')+'</select></label></div><div id="quote"></div>'+(state.user?.role==='customer'?submit('Ajukan booking'):state.user?'<p>Reservasi tersedia untuk akun pelanggan.</p>':link('login','Masuk untuk memesan','btn primary'))+'</form>';
  const f=document.querySelector('#booking'), selected=()=>s.services.filter(x=>f.querySelector('[value="'+x.id+'"][name=svc]').checked);
  function quote(){const items=selected(),sum=items.reduce((a,x)=>a+x.price,0);document.querySelector('#quote').innerHTML='<p>Harga layanan '+rp(sum)+'<br>Biaya platform '+rp(items.length?state.fee:0)+'<br><b>Total pelanggan '+rp(items.length?sum+state.fee:0)+'</b></p>';if(f.querySelector('[type=submit]'))f.querySelector('[type=submit]').disabled=!items.length}
  let availabilityRequest=0;
  async function availability(){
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
  app.innerHTML='<small>Studio mitra · '+e(state.user.name)+'</small><div class="row"><h1>'+e(s.name)+'</h1>'+link('orders','Pesanan masuk','btn primary')+'</div><details class="box"><summary>Edit profil dan lokasi salon</summary><form id="shop">'+shopInputs(s)+submit('Simpan profil salon')+'</form></details><div class="row"><h2>Katalog layanan</h2><button id="new">Tambah layanan</button></div><div id="editor"></div>'+s.services.map(x=>'<div class="box row"><div><b>'+e(x.name)+'</b> <small>'+(x.active?'Aktif':'Nonaktif')+'</small><p>'+rp(x.price)+' · '+x.minutes+' menit</p></div><button data-edit="'+x.id+'">Edit</button></div>').join('');
  bindForm('shop',async b=>{await api('shop',coordinateFields(b));notice('Profil salon disimpan.');render()});
  function editor(x={active:1,minutes:45}){document.querySelector('#editor').innerHTML='<form class="box" id="service"><h3>'+(x.id?'Edit layanan':'Layanan baru')+'</h3>'+field('name','Nama layanan','text',x.name||'','required placeholder="Misalnya Wolf Cut" maxlength=90')+field('description','Deskripsi','text',x.description||'','maxlength=300')+'<div class="cols">'+field('price','Harga dasar salon (Rp)','number',x.price??'','required min=1 max=10000000')+field('minutes','Durasi (menit)','number',x.minutes,'required min=5 max=720')+'</div><label class="check"><input name="active" type="checkbox" '+(x.active?'checked':'')+'>Tampilkan di katalog pelanggan</label><small>Biaya platform '+rp(state.fee)+' ditambahkan sekali per booking.</small>'+submit('Simpan layanan')+'</form>';document.querySelector('#service input').focus();
    bindForm('service',async(b,f)=>{await api('service',{...b,id:x.id,price:Number(b.price),minutes:Number(b.minutes),active:f.elements.active.checked});notice('Layanan disimpan.');render()})}
  document.querySelector('#new').onclick=()=>editor();app.querySelectorAll('[data-edit]').forEach(btn=>btn.onclick=()=>editor(s.services.find(x=>x.id===Number(btn.dataset.edit))))
}
async function orders(pageId){
  const rows=await api('orders');if(pageId!==renderId)return;
  const seller=state.user.role==='seller';
  app.innerHTML='<div class="row"><h1>'+(seller?'Pesanan masuk':'Pesanan saya')+'</h1><button id="refresh">Perbarui</button></div><label>Status<select id="status"><option>Semua</option>'+['Menunggu','Diterima','Ditolak','Dibatalkan','Selesai'].map(x=>'<option>'+x+'</option>').join('')+'</select></label><div id="orderlist"></div>';
  function draw(){const status=document.querySelector('#status').value;document.querySelector('#orderlist').innerHTML=rows.filter(b=>status==='Semua'||status===b.status).map(b=>'<article class="box"><div class="row"><small>HB-'+b.id+'</small><span class="tag">'+e(b.status)+'</span></div><h3>'+e(seller?b.customer_name:b.shop_name)+'</h3><p>'+stamp(b.start)+' WIB · '+((b.end-b.start)/60000)+' menit</p>'+b.items.map(x=>'<div class="row"><span>'+e(x.name)+'</span><b>'+rp(x.price)+'</b></div>').join('')+'<div class="line">Biaya platform '+rp(b.fee)+'</div><b>Total pelanggan '+rp(b.subtotal+b.fee)+'</b>'+(seller?'<p>Porsi salon '+rp(b.subtotal)+'</p>':'')+(b.reason?'<p>Alasan: '+e(b.reason)+'</p>':'')+'<div class="actions">'+(b.status==='Menunggu'?(seller?act(b,'Diterima','Terima')+act(b,'Ditolak','Tolak'):act(b,'Dibatalkan','Batalkan')):seller&&b.status==='Diterima'&&b.end<=Date.now()?act(b,'Selesai','Tandai selesai'):'')+'</div></article>').join('')||'<div class="box">Belum ada pesanan untuk status ini.</div>';
    app.querySelectorAll('[data-next]').forEach(btn=>btn.onclick=async()=>{const status=btn.dataset.next;let reason='';if(status==='Ditolak'){reason=prompt('Alasan penolakan untuk pelanggan:');if(!reason?.trim())return}else if(!confirm('Ubah status pesanan menjadi '+status+'?'))return;btn.disabled=true;try{await api('status',{id:Number(btn.dataset.id),status,reason});notice('Status pesanan diperbarui.');render()}catch(ex){notice(ex.message);btn.disabled=false}})}
  function act(b,status,label){return '<button data-id="'+b.id+'" data-next="'+status+'">'+label+'</button>'}
  document.querySelector('#status').onchange=draw;document.querySelector('#refresh').onclick=render;draw()
}
async function render(){
  const id=++renderId;try{const data=await api('home');if(id!==renderId)return;state=data;menu();let [page,arg]=location.hash.slice(1).split('/');
  if(page==='studio'&&state.user?.role!=='seller')page=state.user?'home':'login';
  if(page==='orders'&&!state.user)page='login';
  if(['login','register'].includes(page)&&!state.user)auth(page==='register');
  else if(page==='salon')salon(Number(arg));else if(page==='studio')await studio(id);else if(page==='orders')await orders(id);else home();
  }catch(ex){if(id===renderId){app.textContent=ex.message;notice(ex.message)}}
}
window.onhashchange=()=>{scrollTo(0,0);render()};render();
