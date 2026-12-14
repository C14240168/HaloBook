import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';

async function startTestServer(t){
  const data=await mkdtemp(join(tmpdir(),'halobook-test-'));
  const probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const server=spawn(process.execPath,['server.js'],{cwd:new URL('../',import.meta.url),env:{...process.env,HALO_DATA:data,PORT:String(port)},stdio:['ignore','pipe','inherit']});
  t.after(async()=>{const exit=once(server,'exit');server.kill();await exit;await rm(data,{recursive:true,force:true})});
  for await(const chunk of server.stdout){if(chunk.toString().includes('HaloBook siap'))break}
  const url='http://127.0.0.1:'+port;
  async function call(path,body,cookie='',portal){
    const headers={'Content-Type':'application/json',Cookie:cookie};
    if(portal)headers['X-Halo-Portal']=portal;
    const res=await fetch(url+'/api/'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
    return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  return {call,url,data};
}

test('Booking dua peran, harga historis, penolakan dan benturan jadwal',async t=>{
  const {call}=await startTestServer(t);
  const base={name:'Mitra',email:'mitra@test.id',password:'password-demo',role:'seller',category:'Salon',shopName:'Studio Tes',area:'Darmo',address:'Surabaya',lat:null,lon:null};
  const seller=(await call('register',base)).cookie;
  const other=(await call('register',{...base,email:'kedua@test.id'})).cookie;
  const customer=(await call('register',{...base,email:'pelanggan@test.id',role:'customer'})).cookie;
  assert.equal((await call('login',{email:base.email,password:'salah'})).status,401);
  const svc={name:'Wolf Cut',description:'Layer',price:45000,minutes:45,active:true};
  assert.equal((await call('service',svc,customer)).status,403);
  await call('service',svc,seller);await call('service',{...svc,name:'Hair Wash',price:20000,minutes:15},seller);
  const shop=(await call('merchant',null,seller)).data;
  const date=new Date(Date.now()+86400000*2).toISOString().slice(0,10);
  let b={shop:shop.id,ids:[shop.services[0].id],time:'10:00',date,minutes:45,total:55000,key:'first'};
  assert.equal((await call('book',b)).status,401);
  const times=async()=> (await call('times',{shop:shop.id,date,minutes:45},customer)).data;
  assert.ok((await times()).includes('10:15'));
  const first=await call('book',b,customer);assert.equal(first.status,200);
  assert.equal((await call('book',b,customer)).data.id,first.data.id);
  assert.equal((await call('book',{...b,time:'10:15',key:'overlap'},customer)).status,409);
  assert.ok(!(await times()).includes('10:15'));
  const decision={id:first.data.id,status:'Ditolak',reason:'Stylist berhalangan'};
  assert.equal((await call('status',decision,other)).status,403);
  assert.equal((await call('status',decision,seller)).status,200);
  assert.ok((await times()).includes('10:15'));
  b={...b,ids:shop.services.map(s=>s.id),minutes:60,total:75000,key:'second'};
  const second=await call('book',b,customer);assert.equal(second.status,200);
  await call('service',{...svc,id:shop.services[0].id,price:90000,active:false},seller);
  assert.equal((await call('status',{id:second.data.id,status:'Diterima'},seller)).status,200);
  assert.equal((await call('status',{id:second.data.id,status:'Dibatalkan'},customer)).status,409);
  const [row,old]=(await call('orders',null,customer)).data;
  assert.equal(row.subtotal,65000);assert.equal(row.fee,10000);assert.equal(row.status,'Diterima');
  assert.equal(old.reason,decision.reason);assert.equal((await call('orders',null,other)).data.length,0);
  await call('logout',{},customer);assert.equal((await call('orders',null,customer)).status,401);
});

test('Sesi pembeli dan mitra terpisah dan foto katalog dikelola pemilik',async t=>{
  const {call,url}=await startTestServer(t);
  assert.equal((await fetch(url+'/mitra')).status,200);
  const demoPhones=(await call('home')).data.shops.map(shop=>shop.phone);
  assert.equal(new Set(demoPhones).size,3);
  for(const phone of demoPhones)assert.match(phone,/^08xx-xxxx-\d{4}$/);
  const seller={name:'Mitra',email:'mitra@test.id',password:'password-demo',role:'seller',category:'Salon',shopName:'Studio Foto',area:'Darmo',address:'Jl. Raya Darmo, Surabaya',lat:-7.29,lon:112.74};
  const buyer={name:'Pembeli',email:'pembeli@test.id',password:seller.password,role:'customer'};
  const initialPhone='031-0000-1234';
  assert.equal((await call('register',{...seller,phone:'abc'},'','seller')).status,400);
  const signup=await call('register',{...seller,phone:initialPhone},'','seller');
  assert.equal(signup.status,200);
  assert.equal((await call('register',{...seller,email:'salah@test.id'},'','customer')).status,403);
  assert.equal((await call('login',seller,'','customer')).status,403);
  const sellerLogin=await call('login',seller,signup.cookie,'seller');
  assert.equal(sellerLogin.status,200);
  assert.equal((await call('home',null,sellerLogin.cookie,'customer')).data.user,null);
  const buyerSignup=await call('register',buyer,sellerLogin.cookie,'customer');
  assert.equal(buyerSignup.status,200);
  assert.equal((await call('login',buyer,'','seller')).status,403);
  const cookies=sellerLogin.cookie+'; '+buyerSignup.cookie;
  assert.equal((await call('home',null,cookies,'seller')).data.user.email,seller.email);
  assert.equal((await call('home',null,cookies,'customer')).data.user.email,buyer.email);
  assert.equal((await call('merchant',null,cookies,'customer')).status,403);

  const png=await readFile(new URL('../public/brand/h.png',import.meta.url));
  const jpg=await readFile(new URL('../public/photos/klasik.jpg',import.meta.url));
  const photo=png.toString('base64');
  const svc={name:'Hair Cut',description:'Potong rambut',price:45000,minutes:45};
  assert.equal((await call('service',{...svc,photo},cookies,'customer')).status,403);
  assert.equal((await call('service',{...svc,photo},cookies,'seller')).status,200);
  assert.equal((await call('shop',{...seller,photo},cookies,'seller')).status,200);
  const shop=(await call('merchant',null,cookies,'seller')).data;
  const [service]=shop.services;
  const publicShop=(await call('home')).data.shops.find(row=>row.id===shop.id);
  assert.equal(shop.phone,initialPhone);
  assert.equal(publicShop.phone,initialPhone);
  assert.equal(publicShop.photo_url,shop.photo_url);
  assert.equal(publicShop.services[0].photo_url,service.photo_url);
  for(const photoUrl of [shop.photo_url,service.photo_url]){
    const image=await fetch(url+photoUrl);
    assert.equal(image.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
  }
  const other=(await call('register',{...seller,email:'other@test.id'},'','seller')).cookie;
  assert.equal((await call('service',{...svc,id:service.id,photo},other,'seller')).status,404);
  assert.equal((await call('service',{...svc,id:service.id,name:'Nama gagal',photo:'bm8='},cookies,'seller')).status,400);
  const unchanged=(await call('merchant',null,cookies,'seller')).data.services[0];
  assert.equal(unchanged.name,svc.name);
  assert.equal(unchanged.photo_url,service.photo_url);

  const phone='+62 812-0000-0000';
  const moved={...seller,address:'Alamat baru',lat:-7.324,lon:112.784};
  assert.equal((await call('shop',{...moved,phone},cookies,'customer')).status,403);
  assert.equal((await call('shop',{...moved,phone:'08xx-xxxx-0000'},cookies,'seller')).status,400);
  assert.equal((await call('shop',{...moved,phone},cookies,'seller')).status,200);
  assert.equal((await call('shop',moved,cookies,'seller')).status,200);
  const movedShop=(await call('home',null,cookies,'customer')).data.shops.find(row=>row.id===shop.id);
  assert.deepEqual([movedShop.address,movedShop.lat,movedShop.lon],[moved.address,moved.lat,moved.lon]);
  assert.equal(movedShop.photo_url,shop.photo_url);
  assert.equal(movedShop.phone,phone);
  assert.equal((await call('shop',{...moved,lat:null,lon:null,photo:jpg.toString('base64')},cookies,'seller')).status,200);
  assert.equal((await call('service',{...svc,id:service.id,photo:jpg.toString('base64')},cookies,'seller')).status,200);
  const refreshed=(await call('merchant',null,cookies,'seller')).data;
  assert.deepEqual([refreshed.address,refreshed.lat,refreshed.lon],[moved.address,null,null]);
  assert.notEqual(refreshed.photo_url,shop.photo_url);
  assert.notEqual(refreshed.services[0].photo_url,service.photo_url);
  const replacement=await fetch(url+refreshed.services[0].photo_url);
  assert.equal(replacement.headers.get('content-type'),'image/jpeg');
  assert.deepEqual(Buffer.from(await replacement.arrayBuffer()),jpg);
  assert.equal((await call('shop',{...moved,phone:''},cookies,'seller')).status,200);
  assert.equal((await call('merchant',null,cookies,'seller')).data.phone,'');
  assert.equal((await call('logout',{},cookies,'customer')).status,200);
  assert.equal((await call('home',null,cookies,'customer')).data.user,null);
  assert.equal((await call('home',null,cookies,'seller')).data.user.email,seller.email);
});

test('Mitra mengatur jam per hari dan booking mengikuti jadwal salon',async t=>{
  const {call}=await startTestServer(t);
  const seller={name:'Mitra',email:'jadwal@test.id',password:'password-demo',role:'seller',category:'Salon',shopName:'Studio Jadwal',area:'Darmo',address:'Surabaya'};
  const merchant=(await call('register',seller,'','seller')).cookie;
  const buyer=(await call('register',{name:'Pembeli',email:'booking@test.id',password:seller.password,role:'customer'},'','customer')).cookie;
  const another=(await call('register',{...seller,email:'salon-lain@test.id'},'','seller')).cookie;
  const service={name:'Hair Cut',description:'Potong rambut',price:45000,minutes:25};
  assert.equal((await call('service',service,merchant,'seller')).status,200);
  const shop=(await call('merchant',null,merchant,'seller')).data;
  const otherShop=(await call('merchant',null,another,'seller')).data;
  const date=new Date(Date.now()+2*86400000+7*3600000).toISOString().slice(0,10);
  const nextDate=new Date(Date.now()+3*86400000+7*3600000).toISOString().slice(0,10);
  const weekday=new Date(date).getUTCDay(), nextWeekday=new Date(nextDate).getUTCDay();
  const times=(day,shopId=shop.id,minutes=25)=>call('times',{shop:shopId,date:day,minutes},buyer,'customer');
  assert.deepEqual(shop.hours[weekday],{opens:540,closes:1260});
  assert.equal((await times(date)).data[0],'09:00');

  const hours=Array(7).fill(null);
  hours[weekday]={opens:610,closes:665};
  hours[nextWeekday]={opens:1410,closes:1440};
  const invalid=hours.slice();
  invalid[weekday]={opens:610,closes:600};
  assert.equal((await call('schedule',{hours:invalid},merchant,'seller')).status,400);
  assert.equal((await call('schedule',{hours},buyer,'customer')).status,403);
  assert.equal((await call('schedule',{hours},merchant,'seller')).status,200);
  assert.deepEqual((await call('merchant',null,merchant,'seller')).data.hours,hours);
  assert.deepEqual((await call('home')).data.shops.find(s=>s.id===shop.id).hours,hours);
  assert.equal((await times(date,otherShop.id)).data[0],'09:00');
  assert.deepEqual((await times(date)).data,['10:10','10:25','10:40']);
  assert.deepEqual((await times(nextDate,shop.id,30)).data,['23:30']);

  const booking={shop:shop.id,ids:[shop.services[0].id],date,minutes:25,total:55000,key:'custom-hours'};
  const book=(time,request=booking)=>call('book',{...request,time},buyer,'customer');
  assert.equal((await book('10:15')).status,409);
  assert.equal((await book('10:55')).status,409);
  const placed=await book('10:25');
  assert.equal(placed.status,200);
  assert.deepEqual((await times(date)).data,[]);

  hours[weekday]=null;
  assert.equal((await call('schedule',{hours},merchant,'seller')).status,200);
  const followingWeek=new Date(Date.parse(date)+7*86400000).toISOString().slice(0,10);
  assert.deepEqual((await times(followingWeek)).data,[]);
  assert.equal((await book('10:10',{...booking,date:followingWeek,key:'closed-day'})).status,409);
  assert.equal((await book('10:25')).data.id,placed.data.id);
  assert.equal((await call('orders',null,merchant,'seller')).data[0].status,'Menunggu');
});

test('Portal pelanggan dan dashboard mitra disajikan pada jalur terpisah',async t=>{
  const {url}=await startTestServer(t);
  const [buyer,merchant]=await Promise.all([fetch(url+'/'),fetch(url+'/mitra')]);
  assert.equal(buyer.status,200);
  assert.equal(merchant.status,200);
  assert.match(await buyer.text(),/src="\/app\.js"/);
  const merchantHtml=await merchant.text();
  assert.match(merchantHtml,/src="\/mitra\.js"/);
  assert.match(merchantHtml,/href="\/mitra\.css"/);
});

test('Usulan jadwal ulang menunggu konfirmasi pelanggan dan menahan slot',async t=>{
  const {call}=await startTestServer(t);
  const sellerData={name:'Mitra',email:'reschedule@test.id',password:'password-demo',role:'seller',category:'Salon',shopName:'Studio Jadwal Ulang',area:'Darmo',address:'Surabaya'};
  const seller=(await call('register',sellerData,'','seller')).cookie;
  const otherSeller=(await call('register',{...sellerData,email:'reschedule-other@test.id'},'','seller')).cookie;
  const customer=(await call('register',{name:'Pelanggan',email:'reschedule-customer@test.id',password:sellerData.password,role:'customer'},'','customer')).cookie;
  const anotherCustomer=(await call('register',{name:'Pelanggan Dua',email:'reschedule-customer-2@test.id',password:sellerData.password,role:'customer'},'','customer')).cookie;
  assert.equal((await call('service',{name:'Potong Rambut',price:45000,minutes:30},seller,'seller')).status,200);
  const shop=(await call('merchant',null,seller,'seller')).data;
  const date=new Date(Date.now()+2*86400000+7*3600000).toISOString().slice(0,10);
  const book=(cookie,time,key)=>call('book',{shop:shop.id,ids:[shop.services[0].id],date,time,minutes:30,total:55000,key},cookie,'customer');
  const first=(await book(customer,'09:00','reschedule-first')).data;
  const second=(await book(anotherCustomer,'10:00','reschedule-second')).data;
  assert.equal((await call('reschedule',{id:first.id,date,time:'09:00'},seller,'seller')).status,409);
  assert.equal((await call('reschedule',{id:first.id,date,time:'10:00'},seller,'seller')).status,409);
  assert.equal((await call('reschedule',{id:first.id,date,time:'22:00'},seller,'seller')).status,409);
  assert.equal((await call('reschedule',{id:first.id,date,time:'09:30'},otherSeller,'seller')).status,403);
  assert.equal((await call('reschedule',{id:first.id,date,time:'09:30'},seller,'seller')).status,200);
  let orders=(await call('orders',null,customer,'customer')).data;
  assert.equal(orders.find(row=>row.id===first.id).status,'Perlu Konfirmasi');
  assert.equal(orders.find(row=>row.id===first.id).start,Date.parse(date+'T09:30:00+07:00'));
  let times=(await call('times',{shop:shop.id,date,minutes:30},anotherCustomer,'customer')).data;
  assert.ok(!times.includes('09:30'));
  assert.ok(!times.includes('09:45'));
  assert.equal((await call('status',{id:first.id,status:'Diterima'},customer,'customer')).status,200);
  assert.equal((await call('status',{id:first.id,status:'Dibatalkan'},customer,'customer')).status,409);
  assert.equal((await call('reschedule',{id:first.id,date,time:'11:00'},seller,'seller')).status,409);
  times=(await call('times',{shop:shop.id,date,minutes:30},anotherCustomer,'customer')).data;
  assert.ok(!times.includes('09:30'));

  const third=(await book(customer,'11:00','reschedule-third')).data;
  assert.equal((await call('reschedule',{id:third.id,date,time:'12:00'},seller,'seller')).status,200);
  assert.equal((await call('status',{id:third.id,status:'Dibatalkan'},customer,'customer')).status,200);
  orders=(await call('orders',null,customer,'customer')).data;
  assert.equal(orders.find(row=>row.id===third.id).status,'Dibatalkan');
  times=(await call('times',{shop:shop.id,date,minutes:30},anotherCustomer,'customer')).data;
  assert.ok(times.includes('12:00'));
  assert.equal((await call('reschedule',{id:second.id,date,time:'12:00'},seller,'seller')).status,200);
});

test('Pemilik bisa memberi rating setelah booking diterima atau selesai',async t=>{
  const {call,data}=await startTestServer(t);
  const sellerInfo={name:'Mitra',email:'review-seller@test.id',password:'password-demo',role:'seller',category:'Salon',shopName:'Studio Review',area:'Darmo',address:'Surabaya'};
  const seller=(await call('register',sellerInfo,'','seller')).cookie;
  const buyerInfo={name:'Andi Pembeli',email:'review-buyer@test.id',password:sellerInfo.password,role:'customer'};
  const buyer=(await call('register',buyerInfo,'','customer')).cookie;
  const other=(await call('register',{...buyerInfo,name:'Citra Pembeli',email:'review-other@test.id'},'','customer')).cookie;
  assert.equal((await call('service',{name:'Potong Rambut',price:45000,minutes:30},seller,'seller')).status,200);
  const shop=(await call('merchant',null,seller,'seller')).data;
  assert.equal(shop.rating,null);
  assert.equal(shop.review_count,0);
  assert.deepEqual(shop.reviews,[]);
  const publicReviews=()=>call('shops/'+shop.id+'/reviews');
  assert.deepEqual((await publicReviews()).data,[]);

  const date=new Date(Date.now()+2*86400000+7*3600000).toISOString().slice(0,10);
  const book=async(cookie,time)=>{
    const result=await call('book',{shop:shop.id,ids:[shop.services[0].id],date,time,minutes:30,total:55000,key:'review-'+time},cookie,'customer');
    assert.equal(result.status,200);
    return result.data.id;
  };
  const first=await book(buyer,'10:00'), second=await book(other,'11:00');
  assert.equal((await call('review',{id:first,rating:5})).status,401);
  assert.equal((await call('review',{id:first,rating:5},seller,'seller')).status,403);
  assert.equal((await call('review',{id:first,rating:5},other,'customer')).status,404);
  assert.equal((await call('review',{id:first,rating:5},buyer,'customer')).status,409);

  for(const id of [first,second])assert.equal((await call('status',{id,status:'Diterima'},seller,'seller')).status,200);
  assert.equal((await call('review',{id:first,rating:6},buyer,'customer')).status,400);
  assert.equal((await call('review',{id:first,rating:5,comment:'x'.repeat(501)},buyer,'customer')).status,400);
  assert.equal((await call('review',{id:first,rating:5,comment:'  Hasilnya rapi.  '},buyer,'customer')).status,200);
  assert.equal((await call('review',{id:first,rating:2},buyer,'customer')).status,409);
  const database=new DatabaseSync(join(data,'halobook.sqlite'));
  try{
    const now=Date.now();
    database.prepare('UPDATE bookings SET start=?,end=? WHERE id=?').run(now-3600000,now-1800000,second);
  }finally{database.close()}
  assert.equal((await call('status',{id:second,status:'Selesai'},seller,'seller')).status,200);
  assert.equal((await call('review',{id:second,rating:4},other,'customer')).status,200);

  const reviews=(await publicReviews()).data;
  assert.equal(reviews.length,2);
  const posted=reviews.find(r=>r.rating===5);
  assert.equal(posted.comment,'Hasilnya rapi.');
  assert.equal(posted.reviewer,'Andi');
  assert.deepEqual(Object.keys(posted).sort(),['comment','created','rating','reviewer']);
  const shops=(await call('home')).data.shops;
  assert.equal(shops.find(s=>s.id===shop.id).rating,4.5);
  assert.ok(shops.filter(s=>s.id!==shop.id).every(s=>s.review_count===0));
  const merchant=(await call('merchant',null,seller,'seller')).data;
  assert.equal(merchant.rating,4.5);
  assert.equal(merchant.review_count,2);
  assert.deepEqual(merchant.reviews,reviews);
  const [order]=(await call('orders',null,buyer,'customer')).data;
  assert.equal(order.rating,5);
  assert.equal(order.review_comment,'Hasilnya rapi.');
});

test('Profil dan favorit hanya berubah untuk akun pembeli yang masuk',async t=>{
  const {call}=await startTestServer(t);
  const signup={name:'Pembeli',email:'profile@test.id',password:'password-demo',role:'customer'};
  const buyer=(await call('register',signup,'','customer')).cookie;
  const other=(await call('register',{...signup,email:'another-profile@test.id'},'','customer')).cookie;
  const shop=(await call('home')).data.shops[0].id;
  assert.equal((await call('profile',{name:'Nama Baru'})).status,401);
  assert.equal((await call('profile',{name:'  Nama Baru  ',email:'changed@test.id'},buyer,'customer')).status,200);
  const home=async cookie=>(await call('home',null,cookie,'customer')).data;
  assert.equal((await home(buyer)).user.name,'Nama Baru');
  assert.equal((await home(buyer)).user.email,signup.email);
  assert.equal((await home(other)).user.name,signup.name);
  assert.equal((await call('favorite',{shop,active:true})).status,401);
  assert.equal((await call('favorite',{shop,active:true},buyer,'customer')).status,200);
  assert.equal((await call('favorite',{shop,active:true},buyer,'customer')).status,200);
  assert.deepEqual((await home(buyer)).favorites,[shop]);
  assert.deepEqual((await home(other)).favorites,[]);
  assert.equal((await call('favorite',{shop,active:false},buyer,'customer')).status,200);
  assert.deepEqual((await home(buyer)).favorites,[]);
});
