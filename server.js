import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {all,one,run,atomic,seed} from './db.js';
const derive=promisify(scrypt), FEE=10000, DAY=86400000;
const root=fileURLToPath(new URL('./public/',import.meta.url));
const attempts=new Map();
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
function str(raw,max,required=true){const v=typeof raw==='string'?raw.trim():'';if((required&&!v)||v.length>max)fail('Isian kosong atau terlalu panjang.');return v}
function num(v,min,max){if(!Number.isSafeInteger(v)||v<min||v>max)fail('Angka di luar batas.');return v}
function coords(lat,lon){
  if(lat==null&&lon==null)return [null,null];
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)fail('Periksa lintang dan bujur.');
  return [lat,lon];
}
function shopFields(b){
  if(!['Salon','Barbershop'].includes(b.category))fail('Pilih kategori salon.');
  return [str(b.shopName,80),b.category,str(b.area,100),str(b.address,200),...coords(b.lat,b.lon)]
}
function sessionKey(req){const value=(req.headers.cookie||'').match(/(?:^|;\s*)halo_session=([a-f0-9]{64})(?:;|$)/)?.[1]||'';return createHash('sha256').update(value).digest('hex')}
function cookie(req,value,seconds){return 'halo_session='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+seconds+(process.env.COOKIE_SECURE==='1'?'; Secure':'')}
function session(req,res,user){
  const token=randomBytes(32).toString('hex');run('DELETE FROM sessions WHERE token=? OR expires<=?',sessionKey(req),Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)',createHash('sha256').update(token).digest('hex'),user.id,Date.now()+7*DAY);
  res.setHeader('Set-Cookie',cookie(req,token,604800));return user
}
async function body(req){let size=0,chunks=[];for await(const c of req){size+=c.length;if(size>20000)fail('Data terlalu besar.',413);chunks.push(c)}try{const b=JSON.parse(Buffer.concat(chunks));if(b&&typeof b==='object'&&!Array.isArray(b))return b}catch{}fail('Data formulir tidak valid.')}
const publicUser='SELECT id,name,email,role FROM users';
function shopList(){
  const shops=all('SELECT id,name,category,area,address,lat,lon,photo FROM shops');
  const services=all('SELECT * FROM services WHERE active=1 ORDER BY price,id');
  return shops.map(s=>({...s,services:services.filter(x=>x.shop===s.id)}));
}
function period(date,time,duration){
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!/^\d\d:(00|15|30|45)$/.test(time))fail('Pilih tanggal dan jam.');
  const start=Date.parse(date+'T'+time+':00+07:00'), end=start+duration*60000;
  if(!Number.isFinite(start)||new Date(start+7*3600000).toISOString().slice(0,16)!==date+'T'+time||start<=Date.now()||start>Date.now()+90*DAY)fail('Pilih jadwal mendatang dalam 90 hari.');
  if(time<'09:00'||end>Date.parse(date+'T21:00:00+07:00'))fail('Layanan harus selesai dalam jam operasional 09.00–21.00 WIB.');
  return [start,end];
}
function requireRole(u,r){if(!u)fail('Masuk dahulu.',401);if(u.role!==r)fail('Halaman khusus '+(r==='seller'?'mitra salon.':'pelanggan.'),403)}
function limited(ip){const now=Date.now();for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);const v=attempts.get(ip)||{n:0,until:now+600000};attempts.set(ip,v);if(++v.n>60)fail('Terlalu banyak percobaan. Coba lagi nanti.',429)}
async function api(req,res,path){
  const post=req.method==='POST';
  if(!post&&req.method!=='GET')fail('Metode tidak didukung.',405);
  if(post&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Asal permintaan ditolak.',403);
  if(post&&!req.headers['content-type']?.startsWith('application/json'))fail('Gunakan JSON.',415);
  const b=post?await body(req):{};
  const user=one(publicUser+' WHERE id=(SELECT user_id FROM sessions WHERE token=? AND expires>?)',sessionKey(req),Date.now());
  if(!post&&path==='/api/home')return {user:user||null,fee:FEE,shops:shopList()};
  if(post&&['/api/register','/api/login'].includes(path)){
    limited(req.socket.remoteAddress);const email=str(b.email,180).toLowerCase(),pw=b.password;
    if(!/^\S+@\S+\.\S+$/.test(email)||typeof pw!=='string'||pw.length>128)fail('Periksa email dan password.');
    if(path.endsWith('register')){
      if(pw.length<8)fail('Password minimal 8 karakter.');
      const name=str(b.name,80),role=b.role;if(!['seller','customer'].includes(role))fail('Pilih jenis akun.');
      const fields=role==='seller'?shopFields(b):null;
      const salt=randomBytes(16).toString('hex'),hash=salt+':'+(await derive(pw,salt,64)).toString('hex');
      const id=atomic(()=>{
        if(one('SELECT id FROM users WHERE email=?',email))fail('Email sudah terdaftar.',409);
        const id=Number(run('INSERT INTO users(name,email,role,hash) VALUES(?,?,?,?)',name,email,role,hash).lastInsertRowid);
        if(fields)run('INSERT INTO shops(owner,name,category,area,address,lat,lon,photo) VALUES(?,?,?,?,?,?,?,?)',id,...fields,role==='seller'&&fields[1]==='Barbershop'?'klasik':'glow');
        return id
      });return session(req,res,one(publicUser+' WHERE id=?',id))
    }
    const found=one('SELECT * FROM users WHERE email=?',email),[salt,expected]=(found?.hash||'unused:'+'00'.repeat(64)).split(':');
    const actual=await derive(pw,salt,64);if(!timingSafeEqual(actual,Buffer.from(expected,'hex'))||!found)fail('Email atau password salah.',401);
    return session(req,res,one(publicUser+' WHERE id=?',found.id))
  }
  if(post&&path==='/api/logout'){run('DELETE FROM sessions WHERE token=?',sessionKey(req));res.setHeader('Set-Cookie',cookie(req,'',0));return {}}
  if(!user)fail('Silakan masuk untuk melanjutkan.',401);
  run("UPDATE bookings SET status='Ditolak',reason='Permintaan kedaluwarsa sebelum dikonfirmasi.' WHERE status='Menunggu' AND start<=?",Date.now());
  const shop=user.role==='seller'?one('SELECT * FROM shops WHERE owner=?',user.id):null;
  if(!post&&path==='/api/orders'){
    return all(`SELECT b.*,s.name AS shop_name,u.name AS customer_name FROM bookings b JOIN shops s ON s.id=b.shop JOIN users u ON u.id=b.customer WHERE ${shop?'b.shop':'b.customer'}=? ORDER BY b.id DESC`,shop?.id||user.id).map(b=>({...b,items:JSON.parse(b.items)}));
  }
  if(!post&&path==='/api/merchant'){requireRole(user,'seller');return {...shop,services:all('SELECT * FROM services WHERE shop=? ORDER BY active DESC,id',shop.id)}}
  if(post&&path==='/api/shop'){requireRole(user,'seller');run('UPDATE shops SET name=?,category=?,area=?,address=?,lat=?,lon=? WHERE id=?',...shopFields(b),shop.id);return {}}
  if(post&&path==='/api/service'){
    requireRole(user,'seller');const fields=[str(b.name,90),str(b.description,300,false),num(b.price,1,10000000),num(b.minutes,5,720),b.active===false?0:1];
    if(b.id){if(!run('UPDATE services SET name=?,description=?,price=?,minutes=?,active=? WHERE shop=? AND id=?',...fields,shop.id,b.id).changes)fail('Layanan tidak ditemukan.',404)}
    else run('INSERT INTO services(name,description,price,minutes,active,shop) VALUES(?,?,?,?,?,?)',...fields,shop.id);
    return {}
  }
  if(post&&path==='/api/times'){
    requireRole(user,'customer');
    const shopId=num(b.shop,1,1e9), mins=num(b.minutes,1,21600), result=[];
    for(let i=0;i<48;i++){
      const time=String(9+Math.floor(i/4)).padStart(2,'0')+':'+['00','15','30','45'][i%4];
      let interval;
      try{interval=period(b.date,time,mins)}catch(error){if(error.status===400)continue;throw error}
      const [start,end]=interval;
      if(!one("SELECT id FROM bookings WHERE shop=? AND status IN ('Menunggu','Diterima') AND start<? AND end>?",shopId,end,start))result.push(time)
    }
    return result
  }
  if(post&&path==='/api/book'){
    requireRole(user,'customer');const key=str(b.key,80);
    return atomic(()=>{
      const prev=one('SELECT id FROM bookings WHERE customer=? AND request_key=?',user.id,key);if(prev)return prev;
      if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>30)fail('Pilih layanan.');
      const selected=[...new Set(b.ids)].map(id=>one('SELECT id,name,price,minutes FROM services WHERE id=? AND shop=? AND active=1',num(id,1,1e9),num(b.shop,1,1e9)));
      if(selected.some(x=>!x))fail('Layanan berubah. Muat ulang daftar.',409);
      const sum=selected.reduce((a,x)=>a+x.price,0),mins=selected.reduce((a,x)=>a+x.minutes,0);
      if(b.total!==sum+FEE||mins!==b.minutes)fail('Harga atau durasi berubah. Buka kembali salon untuk melihat penawaran terbaru.',409);
      const [start,end]=period(b.date,b.time,mins);
      if(one("SELECT id FROM bookings WHERE shop=? AND status IN ('Menunggu','Diterima') AND start<? AND end>?",b.shop,end,start))fail('Jadwal sudah terisi. Pilih jam lain.',409);
      const id=run('INSERT INTO bookings(customer,shop,start,end,items,subtotal,fee,request_key) VALUES(?,?,?,?,?,?,?,?)',user.id,b.shop,start,end,JSON.stringify(selected),sum,FEE,key).lastInsertRowid;
      return {id:Number(id)}
    })
  }
  if(post&&path==='/api/status'){
    return atomic(()=>{
      const row=one('SELECT * FROM bookings WHERE id=?',num(b.id,1,1e12));if(!row)fail('Pesanan tidak ditemukan.',404);
      const next=b.status;let reason='';
      if(next==='Dibatalkan'){requireRole(user,'customer');if(row.customer!==user.id)fail('Akses ditolak.',403)}
      else{requireRole(user,'seller');if(row.shop!==shop.id)fail('Akses ditolak.',403);if(!['Diterima','Ditolak','Selesai'].includes(next))fail('Status tidak valid.');if(next==='Ditolak')reason=str(b.reason,240)}
      if(next==='Selesai'?(row.status!=='Diterima'||row.end>Date.now()):row.status!=='Menunggu')fail('Perubahan status tidak tersedia untuk pesanan ini.',409);
      run('UPDATE bookings SET status=?,reason=? WHERE id=?',next,reason,row.id);return {}
    })
  }
  fail('Tidak ditemukan.',404)
}
seed();const port=Number(process.env.PORT||3000);
http.createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.startsWith('/api/')){res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(await api(req,res,path)));return}
    const file=resolve(root,'.'+(path==='/'?'/index.html':decodeURIComponent(path)));
    if(!file.startsWith(resolve(root)+sep))fail('Tidak ditemukan.',404);
    const data=await readFile(file).catch(()=>fail('Tidak ditemukan.',404));
    res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.png':'image/png','.jpg':'image/jpeg'})[extname(file)]||'application/octet-stream');res.end(data)
  }catch(e){res.statusCode=e.status||500;res.setHeader('Content-Type','application/json');if(!e.status)console.error(e);res.end(JSON.stringify({error:e.status?e.message:'Terjadi kesalahan server.'}))}
}).listen(port,process.env.HOST||'127.0.0.1',()=>console.log('HaloBook siap di http://localhost:'+port));
