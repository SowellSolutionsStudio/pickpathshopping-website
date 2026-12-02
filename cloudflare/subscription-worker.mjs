// Route ONLY https://pickpathshopping.com/api/subscription-action through
// Cloudflare Workers. The rest of the existing GitHub Pages site stays unchanged.
// No subscriber addresses or tokens are stored in Cloudflare.
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwe_TGmwyWOcVIMUKmUR5383a-vbyUsf3jMcmv1ejSH3upw9HkjxZfm3RiAGZ_0wnws/exec";
const SITE_ORIGIN = "https://pickpathshopping.com";
const headers = {
  "Content-Type":"application/json; charset=utf-8",
  "Cache-Control":"no-store, max-age=0",
  "Referrer-Policy":"no-referrer",
  "X-Content-Type-Options":"nosniff"
};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers});}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname!=="pickpathshopping.com" || url.pathname!=="/api/subscription-action")
      return json({ok:false,code:"not_found",message:"Not found."},404);
    if(request.method!=="POST")
      return new Response(JSON.stringify({ok:false,code:"method",message:"Use the confirmation button on PickPath's website."}),{status:405,headers:{...headers,Allow:"POST"}});
    const origin=request.headers.get("origin");
    if(origin && origin!==SITE_ORIGIN) return json({ok:false,code:"origin",message:"Request origin not allowed."},403);
    const size=Number(request.headers.get("content-length")||0);
    if(size>1024) return json({ok:false,code:"size",message:"Request too large."},413);
    let data;
    try {
      const text=await request.text();
      if(text.length>1024) return json({ok:false,code:"size",message:"Request too large."},413);
      data=JSON.parse(text);
    } catch {return json({ok:false,code:"invalid",message:"Invalid request."},400);}
    const action=data?.action,token=data?.token;
    if(!["confirm","unsubscribe"].includes(action)||typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token))
      return json({ok:false,code:"invalid",message:"Invalid or missing confirmation link."},400);
    try {
      const response=await fetch(SCRIPT_URL,{
        method:"POST",
        headers:{"Content-Type":"application/x-www-form-urlencoded"},
        body:new URLSearchParams({action,token,channel:"website"}).toString(),
        redirect:"follow",
        cache:"no-store"
      });
      if(!response.ok) throw new Error("Backend HTTP failure");
      const contentType=response.headers.get("content-type")||"";
      if(!contentType.includes("json")) throw new Error("Backend not serving JSON; check Apps Script deployment version");
      const payload=await response.json();
      if(!payload||typeof payload.ok!=="boolean"||typeof payload.code!=="string")
        throw new Error("Unexpected backend response");
      // Strict allowlist so internal Apps Script details are never returned.
      return json({
        ok:payload.ok,
        code:payload.code,
        title:String(payload.title||"PickPath Shopping").slice(0,120),
        message:String(payload.message||"").slice(0,400)
      }, payload.ok?200:payload.code==="server_error"?502:400);
    } catch {
      return json({ok:false,code:"unavailable",
        message:"The confirmation service is temporarily unavailable. Please try again."},502);
    }
  }
};
