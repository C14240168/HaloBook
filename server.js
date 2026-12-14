import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {all,one,run,atomic,seed} from './db.js';
const derive=promisify(scrypt), FEE=10000, DAY=86400000, MINUTE=60000;
const DEFAULT_HOURS={opens:9*60,closes:21*60}, SLOT_MINUTES=15;
const MAX_PHOTO_BYTES=2*1024*1024;
const LEGACY_COOKIE='halo_session';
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
function shopPhone(value){
  if(typeof value!=='string')fail('Nomor telepon salon tidak valid.');
  const phone=str(value,30,false), digits=phone.replace(/\D/g,'');
  if(phone&&(!/^\+?[0-9][0-9 ()-]*$/.test(phone)||digits.length<7||digits.length>15)){
    fail('Isi nomor telepon salon dengan 7–15 digit.');
  }
  return phone;
}
function sessionKey(req,name){
  const token=(req.headers.cookie||'').match(new RegExp('(?:^|;\\s*)'+name+'=([a-f0-9]{64})(?:;|$)'))?.[1];
  return token?createHash('sha256').update(token).digest('hex'):null;
}
function cookie(name,value,seconds){return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+seconds+(process.env.COOKIE_SECURE==='1'?'; Secure':'')}
function session(req,res,user,name){
  const token=randomBytes(32).toString('hex');run('DELETE FROM sessions WHERE token=? OR expires<=?',sessionKey(req,name),Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)',createHash('sha256').update(token).digest('hex'),user.id,Date.now()+7*DAY);
  res.setHeader('Set-Cookie',cookie(name,token,604800));return user
}
async function body(req,limit){
  let size=0;const chunks=[];
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>limit){req.resume();fail('Data terlalu besar.',413)}
    chunks.push(chunk);
  }
  try{const b=JSON.parse(Buffer.concat(chunks));if(b&&typeof b==='object'&&!Array.isArray(b))return b}catch{}
  fail('Data formulir tidak valid.');
}
const publicUser='SELECT id,name,email,role FROM users';
function signedInUser(req,name){
  const token=sessionKey(req,name);
  return token?one(publicUser+' WHERE id=(SELECT user_id FROM sessions WHERE token=? AND expires>?)',token,Date.now()):null;
}
function uploadedPhoto(value){
  if(value===undefined)return null;
  if(typeof value!=='string')fail('Foto tidak valid.');
  const data=Buffer.from(value,'base64');
  if(data.length>MAX_PHOTO_BYTES)fail('Ukuran foto maksimal 2 MB.',413);
  if(data.toString('base64')!==value)fail('Foto tidak valid.');
  if(data.length>3&&data.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff])))return ['image/jpeg',data];
  if(data.length>8&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return ['image/png',data];
  if(data.length>16&&data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP')return ['image/webp',data];
  fail('Pilih foto JPG, PNG, atau WebP.');
}
function savePhoto(table,id,photo){
  if(photo)run(`INSERT INTO ${table}(id,mime,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET mime=excluded.mime,data=excluded.data,version=version+1`,id,...photo);
}
const shopPhotoUrl="(SELECT '/media/shops/' || id || '?v=' || version FROM shop_photos WHERE id=shops.id) AS photo_url";
const servicePhotoUrl="(SELECT '/media/services/' || id || '?v=' || version FROM service_photos WHERE id=services.id) AS photo_url";
function dailyHours(row){
  if(!row)return DEFAULT_HOURS;
  return row.opens===null?null:{opens:row.opens,closes:row.closes};
}
function weeklyHours(rows){
  return Array.from({length:7},(_,weekday)=>dailyHours(rows.find(row=>row.weekday===weekday)));
}
function saveHours(shop,hours){
  if(!Array.isArray(hours)||hours.length!==7)fail('Isi jadwal untuk tujuh hari.');
  const validated=hours.map(day=>{
    if(day===null)return [null,null];
    const {opens,closes}=day||{};
    if(!Number.isInteger(opens)||!Number.isInteger(closes)||opens<0||closes<=opens||closes>1440){
      fail('Jam tutup harus sesudah jam buka pada hari yang sama.');
    }
    return [opens,closes];
  });
  atomic(()=>{
    validated.forEach(([opens,closes],weekday)=>{
      run(`INSERT INTO shop_hours(shop,weekday,opens,closes) VALUES(?,?,?,?)
        ON CONFLICT(shop,weekday) DO UPDATE SET opens=excluded.opens,closes=excluded.closes`,shop,weekday,opens,closes);
    });
  });
}
function shopList(){
  const shops=all(`SELECT id,name,category,area,address,lat,lon,photo,phone,${shopPhotoUrl} FROM shops`);
  const services=all(`SELECT *,${servicePhotoUrl} FROM services WHERE active=1 ORDER BY price,id`);
  const hours=all('SELECT shop,weekday,opens,closes FROM shop_hours');
  const ratings=new Map(all(`SELECT b.shop,AVG(r.rating) AS rating,COUNT(*) AS review_count
    FROM reviews r JOIN bookings b ON b.id=r.booking GROUP BY b.shop`).map(({shop,...stats})=>[shop,stats]));
  return shops.map(s=>({...s,hours:weeklyHours(hours.filter(x=>x.shop===s.id)),services:services.filter(x=>x.shop===s.id),
    ...(ratings.get(s.id)||{rating:null,review_count:0})}));
}
function shopReviews(shop){
  return all(`SELECT r.rating,r.comment,r.created,u.name AS reviewer FROM reviews r
    JOIN bookings b ON b.id=r.booking JOIN users u ON u.id=b.customer
    WHERE b.shop=? ORDER BY r.created DESC,r.booking DESC LIMIT 10`,shop)
    .map(r=>({...r,reviewer:r.reviewer.split(/\s+/)[0]}));
}
function calendarDay(date){
  if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date))return null;
  const midnight=Date.parse(date+'T00:00:00+07:00');
  const local=new Date(midnight+7*60*MINUTE);
  if(!Number.isFinite(midnight)||local.toISOString().slice(0,10)!==date)return null;
  return {midnight,weekday:local.getUTCDay()};
}
function hoursOn(shop,day){
  return dailyHours(one('SELECT opens,closes FROM shop_hours WHERE shop=? AND weekday=?',shop,day.weekday));
}
function withinBookingWindow(start,now){return start>now&&start<=now+90*DAY}
function period(shop,date,time,duration){
  const day=calendarDay(date);
  if(!day||typeof time!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))fail('Pilih tanggal dan jam.');
  const [hour,minute]=time.split(':').map(Number), slot=hour*60+minute;
  const start=day.midnight+slot*MINUTE, end=start+duration*MINUTE;
  if(!withinBookingWindow(start,Date.now()))fail('Pilih jadwal mendatang dalam 90 hari.');
  const hours=hoursOn(shop,day);
  if(!hours||slot<hours.opens||slot+duration>hours.closes||(slot-hours.opens)%SLOT_MINUTES!==0){
    fail('Jam ini di luar jadwal salon. Pilih jam yang tersedia.',409);
  }
  return [start,end];
}
function requireRole(u,r){if(!u)fail('Masuk dahulu.',401);if(u.role!==r)fail('Halaman khusus '+(r==='seller'?'mitra salon.':'pelanggan.'),403)}
function limited(ip){const now=Date.now();for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);const v=attempts.get(ip)||{n:0,until:now+600000};attempts.set(ip,v);if(++v.n>60)fail('Terlalu banyak percobaan. Coba lagi nanti.',429)}
async function api(req,res,path){
  const post=req.method==='POST';
  if(!post&&req.method!=='GET')fail('Metode tidak didukung.',405);
  if(post&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Asal permintaan ditolak.',403);
  if(post&&!req.headers['content-type']?.startsWith('application/json'))fail('Gunakan JSON.',415);
  const portal=req.headers['x-halo-portal'];
  if(portal!==undefined&&!['customer','seller'].includes(portal))fail('Halaman akun tidak valid.');
  const cookieName=portal?LEGACY_COOKIE+'_'+portal:LEGACY_COOKIE;
  const legacy=portal?signedInUser(req,LEGACY_COOKIE):null;
  const matchingLegacy=legacy?.role===portal?legacy:null;
  const user=signedInUser(req,cookieName)||matchingLegacy;
  const hasPhoto=['/api/shop','/api/service'].includes(path);
  const b=post?await body(req,20000+(hasPhoto?Math.ceil(MAX_PHOTO_BYTES/3)*4:0)):{};
  if(!post&&path==='/api/home'){
    const favorites=user?.role==='customer'?all('SELECT shop FROM favorites WHERE customer=?',user.id).map(row=>row.shop):[];
    return {user:user||null,fee:FEE,shops:shopList(),favorites};
  }
  const reviewPath=!post&&path.match(/^\/api\/shops\/(\d{1,15})\/reviews$/);
  if(reviewPath){
    const shop=Number(reviewPath[1]);
    if(!one('SELECT id FROM shops WHERE id=?',shop))fail('Salon tidak ditemukan.',404);
    return shopReviews(shop);
  }
  if(post&&['/api/register','/api/login'].includes(path)){
    limited(req.socket.remoteAddress);const email=str(b.email,180).toLowerCase(),pw=b.password;
    if(!/^\S+@\S+\.\S+$/.test(email)||typeof pw!=='string'||pw.length>128)fail('Periksa email dan password.');
    if(path.endsWith('register')){
      if(pw.length<8)fail('Password minimal 8 karakter.');
      const name=str(b.name,80),role=b.role;if(!['seller','customer'].includes(role))fail('Pilih jenis akun.');
      if(portal&&role!==portal)fail('Jenis akun tidak sesuai dengan halaman ini.',403);
      const fields=role==='seller'?shopFields(b):null;
      const phone=fields&&b.phone!==undefined?shopPhone(b.phone):'';
      const salt=randomBytes(16).toString('hex'),hash=salt+':'+(await derive(pw,salt,64)).toString('hex');
      const id=atomic(()=>{
        if(one('SELECT id FROM users WHERE email=?',email))fail('Email sudah terdaftar.',409);
        const id=Number(run('INSERT INTO users(name,email,role,hash) VALUES(?,?,?,?)',name,email,role,hash).lastInsertRowid);
        if(fields)run('INSERT INTO shops(owner,name,category,area,address,lat,lon,photo,phone) VALUES(?,?,?,?,?,?,?,?,?)',id,...fields,fields[1]==='Barbershop'?'klasik':'glow',phone);
        return id
      });return session(req,res,one(publicUser+' WHERE id=?',id),cookieName)
    }
    const found=one('SELECT * FROM users WHERE email=?',email),[salt,expected]=(found?.hash||'unused:'+'00'.repeat(64)).split(':');
    const actual=await derive(pw,salt,64);if(!timingSafeEqual(actual,Buffer.from(expected,'hex'))||!found)fail('Email atau password salah.',401);
    if(portal&&found.role!==portal)fail('Akun ini terdaftar sebagai '+(found.role==='seller'?'mitra salon. Gunakan halaman mitra.':'pembeli. Gunakan halaman pembeli.'),403);
    return session(req,res,one(publicUser+' WHERE id=?',found.id),cookieName)
  }
  if(post&&path==='/api/logout'){
    run('DELETE FROM sessions WHERE token=?',sessionKey(req,cookieName));
    const cookies=[cookie(cookieName,'',0)];
    if(matchingLegacy){
      run('DELETE FROM sessions WHERE token=?',sessionKey(req,LEGACY_COOKIE));
      cookies.push(cookie(LEGACY_COOKIE,'',0));
    }
    res.setHeader('Set-Cookie',cookies);return {};
  }
  if(!user)fail('Silakan masuk untuk melanjutkan.',401);
  if(post&&path==='/api/profile'){
    requireRole(user,'customer');
    run('UPDATE users SET name=? WHERE id=?',str(b.name,80),user.id);
    return {};
  }
  if(post&&path==='/api/favorite'){
    requireRole(user,'customer');
    const shopId=num(b.shop,1,1e9);
    if(typeof b.active!=='boolean')fail('Pilihan favorit tidak valid.');
    if(!one('SELECT id FROM shops WHERE id=?',shopId))fail('Salon tidak ditemukan.',404);
    if(b.active)run('INSERT INTO favorites(customer,shop) VALUES(?,?) ON CONFLICT(customer,shop) DO NOTHING',user.id,shopId);
    else run('DELETE FROM favorites WHERE customer=? AND shop=?',user.id,shopId);
    return {};
  }
  run("UPDATE bookings SET status='Ditolak',reason=CASE WHEN status='Perlu Konfirmasi' THEN 'Usulan jadwal belum dikonfirmasi sebelum waktu mulai.' ELSE 'Permintaan kedaluwarsa sebelum dikonfirmasi.' END WHERE status IN ('Menunggu','Perlu Konfirmasi') AND start<=?",Date.now());
  const shop=user.role==='seller'?one(`SELECT *,${shopPhotoUrl} FROM shops WHERE owner=?`,user.id):null;
  if(!post&&path==='/api/orders'){
    return all(`SELECT b.*,s.name AS shop_name,u.name AS customer_name,r.rating,r.comment AS review_comment
      FROM bookings b JOIN shops s ON s.id=b.shop JOIN users u ON u.id=b.customer LEFT JOIN reviews r ON r.booking=b.id
      WHERE ${shop?'b.shop':'b.customer'}=? ORDER BY b.id DESC`,shop?.id||user.id).map(b=>({...b,items:JSON.parse(b.items)}));
  }
  if(!post&&path==='/api/merchant'){
    requireRole(user,'seller');
    const hours=weeklyHours(all('SELECT weekday,opens,closes FROM shop_hours WHERE shop=?',shop.id));
    const stats=one(`SELECT AVG(r.rating) AS rating,COUNT(*) AS review_count
      FROM reviews r JOIN bookings b ON b.id=r.booking WHERE b.shop=?`,shop.id);
    return {...shop,...stats,hours,reviews:shopReviews(shop.id),services:all(`SELECT *,${servicePhotoUrl} FROM services WHERE shop=? ORDER BY active DESC,id`,shop.id)};
  }
  if(post&&path==='/api/review'){
    requireRole(user,'customer');
    const id=num(b.id,1,1e12), rating=num(b.rating,1,5), comment=str(b.comment,500,false);
    return atomic(()=>{
      const booking=one('SELECT status FROM bookings WHERE id=? AND customer=?',id,user.id);
      if(!booking)fail('Pesanan tidak ditemukan.',404);
      if(!['Diterima','Selesai'].includes(booking.status))fail('Ulasan tersedia setelah pesanan diterima.',409);
      const result=run('INSERT INTO reviews(booking,rating,comment,created) VALUES(?,?,?,?) ON CONFLICT(booking) DO NOTHING',
        id,rating,comment,Date.now());
      if(!result.changes)fail('Pesanan ini sudah diberi ulasan.',409);
      return {};
    });
  }
  if(post&&path==='/api/schedule'){
    requireRole(user,'seller');
    saveHours(shop.id,b.hours);
    return {};
  }
  if(post&&path==='/api/shop'){
    requireRole(user,'seller');
    const fields=shopFields(b),photo=uploadedPhoto(b.photo);
    const phone=b.phone===undefined||b.phone===shop.phone?null:shopPhone(b.phone);
    atomic(()=>{
      run('UPDATE shops SET name=?,category=?,area=?,address=?,lat=?,lon=?,phone=COALESCE(?,phone) WHERE id=?',...fields,phone,shop.id);
      savePhoto('shop_photos',shop.id,photo);
    });
    return {};
  }
  if(post&&path==='/api/service'){
    requireRole(user,'seller');const fields=[str(b.name,90),str(b.description,300,false),num(b.price,1,10000000),num(b.minutes,5,720),b.active===false?0:1];
    const photo=uploadedPhoto(b.photo);
    atomic(()=>{
      let id;
      if(b.id!=null){
        id=num(b.id,1,1e9);
        if(!run('UPDATE services SET name=?,description=?,price=?,minutes=?,active=? WHERE shop=? AND id=?',...fields,shop.id,id).changes)fail('Layanan tidak ditemukan.',404);
      }else{
        id=run('INSERT INTO services(name,description,price,minutes,active,shop) VALUES(?,?,?,?,?,?)',...fields,shop.id).lastInsertRowid;
      }
      savePhoto('service_photos',id,photo);
    });
    return {};
  }
  if(post&&path==='/api/times'){
    requireRole(user,'customer');
    const shopId=num(b.shop,1,1e9), mins=num(b.minutes,1,21600), day=calendarDay(b.date);
    if(!day||!one('SELECT id FROM shops WHERE id=?',shopId))return [];
    const hours=hoursOn(shopId,day);
    if(!hours)return [];

    const result=[], now=Date.now();
    const busy=all("SELECT start,end FROM bookings WHERE shop=? AND status IN ('Menunggu','Perlu Konfirmasi','Diterima') AND start<? AND end>?",
      shopId,day.midnight+hours.closes*MINUTE,day.midnight+hours.opens*MINUTE);
    for(let slot=hours.opens;slot+mins<=hours.closes;slot+=SLOT_MINUTES){
      const start=day.midnight+slot*MINUTE, end=start+mins*MINUTE;
      if(!withinBookingWindow(start,now)||busy.some(b=>b.start<end&&b.end>start))continue;
      result.push(String(Math.floor(slot/60)).padStart(2,'0')+':'+String(slot%60).padStart(2,'0'));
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
      const [start,end]=period(b.shop,b.date,b.time,mins);
      if(one("SELECT id FROM bookings WHERE shop=? AND status IN ('Menunggu','Perlu Konfirmasi','Diterima') AND start<? AND end>?",b.shop,end,start))fail('Jadwal sudah terisi. Pilih jam lain.',409);
      const id=run('INSERT INTO bookings(customer,shop,start,end,items,subtotal,fee,request_key) VALUES(?,?,?,?,?,?,?,?)',user.id,b.shop,start,end,JSON.stringify(selected),sum,FEE,key).lastInsertRowid;
      return {id:Number(id)}
    })
  }
  if(post&&path==='/api/reschedule'){
    requireRole(user,'seller');
    const id=num(b.id,1,1e12);
    return atomic(()=>{
      const row=one('SELECT * FROM bookings WHERE id=?',id);
      if(!row)fail('Pesanan tidak ditemukan.',404);
      if(row.shop!==shop.id)fail('Akses ditolak.',403);
      if(row.status!=='Menunggu')fail('Jadwal hanya dapat diubah saat booking masih menunggu.',409);
      const items=JSON.parse(row.items),minutes=items.reduce((sum,item)=>sum+num(item.minutes,5,720),0);
      const [start,end]=period(shop.id,b.date,b.time,minutes);
      if(start===row.start)fail('Pilih jadwal yang berbeda dari waktu awal.',409);
      if(one("SELECT id FROM bookings WHERE shop=? AND id<>? AND status IN ('Menunggu','Perlu Konfirmasi','Diterima') AND start<? AND end>?",shop.id,id,end,start)){
        fail('Jadwal sudah terisi. Pilih tanggal atau jam lain.',409);
      }
      run("UPDATE bookings SET start=?,end=?,status='Perlu Konfirmasi',reason='Salon mengusulkan perubahan jadwal. Menunggu konfirmasi pelanggan.' WHERE id=?",start,end,id);
      return {}
    })
  }
  if(post&&path==='/api/status'){
    return atomic(()=>{
      const row=one('SELECT * FROM bookings WHERE id=?',num(b.id,1,1e12));if(!row)fail('Pesanan tidak ditemukan.',404);
      const next=b.status;let reason='';
      if(user.role==='customer'){
        if(row.customer!==user.id)fail('Akses ditolak.',403);
        if(next==='Dibatalkan'&&['Menunggu','Perlu Konfirmasi'].includes(row.status)){
          reason=row.status==='Perlu Konfirmasi'?'Pelanggan menolak usulan jadwal baru.':'Pesanan dibatalkan pelanggan.';
        }else if(next==='Diterima'&&row.status==='Perlu Konfirmasi'){
          reason='';
        }else fail('Perubahan status tidak tersedia untuk pesanan ini.',409);
      }else{
        requireRole(user,'seller');
        if(row.shop!==shop.id)fail('Akses ditolak.',403);
        if(!['Diterima','Ditolak','Selesai'].includes(next))fail('Status tidak valid.');
        if(next==='Ditolak')reason=str(b.reason,240);
        if(next==='Selesai'?(row.status!=='Diterima'||row.end>Date.now()):row.status!=='Menunggu'){
          fail('Perubahan status tidak tersedia untuk pesanan ini.',409);
        }
      }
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
    const media=path.match(/^\/media\/(shops|services)\/(\d{1,15})$/);
    if(media){
      if(!['GET','HEAD'].includes(req.method))fail('Metode tidak didukung.',405);
      const table=media[1]==='shops'?'shop_photos':'service_photos';
      const photo=one(`SELECT mime,data FROM ${table} WHERE id=?`,Number(media[2]));
      if(!photo)fail('Foto tidak ditemukan.',404);
      res.setHeader('Content-Type',photo.mime);
      res.setHeader('Content-Length',photo.data.length);
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.end(req.method==='HEAD'?undefined:photo.data);return;
    }
    const page=path==='/'?'/index.html':path==='/mitra'||path==='/mitra/'?'/mitra.html':decodeURIComponent(path);
    const file=resolve(root,'.'+page);
    if(!file.startsWith(resolve(root)+sep))fail('Tidak ditemukan.',404);
    const data=await readFile(file).catch(()=>fail('Tidak ditemukan.',404));
    res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.png':'image/png','.jpg':'image/jpeg'})[extname(file)]||'application/octet-stream');res.end(data)
  }catch(e){res.statusCode=e.status||500;res.setHeader('Content-Type','application/json');if(!e.status)console.error(e);res.end(JSON.stringify({error:e.status?e.message:'Terjadi kesalahan server.'}))}
}).listen(port,process.env.HOST||'127.0.0.1',()=>console.log('HaloBook siap di http://localhost:'+port));
