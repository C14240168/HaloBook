import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';

test('Booking dua peran, harga historis, penolakan dan benturan jadwal',async t=>{
  const data=await mkdtemp(join(tmpdir(),'halobook-test-'));
  const probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const server=spawn(process.execPath,['server.js'],{cwd:new URL('../',import.meta.url),env:{...process.env,HALO_DATA:data,PORT:String(port)},stdio:['ignore','pipe','inherit']});
  t.after(async()=>{const exit=once(server,'exit');server.kill();await exit;await rm(data,{recursive:true,force:true})});
  for await(const chunk of server.stdout){if(chunk.toString().includes('HaloBook siap'))break}
  async function call(path,body,cookie=''){
    const res=await fetch('http://127.0.0.1:'+port+'/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined});
    return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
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
