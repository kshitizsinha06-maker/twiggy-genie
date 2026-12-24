"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";

const API=process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const cities:Record<string,[number,number]>={Bengaluru:[12.9716,77.5946],Mumbai:[19.076,72.8777],Delhi:[28.6139,77.209],Hyderabad:[17.385,78.4867],Chennai:[13.0827,80.2707],Pune:[18.5204,73.8567]};
const allergens=["peanut","tree_nut","dairy","egg","gluten","shellfish","soy"];
const dietNames:Record<string,string>={veg:"Vegetarian",jain:"Jain",eggetarian:"Eggetarian",nonveg:"Non-vegetarian"};
type Profile={city:string;address:string;latitude:number;longitude:number;diet:string;allergens:string[];budget:number};
type Item={id:string;name:string;quantity:number;price:number;line_total:number;veg_type:string;allergens:string[]};
type Cart={items:Item[];restaurant:{name:string}|null;total:number;subtotal:number;delivery_fee:number;eta_minutes:number;default_budget:number;requires_additional_approval:boolean;violations:{message:string}[]};
type Preview=Cart&{confirmation_id:string;approval_id:string;expires_at:string;stage:"initial"|"extra";approval_reasons:string[]};
type Order={id?:string;order_id?:string;status:string;total:number;eta_minutes?:number;etaMinutes?:number;restaurant?:{name:string};items?:{name:string;quantity:number}[]};
type Trace={name:string;ok?:boolean;summary?:string;args?:unknown};
type Message={role:"user"|"assistant";text:string;trace?:Trace[];preview?:Preview;order?:Order};
const money=(v:number)=>"₹"+v.toLocaleString("en-IN");
const initialProfile:Profile={city:"Bengaluru",address:"",latitude:12.9716,longitude:77.5946,diet:"veg",allergens:[],budget:500};
const orderId=(o:Order)=>o.order_id??o.id??"";
const statuses=["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED"];

