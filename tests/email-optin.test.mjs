import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash, createHmac, randomUUID} from "node:crypto";
import vm from "node:vm";
const source=readFileSync(new URL("../integrations/launch-signups/Code.gs",import.meta.url),"utf8");
const head=["Email","Submitted At UTC","Status","Consent","Consent Version","Consent Text","Website","Last Request UTC"];
const auditHead=["Submitted At UTC","Email","Action","Consent Version","Consent Text","Website"];
class Range {
 constructor(sheet,row,col,h=1,w=1){Object.assign(this,{sheet,row,col,h,w});}
 getValues(){return Array.from({length:this.h},(_,r)=>Array.from({length:this.w},(_,c)=>this.sheet.rows[this.row+r-1]?.[this.col+c-1]??""));}
 getValue(){return this.getValues()[0][0];}
 setValues(data){assert.equal(data.length,this.h);data.forEach((line,r)=>{assert.equal(line.length,this.w);line.forEach((value,c)=>this.sheet.write(this.row+r-1,this.col+c-1,value));});return this;}
 setValue(value){return this.setValues([[value]]);}
 clearContent(){return this.setValues(Array.from({length:this.h},()=>Array(this.w).fill("")));}
 setBackground(){return this;}setFontColor(){return this;}setFontWeight(){return this;}
}
class Sheet {
 constructor(header,rows=[]){this.rows=[header.slice(),...rows.map(row=>row.slice())];this.cols=26;}
 write(r,c,v){while(this.rows.length<=r)this.rows.push([]);this.rows[r][c]=v;}
 getRange(...args){return new Range(this,...args);}
 getLastRow(){for(let i=this.rows.length-1;i>=0;i--)if(this.rows[i].some(x=>x!==""&&x!==undefined))return i+1;return 0;}
 getMaxColumns(){return this.cols;}
 insertColumnsAfter(_at,n){this.cols+=n;}
 appendRow(row){this.rows.push(row.slice());}
 setFrozenRows(){}setColumnWidth(){}
}
function make(count=2){
 const text="I agree to receive marketing emails from Sowell Solutions LLC (Sowell Solutions Studio) about PickPath Shopping, including launch announcements and occasional product updates. I can unsubscribe at any time using the link in each marketing email.";
 const old=Array.from({length:count},(_,i)=>["legacy"+(i+1)+"@example.test","2026-11-09T14:51:13Z","Pending email verification","Yes","2026-11-07-v1",text,"https://pickpathshopping.com","2026-11-09T14:51:13Z"]);
 const subscribers=new Sheet(head,old),audit=new Sheet(auditHead),props=new Map(),sent=[];
 let quota=100,fail=false,aliases=["marketing@pickpathshopping.com"],primary="tfeener13@gmail.com";
 const spreadsheet={getId:()=>"sample-sheet",getName:()=>"PickPath signups",getSheetByName:name=>name==="Launch Signups"?subscribers:name==="Consent Log"?audit:null};
 const g={
  SpreadsheetApp:{getActiveSpreadsheet:()=>spreadsheet,openById:id=>{assert.equal(id,"sample-sheet");return spreadsheet;},flush(){}},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v)})},
  MailApp:{getRemainingDailyQuota:()=>quota},
  GmailApp:{getAliases:()=>aliases,sendEmail:(to,subject,body,options)=>{if(fail)throw Error("simulated failure");sent.push({to,subject,body,...options});quota--;}},
  Session:{getEffectiveUser:()=>({getEmail:()=>primary})},
  Utilities:{getUuid:randomUUID,computeDigest:(_algo,value)=>[...createHash("sha256").update(value).digest()].map(b=>b>127?b-256:b),computeHmacSha256Signature:(value,key)=>[...createHmac("sha256",key).update(value).digest()].map(b=>b>127?b-256:b),DigestAlgorithm:{SHA_256:"SHA_256"},Charset:{UTF_8:"UTF_8"}},
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
  HtmlService:{createHtmlOutput:html=>({html,setTitle(name){this.title=name;return this;}})},
  ContentService:{MimeType:{JSON:"application/json"},createTextOutput:text=>({text,setMimeType(type){this.mimeType=type;return this;}})},
  console:{log(){},error(){}}
 };
 vm.runInNewContext(source,g,{filename:"Code.gs"});g.setupPickPathSignups();
 return {g,subscribers,audit,sent,old,token:mail=>mail.body.match(/[?&]token=([0-9a-f]{64})/)?.[1],
  signup:email=>g.doPost({parameter:{siteOrigin:"https://pickpathshopping.com",email,marketingConsent:"yes",consentVersion:"2026-11-07-v1",companyWebsite:""}}),
  post:(action,token)=>g.doPost({parameter:{action,token}}),get:(action,token)=>g.doGet({parameter:{action,token}}),
  failMail:value=>{fail=value;},setQuota:value=>{quota=value;},setAliases:value=>{aliases=value;},setPrimary:value=>{primary=value;}
 };
}
test("original rows remain intact and setup adds only I:N",()=>{
 const f=make();assert.deepEqual(f.subscribers.rows[0].slice(0,8),head);
 assert.deepEqual(f.subscribers.rows[1].slice(0,8),f.old[0]);
 assert.equal(f.sent.length,0);assert.equal(f.subscribers.getRange(1,9).getValue(),"Confirmation Token Hash");
 f.g.setupPickPathSignups();assert.deepEqual(f.subscribers.rows[2].slice(0,8),f.old[1]);
});
test("legacy pending subscribers receive one verification invite, not a welcome email",()=>{
 const f=make();assert.equal(f.g.sendPendingConfirmations(),2);assert.equal(f.g.sendPendingConfirmations(),0);
 assert.equal(f.sent.length,2);assert.ok(f.sent.every(m=>m.subject.includes("Confirm")));
 const token=f.token(f.sent[0]);assert.match(token,/^[0-9a-f]{64}$/);
 assert.equal(f.subscribers.getRange(2,9).getValue(),createHash("sha256").update(token).digest("hex"));
 const before=f.subscribers.getRange(2,3).getValue();
 assert.match(f.get("confirm",token).html,/Confirm subscription/);assert.equal(f.subscribers.getRange(2,3).getValue(),before);
 f.post("confirm",token);assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 assert.ok(f.subscribers.getRange(2,12).getValue());assert.ok(f.subscribers.getRange(2,13).getValue());
 assert.equal(f.sent.length,3);assert.match(f.sent[2].body,/play.google.com\/store\/apps\/details\?id=com.pickpathshopping.app/);
 assert.match(f.sent[2].body,/Sowell Solutions LLC/);f.post("confirm",token);assert.equal(f.sent.length,3);
});
test("new signup sends confirmation first; unsubscribe needs POST, not GET",()=>{
 const f=make(0);f.signup("shopper@example.test");
 assert.equal(f.sent.length,1);assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 const token=f.token(f.sent[0]);f.post("confirm",token);assert.equal(f.sent.length,2);
 const unsubscribe=f.token(f.sent[1]);f.get("unsubscribe",unsubscribe);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 assert.match(f.post("unsubscribe",unsubscribe).html,/unsubscribed/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");assert.equal(f.g.sendPendingWelcomeEmails(),0);
});
test("duplicate pending signup and verified signup do not send duplicate messages",()=>{
 const f=make(0);f.signup("repeat@example.test");f.signup("repeat@example.test");
 assert.equal(f.sent.length,1);assert.equal(f.subscribers.getLastRow(),2);
 f.post("confirm",f.token(f.sent[0]));f.signup("repeat@example.test");
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");assert.equal(f.sent.length,2);
});
test("invalid site, consent, honeypot cannot send to arbitrary addresses",()=>{
 const f=make(0);
 f.g.doPost({parameter:{siteOrigin:"https://other.example",email:"user@example.test",marketingConsent:"yes",consentVersion:"2026-11-07-v1"}});
 f.g.doPost({parameter:{siteOrigin:"https://pickpathshopping.com",email:"user@example.test",marketingConsent:"no",consentVersion:"2026-11-07-v1"}});
 f.g.doPost({parameter:{siteOrigin:"https://pickpathshopping.com",email:"user@example.test",marketingConsent:"yes",consentVersion:"wrong"}});
 f.g.doPost({parameter:{siteOrigin:"https://pickpathshopping.com",email:"user@example.test",marketingConsent:"yes",consentVersion:"2026-11-07-v1",companyWebsite:"bot"}});
 assert.equal(f.sent.length,0);assert.equal(f.subscribers.getLastRow(),1);
});
test("expired links never subscribe or send marketing",()=>{
 const f=make(0);f.signup("old@example.test");const token=f.token(f.sent[0]);
 f.subscribers.getRange(2,10).setValue("2020-01-01T00:00:00.000Z");
 assert.match(f.post("confirm",token).html,/expired/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");assert.equal(f.sent.length,1);
});
test("welcome delivery failure can be retried once without resetting verification",()=>{
 const f=make(0);f.signup("retry@example.test");const token=f.token(f.sent[0]);
 f.failMail(true);f.post("confirm",token);f.failMail(false);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 assert.equal(f.subscribers.getRange(2,13).getValue(),"");
 assert.equal(f.g.sendPendingWelcomeEmails(),1);assert.equal(f.g.sendPendingWelcomeEmails(),0);
 assert.equal(f.sent.length,2);
});
test("no subscriber information leaks from status page and invalid token",()=>{
 const f=make();assert.match(f.g.doGet().html,/receiver is ready/);
 assert.doesNotMatch(f.g.doGet().html,/legacy1@/);
 assert.match(f.post("confirm","wrong").html,/not valid/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
});

test("v2 general newsletter opt-in records its own consent text and still sends verification first",()=>{
 const f=make(0);
 f.g.doPost({parameter:{siteOrigin:"https://pickpathshopping.com",email:"newsletter@example.test",
 marketingConsent:"yes",consentVersion:"2026-12-01-v2",companyWebsite:""}});
 assert.equal(f.subscribers.getRange(2,5).getValue(),"2026-12-01-v2");
 assert.match(f.subscribers.getRange(2,6).getValue(),/shopping tips/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 assert.equal(f.sent.length,1);
});
test("an unsubscribe followed by explicit new opt-in still requires email confirmation",()=>{
 const f=make(0);f.signup("return@example.test");
 f.post("confirm",f.token(f.sent[0]));
 f.post("unsubscribe",f.token(f.sent[1]));
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
 f.signup("return@example.test");
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 assert.equal(f.subscribers.getRange(2,13).getValue(),"");
 assert.equal(f.sent.length,3);
});
test("confirmation and unsubscribe forms target the top window to work in Apps Script HTML iframe",()=>{
 const f=make(0);f.signup("form@example.test");const token=f.token(f.sent[0]);
 const page=f.get("confirm",token);
 assert.match(page.html,/<base target="_top">/);
 assert.match(page.html,/<form method="POST" target="_top"/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
});

test("email designs include the actual PickPath logo, website, policy pages and unsubscribe in each message",()=>{
 const f=make(0);f.signup("design@example.test");
 const confirmation=f.sent[0];
 assert.equal(confirmation.from,"marketing@pickpathshopping.com");
 assert.equal(confirmation.replyTo,"marketing@pickpathshopping.com");
 assert.match(confirmation.htmlBody,/https:\/\/pickpathshopping\.com\/assets\/brand\.png/);
 for(const link of ["/privacy/","/terms/","/support/","https://pickpathshopping.com/"]) {
   assert.ok(confirmation.htmlBody.includes(link), "Missing footer navigation: "+link);
 }
 assert.match(confirmation.htmlBody,/Unsubscribe \/ stop these emails/);
 assert.match(confirmation.body,/Stop PickPath emails:/);
 const links=[...confirmation.body.matchAll(/token=([0-9a-f]{64})/g)].map(m=>m[1]);
 assert.equal(links.length,2);
 assert.notEqual(links[0],links[1]);
 const token=f.token(confirmation);
 f.post("confirm",token);
 assert.equal(f.sent.length,2);
 const welcome=f.sent[1];
 assert.equal(welcome.from,"marketing@pickpathshopping.com");
 assert.match(welcome.htmlBody,/https:\/\/pickpathshopping\.com\/assets\/brand\.png/);
 assert.match(welcome.htmlBody,/Unsubscribe \/ stop these emails/);
 assert.match(welcome.htmlBody,/play.google.com\/store\/apps\/details\?id=com.pickpathshopping.app/);
 assert.match(welcome.body,/Stop PickPath emails:/);
});

test("unverified recipients can unsubscribe directly from verification emails with explicit POST",()=>{
 const f=make(0);f.signup("not-me@example.test");
 const confirm=f.token(f.sent[0]);
 const unsubscribe=f.sent[0].body.match(/\/unsubscribe\/\?token=([0-9a-f]{64})/)?.[1];
 assert.match(unsubscribe,/^[0-9a-f]{64}$/);
 f.get("unsubscribe",unsubscribe);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 f.post("unsubscribe",unsubscribe);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
 f.post("confirm",confirm);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
 assert.equal(f.sent.length,1);
});

test("marketing sender must be verified: no silent fallback to personal Gmail",()=>{
 const f=make(0);f.setAliases([]);
 assert.throws(()=>f.g.checkPickPathSender(),/marketing@pickpathshopping.com is not/);
 const result=f.signup("noalias@example.test");
 assert.match(result.html,/confirmation email could not be sent/);
 assert.equal(f.sent.length,0);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 f.setAliases(["marketing@pickpathshopping.com"]);
 assert.equal(f.g.checkPickPathSender(),true);
});

test("marketing address as the script owner's primary Gmail account needs no alias From override",()=>{
 const f=make(0);f.setAliases([]);f.setPrimary("marketing@pickpathshopping.com");
 assert.equal(f.g.checkPickPathSender(),true);
 f.signup("primary@example.test");
 assert.equal(f.sent.length,1);
 assert.equal(f.sent[0].from,undefined);
 assert.equal(f.sent[0].replyTo,"marketing@pickpathshopping.com");
});

test("new verification emails send subscribers to the PickPath website, not to Google Apps Script",()=>{
 const f=make(0);f.signup("on-site@example.test");
 assert.match(f.sent[0].body,/https:\/\/pickpathshopping\.com\/confirm\/\?token=[0-9a-f]{64}/);
 assert.match(f.sent[0].body,/https:\/\/pickpathshopping\.com\/unsubscribe\/\?token=[0-9a-f]{64}/);
 assert.doesNotMatch(f.sent[0].body,/script\.google\.com/);
 f.post("confirm",f.token(f.sent[0]));
 assert.match(f.sent[1].body,/https:\/\/pickpathshopping\.com\/unsubscribe\/\?token=[0-9a-f]{64}/);
});

test("first-party JSON transport confirms once and does not expose subscriber details",()=>{
 const f=make(0);f.signup("json@example.test");
 const token=f.token(f.sent[0]);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 const page=f.g.doGet({parameter:{action:"confirm",token}});
 assert.match(page.html,/Confirm subscription/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 const result=f.g.doPost({parameter:{action:"confirm",token,channel:"website"}});
 assert.equal(result.mimeType,"application/json");
 const data=JSON.parse(result.text);
 assert.deepEqual({ok:data.ok,code:data.code},{ok:true,code:"confirmed"});
 assert.doesNotMatch(result.text,/json@example\.test|token|@example\.test/);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 assert.equal(f.sent.length,2);
 const repeated=f.g.doPost({parameter:{action:"confirm",token,channel:"website"}});
 assert.equal(JSON.parse(repeated.text).ok,false);
 assert.equal(f.sent.length,2);
});

test("first-party JSON transport unsubscribes pending users without verification",()=>{
 const f=make(0);f.signup("pending@example.test");
 const confirm=f.token(f.sent[0]);
 const unsub=f.sent[0].body.match(/\/unsubscribe\/\?token=([0-9a-f]{64})/)?.[1];
 const result=f.g.doPost({parameter:{action:"unsubscribe",token:unsub,channel:"website"}});
 assert.deepEqual({ok:JSON.parse(result.text).ok,code:JSON.parse(result.text).code},{ok:true,code:"unsubscribed"});
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
 f.g.doPost({parameter:{action:"confirm",token:confirm,channel:"website"}});
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
 assert.equal(f.sent.length,1);
});

test("first-party JSON rejects expired and invalid confirmation tokens without sending mail",()=>{
 const f=make(0);f.signup("expired@example.test");const token=f.token(f.sent[0]);
 f.subscribers.getRange(2,10).setValue("2020-01-01T00:00:00.000Z");
 let d=JSON.parse(f.g.doPost({parameter:{action:"confirm",token,channel:"website"}}).text);
 assert.equal(d.ok,false);assert.equal(d.code,"expired");
 d=JSON.parse(f.g.doPost({parameter:{action:"confirm",token:"invalid",channel:"website"}}).text);
 assert.equal(d.ok,false);assert.equal(d.code,"invalid");
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Pending email verification");
 assert.equal(f.sent.length,1);
});

test("first-party JSON marks a confirmed email as successful even if welcome email is delayed",()=>{
 const f=make(0);f.signup("pending-welcome@example.test");const token=f.token(f.sent[0]);
 f.failMail(true);
 const data=JSON.parse(f.g.doPost({parameter:{action:"confirm",token,channel:"website"}}).text);
 assert.equal(data.ok,true);assert.equal(data.code,"welcome_pending");
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 assert.equal(f.sent.length,1);
});

test("every unsubscribe link stays valid after verification and welcome",()=>{
 const f=make(0);
 f.signup("persistent@example.test");
 const verification=f.sent[0];
 const confirmation=f.token(verification);
 const before=verification.body.match(/\/unsubscribe\/\?token=([0-9a-f]{64})/)?.[1];
 assert.match(before,/^[0-9a-f]{64}$/);
 assert.equal(f.subscribers.getRange(2,15).getValue(),createHash("sha256").update(before).digest("hex"));
 f.post("confirm",confirmation);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 assert.equal(f.sent.length,2);
 const after=f.sent[1].body.match(/\/unsubscribe\/\?token=([0-9a-f]{64})/)?.[1];
 assert.equal(before,after,"confirmation and welcome must use the same stable unsubscribe token");
 assert.equal(f.subscribers.getRange(2,15).getValue(),createHash("sha256").update(before).digest("hex"));
 const cancelled=f.g.doPost({parameter:{action:"unsubscribe",token:before,channel:"website"}});
 assert.equal(JSON.parse(cancelled.text).code,"unsubscribed");
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
 assert.equal(f.subscribers.getRange(2,15).getValue(),"");
 assert.equal(f.subscribers.getRange(2,14).getValue(),"");
});

test("previously issued legacy unsubscribe links in column N survive welcome token creation",()=>{
 const f=make(0);
 f.signup("legacy-link@example.test");
 const verify=f.token(f.sent[0]);
 const legacy="b".repeat(64);
 const legacyHash=createHash("sha256").update(legacy).digest("hex");
 f.subscribers.getRange(2,14).setValue(legacyHash);
 f.post("confirm",verify);
 assert.equal(f.subscribers.getRange(2,14).getValue(),legacyHash);
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Subscribed");
 const cancelled=f.g.doPost({parameter:{action:"unsubscribe",token:legacy,channel:"website"}});
 assert.equal(JSON.parse(cancelled.text).code,"unsubscribed");
 assert.equal(f.subscribers.getRange(2,3).getValue(),"Unsubscribed");
});

test("setup safely upgrades an existing I:N header without resetting any subscriber values",()=>{
 const f=make();
 const rowBefore=f.subscribers.rows[1].slice();
 f.subscribers.rows[0].length=14; // Pretend deployed version lacked new column O.
 f.subscribers.getRange(2,14).setValue("abc123");
 f.g.setupPickPathSignups();
 assert.equal(f.subscribers.getRange(1,15).getValue(),"Persistent Unsubscribe Token Hash");
 assert.deepEqual(f.subscribers.rows[1].slice(0,8),rowBefore.slice(0,8));
 assert.equal(f.subscribers.getRange(2,14).getValue(),"abc123");
 f.g.setupPickPathSignups();
 assert.equal(f.subscribers.getRange(2,14).getValue(),"abc123");
});

test("unrecognized unsubscribe links display actionable support instructions",()=>{
 const f=make(0);
 const result=f.g.doPost({parameter:{action:"unsubscribe",token:"f".repeat(64),channel:"website"}});
 const data=JSON.parse(result.text);
 assert.equal(data.ok,false);
 assert.equal(data.code,"used_or_missing");
 assert.match(data.message,/info@pickpathshopping\.com/);
 assert.doesNotMatch(data.message,/subscribe again on our website/);
});
