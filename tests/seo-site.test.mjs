import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, existsSync} from "node:fs";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const base="https://pickpathshopping.com";
const pages=["/","/guides/","/guides/grocery-list-by-store/","/guides/learn-store-layout/","/guides/offline-grocery-list/","/support/","/privacy/","/contact/","/terms/"];
function local(pathname){const relative=pathname.replace(/^\/+/,"");return join(root,relative.endsWith("/")?relative+"index.html":relative||"index.html");}
function html(page){return readFileSync(local(page),"utf8");}
function textContent(s){return s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&(?:nbsp|amp|quot|lt|gt);/g," ").replace(/\s+/g," ").trim();}
test("sitemap contains nine public indexable URLs, no temporary token pages",()=>{
 const xml=readFileSync(join(root,"sitemap.xml"),"utf8");
 assert.match(xml,/^<\?xml version="1.0" encoding="UTF-8"\?>/);
 const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(x=>x[1]);
 assert.deepEqual(urls,pages.map(p=>base+p));
 assert.equal(new Set(urls).size,urls.length);
 assert.doesNotMatch(xml,/(confirm|unsubscribe|404)\//);
 assert.match(readFileSync(join(root,"robots.txt"),"utf8"),/Sitemap: https:\/\/pickpathshopping.com\/sitemap.xml/);
});
test("each public page has unique indexable metadata, H1 and consistent Google tag",()=>{
 const titles=new Set(),descriptions=new Set();
 for(const path of pages){
  const s=html(path),title=s.match(/<title>([^<]+)<\/title>/)?.[1];
  const desc=s.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.ok(title&&title.length>=20&&title.length<=95,path+" title");
  assert.ok(desc&&desc.length>=80&&desc.length<=190,path+" description");
  assert.equal(s.match(/<link rel="canonical" href="([^"]+)"/)?.[1],base+path,path+" canonical");
  assert.equal((s.match(/<h1\b/g)||[]).length,1,path+" H1");
  assert.doesNotMatch(s,/<meta name="robots" content="noindex/i,path+" noindex");
  assert.match(s,/<html lang="en">/,path+" lang");
  assert.match(s,/GTM-N86MPN5V/,path+" tag");
  assert.match(s,/gtm.start/,path+" GTM initialization");
  assert.match(s,/og:image" content="https:\/\/pickpathshopping\.com\/assets\/brand\.png"/,path+" share image");
  assert.ok(!titles.has(title),path+" duplicate title");titles.add(title);
  assert.ok(!descriptions.has(desc),path+" duplicate description");descriptions.add(desc);
 }
});
test("all internal links, anchored sections, and local images exist",()=>{
 for(const page of [...pages,"/404.html","/confirm/","/unsubscribe/"]){
  const s=html(page);
  for(const a of s.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)){
   const href=a[1].replace(/&amp;/g,"&");
   if(/^(?:mailto:|tel:|javascript:|data:)/i.test(href))continue;
   const url=new URL(href,base+page);
   if(url.origin!==base)continue;
   assert.ok(existsSync(local(url.pathname)),page+" broken href "+href);
   if(url.hash&&!url.pathname.includes(".")||url.hash&&url.pathname.endsWith(".html")){
    const id=decodeURIComponent(url.hash.slice(1));
    if(id){const target=html(url.pathname);assert.ok(target.includes('id="'+id+'"')||target.includes('name="'+id+'"'),page+" missing #"+id);}
   }
  }
  for(const i of s.matchAll(/<img\b[^>]*>/gi)){
   assert.match(i[0],/\balt="/,page+" img missing alt");
   const src=i[0].match(/\bsrc="([^"]+)"/)?.[1];
   assert.ok(src,page+" img src");
   const url=new URL(src,base+page);
   if(url.origin===base)assert.ok(existsSync(local(url.pathname)),page+" missing image "+src);
  }
 }
});
test("Google MobileApplication schema includes Offer price zero and honest Android metadata",()=>{
 const s=html("/");
 const schema=JSON.parse(s.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]);
 const app=schema["@graph"].find(x=>x["@type"]==="MobileApplication");
 assert.equal(app.name,"PickPath Shopping");assert.equal(app.operatingSystem,"Android");
 assert.equal(app.applicationCategory,"ShoppingApplication");
 assert.equal(app.offers.price,"0");assert.equal(app.offers.priceCurrency,"USD");
 assert.match(app.downloadUrl,/play\.google\.com\/store\/apps\/details\?id=com\.pickpathshopping\.app/);
 assert.ok(!("aggregateRating" in app));
 assert.ok(schema["@graph"].some(x=>x["@type"]==="WebSite"));
 assert.ok(schema["@graph"].some(x=>x["@type"]==="Organization"));
 assert.match(s,/<h1>Your grocery list\.<br><em>In store order\.<\/em><\/h1>/);
});
test("guide articles are substantive, interlinked and have Article/Breadcrumb schema",()=>{
 for(const page of pages.filter(x=>x.startsWith("/guides/")&&x!=="/guides/")){
  const s=html(page),wordCount=textContent(s).split(/\s+/).length;
  assert.ok(wordCount>=450,page+" too thin, "+wordCount+" words");
  assert.match(s,/Google Play/);
  const graph=JSON.parse(s.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1])["@graph"];
  assert.ok(graph.some(x=>x["@type"]==="BreadcrumbList"),page+" BreadcrumbList");
  assert.ok(graph.some(x=>x["@type"]==="Article"),page+" Article");
 }
 assert.match(html("/guides/learn-store-layout/"),/not live GPS navigation/i);
 assert.match(html("/guides/offline-grocery-list/"),/replaces/);
});
test("homepage, guide hub and support link to every new guide",()=>{
 const guides=pages.filter(x=>x.startsWith("/guides/")&&x!=="/guides/");
 for(const origin of ["/","/support/"]){const s=html(origin);
  for(const guide of guides)assert.ok(s.includes(guide.slice(1)),origin+" does not link "+guide);
 }
 const hub=html("/guides/");
 for(const guide of guides)assert.ok(hub.includes(guide.split("/")[2]+"/"),"hub does not link "+guide);
});
test("token pages stay noindex, untracked and absent from sitemap",()=>{
 for(const path of ["/confirm/","/unsubscribe/","/404.html"])
  assert.match(html(path),/<meta name="robots" content="noindex/i,path);
 for(const path of ["/confirm/","/unsubscribe/"]){
  const s=html(path);
  assert.doesNotMatch(s,/googletagmanager|gtm\.start|gtag\(/i,path+" must not track tokens");
  assert.match(s,/<meta name="referrer" content="no-referrer">/);
 }
 assert.doesNotMatch(html("/404.html"),/rel="canonical"/);
});
test("privacy policy accurately discloses live double opt-in and its updated date",()=>{
 const s=html("/privacy/");
 assert.match(s,/Cloudflare Worker/);assert.match(s,/Pending email verification/);
 assert.match(s,/Subscribed/);assert.match(s,/December 1, 2026/);
 assert.doesNotMatch(s,/We intend to confirm email ownership through our future email marketing provider/);
});
