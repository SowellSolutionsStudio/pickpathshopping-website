import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import worker from "../cloudflare/subscription-worker.mjs";

const origin="https://pickpathshopping.com";
const api="https://api.pickpathshopping.com";
const token="a".repeat(64);
function req(body,{method="POST",originHeader=origin,path="/api/subscription-action"}={}){
  return new Request(api+path,{method,
   headers:method==="POST"?{"Content-Type":"application/json",Origin:originHeader}:undefined,
   body:method==="POST"?JSON.stringify(body):undefined});
}
test("the hosted confirmation page and unsubscribe page are on-brand and don't send data on GET",()=>{
  for (const path of ["confirm","unsubscribe"]) {
    const html=readFileSync(new URL("../"+path+"/index.html",import.meta.url),"utf8");
    assert.match(html,/PickPath Shopping/);
    assert.match(html,/assets\/brand\.png/);
    assert.match(html,/name="robots" content="noindex,nofollow,noarchive"/);
    assert.match(html,/name="referrer" content="no-referrer"/);
    assert.match(html,/scripts\/subscription-action\.js/);
    assert.match(html,/styles\/subscription\.css/);
    assert.doesNotMatch(html,/googletagmanager|google-analytics/);
  }
  const script=readFileSync(new URL("../scripts/subscription-action.js",import.meta.url),"utf8");
  assert.match(script,/history\.replaceState\(/);
  assert.match(script,/form\.addEventListener\("submit"/);
  assert.match(script,/fetch\("https:\/\/api\.pickpathshopping\.com\/api\/subscription-action"/);
});
test("the Cloudflare route rejects GETs, bad tokens, and other domains without backend calls",async()=>{
  const original=globalThis.fetch;let count=0;globalThis.fetch=async()=>{count++;throw Error("should never call backend");};
  try {
    const get=await worker.fetch(req(null,{method:"GET"}));
    assert.equal(get.status,405);
    const wrong=await worker.fetch(req({action:"confirm",token},{path:"/other"}));
    assert.equal(wrong.status,404);
    const invalid=await worker.fetch(req({action:"confirm",token:"abc"}));
    assert.equal(invalid.status,400);
    const originFail=await worker.fetch(req({action:"unsubscribe",token},{originHeader:"https://evil.example"}));
    assert.equal(originFail.status,403);
    assert.equal(count,0);
  }finally{globalThis.fetch=original;}
});
test("the Worker forwards valid one-time actions via server-side POST, not client-side Google redirect",async()=>{
  const original=globalThis.fetch;let called;
  globalThis.fetch=async(url,init)=>{
    called={url,init};
    return new Response(JSON.stringify({ok:true,code:"confirmed",title:"Welcome to PickPath!",message:"Verified"}),{
      status:200,headers:{"Content-Type":"application/json"}});
  };
  try {
    const response=await worker.fetch(req({action:"confirm",token}));
    assert.equal(response.status,200);
    assert.match(response.headers.get("Cache-Control"),/no-store/);
    assert.equal((await response.json()).code,"confirmed");
    assert.match(called.url,/^https:\/\/script.google.com\/macros\/s\//);
    assert.equal(called.init.method,"POST");
    assert.equal(called.init.redirect,"follow");
    assert.match(called.init.body,/channel=website/);
    assert.match(called.init.body,/action=confirm/);
    assert.match(called.init.body,/token=aaaa/);
  }finally{globalThis.fetch=original;}
});
test("unavailable Google response and a 400 from Google can't be mistaken for confirmed",async()=>{
  const original=globalThis.fetch;
  try {
    globalThis.fetch=async()=>new Response("<html>Google Drive error</html>",{status:200,headers:{"Content-Type":"text/html"}});
    let response=await worker.fetch(req({action:"confirm",token}));
    assert.equal(response.status,502);
    assert.equal((await response.json()).ok,false);
    globalThis.fetch=async()=>new Response(JSON.stringify({
      ok:false,code:"expired",title:"Expired confirmation",message:"Please sign up again"
    }),{status:200,headers:{"Content-Type":"application/json"}});
    response=await worker.fetch(req({action:"confirm",token}));
    assert.equal(response.status,400);
    const payload=await response.json();
    assert.equal(payload.ok,false);assert.equal(payload.code,"expired");
    assert.equal(response.headers.get("Cache-Control"),"no-store, max-age=0");
  }finally{globalThis.fetch=original;}
});

test("separate Worker Custom Domain handles preflight from PickPath without touching the website DNS",async()=>{
 const original=globalThis.fetch;let called=0;globalThis.fetch=async()=>{called++;throw Error("no backend call expected");};
 try {
   const preflight=new Request(api+"/api/subscription-action",{
     method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST",
       "Access-Control-Request-Headers":"content-type"}
   });
   const ok=await worker.fetch(preflight);
   assert.equal(ok.status,204);
   assert.equal(ok.headers.get("Access-Control-Allow-Origin"),origin);
   assert.match(ok.headers.get("Access-Control-Allow-Headers"),/content-type/);
   assert.match(ok.headers.get("Access-Control-Allow-Methods"),/POST/);
   assert.equal(ok.headers.get("Vary"),"Origin");
   const forbidden=new Request(api+"/api/subscription-action",{
     method:"OPTIONS",headers:{Origin:"https://other.example","Access-Control-Request-Method":"POST"}
   });
   const denied=await worker.fetch(forbidden);
   assert.equal(denied.status,403);
   assert.equal(denied.headers.get("Access-Control-Allow-Origin"),null);
   assert.equal((await worker.fetch(new Request(origin+"/api/subscription-action"))).status,404);
   assert.equal(called,0);
 } finally {globalThis.fetch=original;}
});
test("API POST responses allow first-party website origin to read verified JSON",async()=>{
 const original=globalThis.fetch;
 try{
   globalThis.fetch=async()=>new Response(JSON.stringify({ok:true,code:"confirmed",title:"Welcome",message:"Done"}),{
     status:200,headers:{"Content-Type":"application/json"}});
   const result=await worker.fetch(req({action:"confirm",token}));
   assert.equal(result.status,200);
   assert.equal(result.headers.get("Access-Control-Allow-Origin"),origin);
   assert.equal((await result.json()).code,"confirmed");
 } finally{globalThis.fetch=original;}
});