async function request(path:string,token?:string,method="GET",body?:unknown){
  const res=await fetch(API+path,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body!==undefined?{"Content-Type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error?.message??"Request failed ("+res.status+")");
  return data;
}

function ProfileFields({value,setValue}:{value:Profile;setValue:(p:Profile)=>void}){
  return <div className="profile-fields">
    <label>Delivery city<select value={value.city} onChange={e=>{const city=e.target.value;setValue({...value,city,latitude:cities[city]![0],longitude:cities[city]![1]});}}>{Object.keys(cities).map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Delivery address<input required minLength={5} value={value.address} placeholder="Street, neighbourhood, building" onChange={e=>setValue({...value,address:e.target.value})}/></label>
    <div className="two-fields"><label>Latitude<input required type="number" step="any" min="-90" max="90" value={value.latitude} onChange={e=>setValue({...value,latitude:Number(e.target.value)})}/></label><label>Longitude<input required type="number" step="any" min="-180" max="180" value={value.longitude} onChange={e=>setValue({...value,longitude:Number(e.target.value)})}/></label></div>
    <p className="hint">Default coordinates are approximate city centres. Enter your delivery location coordinates for a better ETA.</p>
    <div className="two-fields"><label>Diet<select value={value.diet} onChange={e=>setValue({...value,diet:e.target.value})}>{Object.entries(dietNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Default budget (₹)<input type="number" min="1" max="100000" required value={value.budget} onChange={e=>setValue({...value,budget:Number(e.target.value)})}/></label></div>
    <fieldset><legend>Exclude allergens</legend><div className="chips">{allergens.map(a=><label className={"checkchip "+(value.allergens.includes(a)?"selected":"")} key={a}><input type="checkbox" checked={value.allergens.includes(a)} onChange={e=>setValue({...value,allergens:e.target.checked?[...value.allergens,a]:value.allergens.filter(x=>x!==a)})}/>{a.replace("_"," ")}</label>)}</div></fieldset>
  </div>;
}
function Login({onAuth}:{onAuth:(token:string,profile:Profile)=>void}){
  const [signup,setSignup]=useState(false),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[profile,setProfile]=useState(initialProfile),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{
    const r=await request("/api/auth/"+(signup?"signup":"login"),undefined,"POST",{email,password,...(signup?{profile}:{})});
    onAuth(r.token,r.user.profile);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <main className="auth-shell"><section className="auth-intro"><div className="brand"><span className="brand-mark">✳</span> twiggy<span className="brand-genie">genie</span></div><div><p className="eyebrow">YOUR FOOD, YOUR WAY</p><h1>Good food.<br/>Just ask.</h1><p>Your cravings, budget and preferences in one conversation. Genie finds something that fits.</p><div className="sample-bubble">Something spicy under ₹300, no peanuts.</div><div className="sample-answer">Let’s find you a tasty vegetarian option.</div></div><p className="hint">A simulated food delivery experience.</p></section><section className="auth-form"><div className="auth-inner"><h2>{signup?"Create your account":"Welcome back"}</h2><p className="muted">{signup?"Tell us what works for you.":"Sign in to start ordering with Genie."}</p><form onSubmit={submit}><label>Email<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label><label>Password<input type="password" autoComplete={signup?"new-password":"current-password"} required minLength={signup?8:1} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password"/></label>{signup&&<ProfileFields value={profile} setValue={setProfile}/>}
    {error&&<p role="alert" className="error">{error}</p>}<button className="primary full" disabled={busy}>{busy?"Please wait…":signup?"Create account":"Sign in"}</button></form><p className="switch-text">{signup?"Already have an account?":"New to Twiggy?"} <button className="link" onClick={()=>{setSignup(!signup);setError("");}}>{signup?"Sign in":"Create an account"}</button></p></div></section></main>;
}
function OrderCard({order,onCancel,busy}:{order:Order;onCancel:()=>void;busy:boolean}){
  const idx=statuses.indexOf(order.status);
  return <div className="order-card"><div className="card-heading"><strong>{order.restaurant?.name??"Your order"}</strong><span className={"status "+(order.status==="CANCELLED"?"cancelled":"")}>{order.status.replaceAll("_"," ")}</span></div><p className="muted small">#{orderId(order).slice(0,8)} · {money(order.total)}</p>{order.items?.map((it,i)=><div className="order-item" key={i}>{it.quantity} × {it.name}</div>)}{idx>=0&&<div className="progress-steps" aria-label={order.status}>{statuses.map((s,i)=><span key={s} className={i<=idx?"complete":""} title={s}/>)}</div>}{idx>=0&&idx<3&&<button disabled={busy} className="outline full" onClick={onCancel}>Cancel order</button>}</div>;
}
export default function Home(){
  const [token,setToken]=useState(""),[profile,setProfile]=useState<Profile|null>(null),[ready,setReady]=useState(false),[conversation,setConversation]=useState(""),[cart,setCart]=useState<Cart|null>(null),[messages,setMessages]=useState<Message[]>([]),[preview,setPreview]=useState<Preview|null>(null),[orders,setOrders]=useState<Order[]>([]),[draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[panel,setPanel]=useState<"cart"|"orders"|"profile">("cart"),[editing,setEditing]=useState<Profile|null>(null);
  const end=useRef<HTMLDivElement>(null),abort=useRef<AbortController|null>(null),busyRef=useRef(false);
  const activeToken=useRef("");
  function accept(t:string,p:Profile){activeToken.current=t;setToken(t);setProfile(p);setEditing(p);setConversation(crypto.randomUUID());setReady(true);sessionStorage.setItem("twiggy-token",t);}
  function logout(){abort.current?.abort();activeToken.current="";sessionStorage.removeItem("twiggy-token");setToken("");setProfile(null);setCart(null);setPreview(null);setOrders([]);setMessages([]);setError("");setBusy(false);busyRef.current=false;}
  useEffect(()=>{const t=sessionStorage.getItem("twiggy-token");if(t){request("/api/profile",t).then(p=>accept(t,p)).catch(()=>sessionStorage.removeItem("twiggy-token")).finally(()=>setReady(true));}else setReady(true);},[]);
  async function refresh(t=token){try{const [c,o]=await Promise.all([request("/api/cart",t),request("/api/genie/orders",t)]);if(activeToken.current===t){setCart(c);setOrders(o);}}catch(e){if(activeToken.current===t)setError((e as Error).message);}}
  useEffect(()=>{if(token)void refresh(token);},[token]);
  useEffect(()=>{end.current?.scrollIntoView({behavior:"smooth",block:"end"});},[messages,preview]);
  useEffect(()=>{if(!token)return;const timer=setInterval(async()=>{
    const current=orders.filter(o=>!["DELIVERED","CANCELLED"].includes(o.status));
    if(!current.length)return;
    // Avoid overlapping poll batches and excessive MCP calls.
    if(busyRef.current)return;
    for(const o of current.slice(0,3)){
      try{const next=await request("/api/genie/orders/"+orderId(o),token);if(activeToken.current!==token)return;
        setOrders(old=>old.map(x=>orderId(x)===orderId(next)?{...x,...next}:x));
        setMessages(old=>old.map(m=>m.order&&orderId(m.order)===orderId(next)?{...m,order:{...m.order,...next}}:m));
      }catch{}
    }
  },5000);return()=>clearInterval(timer);},[token,orders]);
  async function send(text:string){
    text=text.trim();if(!text||busyRef.current||!token)return;
    const t=token;busyRef.current=true;setBusy(true);setError("");setPanel("cart");setDraft("");
    const approvalId=preview?.approval_id;setPreview(null);
    setMessages(old=>[...old,{role:"user",text},{role:"assistant",text:"",trace:[]}]);
    const controller=new AbortController();abort.current=controller;
    const update=(fn:(m:Message)=>Message)=>{if(activeToken.current===t)setMessages(old=>old.map((m,i)=>i===old.length-1?fn(m):m));};
    function event({type,data}:{type:string;data:any}){
      if(activeToken.current!==t)return;
      if(type==="text")update(m=>({...m,text:m.text+data}));
      if(type==="tool_start")update(m=>({...m,trace:[...(m.trace??[]),{name:data.name,args:data.args}]}));
      if(type==="tool_end")update(m=>{const traces=[...(m.trace??[])];let i=-1;for(let k=traces.length-1;k>=0;k--){if(traces[k]?.name===data.name&&traces[k]?.ok===undefined){i=k;break;}}if(i<0)i=traces.length;traces[i]={...traces[i],...data};return {...m,trace:traces};});
      if(type==="cart")setCart(data);
      if(type==="preview"){setPreview(data);update(m=>({...m,preview:data}));}
      if(type==="preview_clear")setPreview(null);
      if(type==="order"){update(m=>({...m,order:data}));setOrders(old=>[data,...old.filter(o=>orderId(o)!==orderId(data))]);}
      if(type==="error"){setError(data);update(m=>({...m,text:m.text||data}));}
    }
    try{
      const r=await fetch(API+"/api/genie/chat",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+t},body:JSON.stringify({conversation_id:conversation,message:text,...(approvalId?{approval_id:approvalId}:{})}),signal:controller.signal});
      if(!r.ok||!r.body){const j=await r.json();throw new Error(j.error?.message??"Chat request failed");}
      const reader=r.body.getReader(),decoder=new TextDecoder();let buffer="";
      while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let i:number;while((i=buffer.indexOf("\n"))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(line.trim())event(JSON.parse(line));}}
      if(buffer.trim())event(JSON.parse(buffer));
    }catch(e){if(!controller.signal.aborted&&activeToken.current===t){setError((e as Error).message);update(m=>({...m,text:m.text||"Something went wrong. Please try again."}));}}
    finally{if(activeToken.current===t){setBusy(false);busyRef.current=false;void refresh(t);}abort.current=null;}
  }
  async function cancel(o:Order){
    if(busyRef.current||!window.confirm("Cancel this simulated order?"))return;
    const t=token;busyRef.current=true;setBusy(true);setError("");
    try{const next=await request("/api/genie/orders/"+orderId(o)+"/cancel",t,"POST",{acknowledge:true});if(activeToken.current===t){setOrders(old=>old.map(x=>orderId(x)===orderId(next)?{...x,...next}:x));setMessages(old=>old.map(m=>m.order&&orderId(m.order)===orderId(next)?{...m,order:next}:m));}}
    catch(e){if(activeToken.current===t)setError((e as Error).message);}finally{if(activeToken.current===t){busyRef.current=false;setBusy(false);void refresh(t);}}
  }
  async function saveProfile(e:FormEvent){e.preventDefault();if(!editing||busyRef.current)return;busyRef.current=true;setBusy(true);setError("");try{
    // Explicit fields only: backend response contains internal IDs/timestamps.
    const {city,address,latitude,longitude,diet,allergens,budget}=editing;
    const p=await request("/api/profile",token,"PATCH",{city,address,latitude,longitude,diet,allergens,budget});
    setProfile(p);setEditing(p);setPreview(null);setConversation(crypto.randomUUID());setMessages([]);await refresh();setPanel("cart");
  }catch(e){setError((e as Error).message);}finally{busyRef.current=false;setBusy(false);}}
  if(!ready)return <div className="loading">Loading Genie…</div>;
  if(!token||!profile)return <Login onAuth={accept}/>;
  return <main className="app-shell">
    <header className="topbar"><div className="brand"><span className="brand-mark">✳</span> twiggy<span className="brand-genie">genie</span></div><div className="location"><span className="pin">●</span><div><span className="small muted">Delivering to</span><strong>{profile.city}</strong></div></div><div className="top-actions"><button className="outline" disabled={busy} onClick={()=>setPanel("profile")}>Profile</button><button className="link" disabled={busy} onClick={logout}>Sign out</button></div></header>
    <div className="workspace"><section className="chat"><div className="chat-top"><div className="assistant-avatar">✳</div><div><strong>Genie</strong><p className="small muted">Your personal food assistant</p></div><button className="outline new-chat" disabled={busy} onClick={()=>{setConversation(crypto.randomUUID());setMessages([]);setPreview(null);setError("");}}>New chat</button></div>
    <div className="messages">{!messages.length&&<div className="welcome"><div className="welcome-mark">✳</div><h1>What are you craving?</h1><p>Tell me what you feel like eating. I’ll find options that fit your preferences and budget.</p><div className="suggestions">{["Something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian","Find me a comforting lunch","What Jain-friendly dishes are nearby?","Show me my usual order"].map(s=><button key={s} onClick={()=>void send(s)} disabled={busy}>{s}<span>↗</span></button>)}</div></div>}
    {messages.map((m,i)=><div key={i} className={"message "+m.role}>{m.role==="assistant"&&<span className="message-icon">✳</span>}<div className="message-body">{m.trace&&m.trace.length>0&&<details className="trace" open={busy&&i===messages.length-1}><summary>{m.trace.length} tool {m.trace.length===1?"call":"calls"}</summary>{m.trace.map((t,j)=><div key={j} className="trace-row"><span className={t.ok===false?"tool-fail":t.ok?"tool-ok":"tool-pending"}>{t.ok===false?"!":t.ok?"✓":"…"}</span><details><summary>{t.name.replaceAll("_"," ")} <span className="muted">{t.summary??"Running"}</span></summary>{t.args!==undefined&&<pre>{JSON.stringify(t.args,null,2)}</pre>}</details></div>)}</details>}<div className="bubble">{m.text||((busy&&i===messages.length-1)?"Working on it…":"")}</div>{m.preview&&<div className="preview-card"><strong>{m.preview.stage==="extra"?"Additional approval":"Order preview"}</strong><p>{m.preview.items.map(x=>x.quantity+" × "+x.name).join(", ")}</p><div className="card-heading"><b>{money(m.preview.total)}</b><span>{m.preview.eta_minutes} min</span></div><p className="hint">Expires at {new Date(m.preview.expires_at).toLocaleTimeString()}</p>{m.preview.approval_reasons.length>0&&<p className="warning">{m.preview.approval_reasons.join(" · ")}</p>}{preview?.approval_id===m.preview.approval_id&&<div className="two-fields"><button className="primary" disabled={busy} onClick={()=>void send("yes")}>{preview.stage==="extra"?"Approve spending":"Confirm order"}</button><button className="outline" disabled={busy} onClick={()=>void send("no")}>Not now</button></div>}</div>}{m.order&&<OrderCard order={m.order} busy={busy} onCancel={()=>void cancel(m.order!)}/>}</div></div>)}
    <div ref={end}/></div>
    <div className="composer-wrap">{error&&<p className="error" role="alert">{error}</p>}<form className="composer" onSubmit={e=>{e.preventDefault();void send(draft);}}><textarea aria-label="Message Genie" rows={1} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Ask Genie what you'd like to eat…" disabled={busy} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();void send(draft);}}}/><button className="send" disabled={busy||!draft.trim()} aria-label="Send message">↑</button></form><p className="hint">Simulated orders · Dietary and allergen checks use catalogue labels.</p></div></section>
    <aside className="side"><nav className="tabs">{(["cart","orders","profile"] as const).map(p=><button key={p} onClick={()=>setPanel(p)} className={panel===p?"active":""}>{p[0]!.toUpperCase()+p.slice(1)}{p==="cart"&&cart?.items.length? " ("+cart.items.length+")":""}</button>)}</nav>
      {panel==="cart"&&<div className="side-content"><h2>Your cart</h2>{cart?.items.length?<><p className="muted">{cart.restaurant?.name}</p>{cart.items.map(it=><div key={it.id} className="cart-item"><span className={"food-dot "+(it.veg_type==="veg"?"veg":"nonveg")}>●</span><div><strong>{it.name}</strong><p className="muted small">{money(it.price)} each</p><div className="qty"><button disabled={busy} onClick={()=>void send(it.quantity===1?"Remove "+it.name:"Change "+it.name+" quantity to "+(it.quantity-1))}>−</button>{it.quantity}<button disabled={busy} onClick={()=>void send("Change "+it.name+" quantity to "+(it.quantity+1))}>+</button></div></div><b>{money(it.line_total)}</b></div>)}<div className="totals"><div><span>Subtotal</span><span>{money(cart.subtotal)}</span></div><div><span>Delivery</span><span>{money(cart.delivery_fee)}</span></div><div className="total"><strong>Total</strong><strong>{money(cart.total)}</strong></div><div><span>Estimated delivery</span><b>{cart.eta_minutes} min</b></div></div>{cart.violations.map((v,i)=><p key={i} className="error">{v.message}</p>)}{cart.requires_additional_approval&&<p className="warning">Additional spending approval required.</p>}<button className="primary full" disabled={busy} onClick={()=>void send("preview cart")}>Review order</button><button className="link full" disabled={busy} onClick={()=>void send("clear cart")}>Clear cart</button></>:<div className="empty-cart"><span>▤</span><strong>Your cart is empty</strong><p>Ask Genie to find something delicious.</p></div>}<div className="preferences"><h3>Your preferences</h3><div className="chips"><span className="pref">{dietNames[profile.diet]}</span><span className="pref">Budget {money(profile.budget)}</span>{profile.allergens.map(a=><span key={a} className="pref">No {a.replace("_"," ")}</span>)}</div><p className="hint">Kitchen cross-contact is not verified.</p></div></div>}
      {panel==="orders"&&<div className="side-content"><h2>Your orders</h2>{orders.length?orders.map(o=><OrderCard key={orderId(o)} order={o} busy={busy} onCancel={()=>void cancel(o)}/>):<p className="muted">No orders yet.</p>}<button className="outline full" disabled={busy} onClick={()=>void refresh()}>Refresh orders</button></div>}
      {panel==="profile"&&editing&&<div className="side-content"><h2>Your profile</h2><form onSubmit={saveProfile}><ProfileFields value={editing} setValue={setEditing}/><button className="primary full" disabled={busy}>Save preferences</button></form></div>}
    </aside></div>
  </main>;
}
