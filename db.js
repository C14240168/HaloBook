import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {randomBytes,scryptSync} from 'node:crypto';
const dir=process.env.HALO_DATA || fileURLToPath(new URL('./data/',import.meta.url));
mkdirSync(dir,{recursive:true});
export const db=new DatabaseSync(dir+'/halobook.sqlite');
db.exec(`
PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('customer','seller')));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY,owner INTEGER UNIQUE REFERENCES users,name TEXT NOT NULL,category TEXT NOT NULL,area TEXT NOT NULL,address TEXT NOT NULL,lat REAL,lon REAL,photo TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY,shop INTEGER NOT NULL REFERENCES shops,name TEXT NOT NULL,description TEXT NOT NULL,price INTEGER NOT NULL,minutes INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS shop_photos(id INTEGER PRIMARY KEY REFERENCES shops ON DELETE CASCADE,mime TEXT NOT NULL,data BLOB NOT NULL,version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS shop_hours(
  shop INTEGER NOT NULL REFERENCES shops ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  opens INTEGER,
  closes INTEGER,
  PRIMARY KEY(shop,weekday),
  CHECK((opens IS NULL AND closes IS NULL) OR
    (opens IS NOT NULL AND closes IS NOT NULL AND opens>=0 AND opens<closes AND closes<=1440))
);
CREATE TABLE IF NOT EXISTS service_photos(id INTEGER PRIMARY KEY REFERENCES services ON DELETE CASCADE,mime TEXT NOT NULL,data BLOB NOT NULL,version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY,customer INTEGER NOT NULL REFERENCES users,shop INTEGER NOT NULL REFERENCES shops,start INTEGER NOT NULL,end INTEGER NOT NULL,items TEXT NOT NULL,subtotal INTEGER NOT NULL,fee INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'Menunggu',reason TEXT NOT NULL DEFAULT '',request_key TEXT NOT NULL,UNIQUE(customer,request_key));
CREATE TABLE IF NOT EXISTS reviews(
  booking INTEGER PRIMARY KEY REFERENCES bookings ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS favorites(
  customer INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  shop INTEGER NOT NULL REFERENCES shops ON DELETE CASCADE,
  PRIMARY KEY(customer,shop)
);
CREATE INDEX IF NOT EXISTS calendar ON bookings(shop,start,end,status);
`);
export const one=(sql,...args)=>db.prepare(sql).get(...args);
export const all=(sql,...args)=>db.prepare(sql).all(...args);
export const run=(sql,...args)=>db.prepare(sql).run(...args);
export function atomic(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}
  catch(error){db.exec('ROLLBACK');throw error}
}
const demoPhones={elite:'08xx-xxxx-2714',glow:'08xx-xxxx-5392',klasik:'08xx-xxxx-8063'};
atomic(()=>{
  if(one("SELECT 1 FROM pragma_table_info('shops') WHERE name='phone'"))return;
  db.exec("ALTER TABLE shops ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  for(const [account,phone] of Object.entries(demoPhones)){
    run('UPDATE shops SET phone=? WHERE owner=(SELECT id FROM users WHERE email=?)',phone,account+'@example.test');
  }
});
export function seed(){
  if(one('SELECT id FROM shops LIMIT 1'))return;
  const examples=[
    ['Elite Barbershop','Barbershop','Darmo','Jl. Raya Darmo No. 12, Surabaya',-7.291,112.739,'elite',[['Wolf Cut','Potongan berlayer dengan tekstur ringan.',45000,45],['Hair Wash','Cuci rambut dan pijat kepala.',20000,15]]],
    ['Glow Salon','Salon','Rungkut','Jl. Rungkut Asri No. 8, Surabaya',-7.324,112.784,'glow',[['Creambath','Perawatan rambut dan kulit kepala.',65000,60],['Hair Coloring','Pewarnaan satu warna.',180000,120]]],
    ['Klasik Barber','Barbershop','Sukolilo','Jl. Keputih No. 6, Surabaya',-7.291,112.802,'klasik',[['Classic Cut','Potongan klasik dan styling.',35000,30]]]
  ];
  const credentials=[];
  atomic(()=>{
    for(const [name,cat,area,addr,lat,lon,photo,services] of examples){
      const pass=randomBytes(12).toString('base64url'),salt=randomBytes(16).toString('hex');
      const email=photo+'@example.test';
      const owner=run('INSERT INTO users(name,email,hash,role) VALUES(?,?,?,?)','Mitra '+name,email,salt+':'+scryptSync(pass,salt,64).toString('hex'),'seller').lastInsertRowid;
      credentials.push(email+' / '+pass);
      const shop=run('INSERT INTO shops(owner,name,category,area,address,lat,lon,photo,phone) VALUES(?,?,?,?,?,?,?,?,?)',Number(owner),name,cat,area,addr,lat,lon,photo,demoPhones[photo]).lastInsertRowid;
      for(const svc of services)run('INSERT INTO services(shop,name,description,price,minutes) VALUES(?,?,?,?,?)',Number(shop),...svc)
    }
  });
  console.log('Akun mitra contoh (email / password), simpan untuk demo lokal:');
  credentials.forEach(line=>console.log(line));
}
