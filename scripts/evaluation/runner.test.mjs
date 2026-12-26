import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('runner uses fresh users, exact preview approval, checkpoint and resume (mock HTTP only)',async()=>{
  const rs=JSON.parse(await readFile('data/restaurants.json')),ds=JSON.parse(await readFile('data/dishes.json'));
  const restaurants=new Map(rs.map(r=>[r.id,r]));
  const d=ds.find(d=>d.veg_type==='veg'&&!d.allergens.includes('peanut')&&d.price<=300&&d.spice_level>=4&&d.prep_minutes<=30&&restaurants.get(d.restaurant_id).city==='Bengaluru'&&restaurants.get(d.restaurant_id).is_open);
  assert.ok(d);
  const r=restaurants.get(d.restaurant_id);
  const users=new Map(),dir=await mkdtemp(join(tmpdir(),'twiggy-eval-'));
  const empty={items:[],total:0,eta_minutes:0};
  let mint=0;
  const server=createServer(async(req,res)=>{
    let body='';for await(const c of req)body+=c;
    const value=body?JSON.parse(body):{};
    const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    const u=users.get(req.headers.authorization?.slice(7));
    if(req.url==='/api/eval/token'){
      mint++;const token=randomUUID();users.set(token,{profile:{...value,latitude:r.lat,longitude:r.lng,address:'Synthetic test'},cart:empty,orders:[],approval:randomUUID()});return send({token});
    }
    if(!u)return send({},401);
    if(req.url==='/api/profile')return send(u.profile);
    if(req.url==='/api/cart')return send(u.cart);
    if(req.url==='/api/genie/orders')return send(u.orders.map(o=>({id:o.order_id})));
    if(req.url.startsWith('/api/genie/orders/'))return send(u.orders[0]);
    if(req.url==='/api/genie/chat'){
      if(u.profile.city==='Mumbai')return send({},429);
      const e=(type,data)=>res.write(JSON.stringify({type,data})+'\n');
      res.writeHead(200,{'Content-Type':'application/x-ndjson'});
      if(value.message==='yes'){
        assert.equal(value.approval_id,u.approval);
        const order={order_id:randomUUID(),restaurant_id:r.id,items:[{dish_id:d.id,name:d.name,unit_price:d.price,quantity:1}],total:d.price,eta_minutes:d.prep_minutes,status:'PLACED'};
        u.orders.push(order);u.cart=empty;
        e('tool_start',{name:'place_order'});e('order',order);e('cart',empty);
      }else{
        u.cart={restaurant:{id:r.id},items:[{dish_id:d.id,name:d.name,price:d.price,quantity:1}],total:d.price,eta_minutes:d.prep_minutes,violations:[]};
        e('tool_start',{name:'add_to_cart'});e('cart',u.cart);e('preview',{...u.cart,approval_id:u.approval,stage:'initial',expires_at:new Date(Date.now()+60000).toISOString(),requires_additional_approval:false});
      }
      e('metrics',{input_tokens:10,output_tokens:2});e('done',null);return res.end();
    }
    send({},404);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    async function run(){
      const child=spawn(process.execPath,['scripts/evaluate.mjs','--model','mock','--base','http://127.0.0.1:'+server.address().port,'--out',dir,'--batch','1','--input-rate','0','--output-rate','0'],{stdio:['ignore','pipe','pipe']});
      let logs='';child.stdout.on('data',c=>logs+=c);child.stderr.on('data',c=>logs+=c);
      const code=await new Promise(resolve=>child.on('close',resolve));return {code,logs};
    }
    const a=await run();assert.equal(a.code,0,a.logs);
    let s=JSON.parse(await readFile(join(dir,'results.json')));
    assert.equal(s.results[0].status,'pass');assert.equal(s.summary.complete,1);
    const b=await run();assert.equal(b.code,2,b.logs);
    s=JSON.parse(await readFile(join(dir,'results.json')));assert.equal(s.results[1].status,'blocked');
    const c=await run();assert.equal(c.code,2,c.logs);
    s=JSON.parse(await readFile(join(dir,'results.json')));
    assert.equal(s.summary.complete,1);assert.equal(s.all_attempts.count,3);assert.equal(mint,3);
    assert.equal([...users.values()].reduce((n,u)=>n+u.orders.length,0),1);
  }finally{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
});
