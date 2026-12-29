// ==UserScript==
// @name         OpenCode Assist
// @namespace    opencode.assist.local
// @version      1.0.3
// @description  On-page AI assistant: floating glass button on every tab, draw an area, type a command, get the answer in a glass popup and/or in OpenCode.
// @author       OpenCode
// @match        *://*/*
// @downloadURL  http://127.0.0.1:8787/opencode-assist.user.js
// @updateURL    http://127.0.0.1:8787/opencode-assist.user.js
// @run-at       document-idle
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      127.0.0.1
// @connect      localhost
// ==/UserScript==
(()=>{var vt=new Set(["SCRIPT","STYLE","NOSCRIPT","TEMPLATE","META","LINK","TITLE","HEAD","BASE","IFRAME","OBJECT","EMBED","AUDIO","SOURCE","TRACK","MAP","AREA","DATALIST","OPTION","OPTGROUP","PARAM","COL","COLGROUP","DEFS","SYMBOL","CLIPPATH","MASK","MARKER","PATTERN","LINEARGRADIENT","RADIALGRADIENT","FILTER"]);function j(n){if(!n)return 0;let t=String(n).trim().toLowerCase();if(!t||t==="transparent")return 0;let e=/^rgba?\(([^)]+)\)$/.exec(t);if(e){let r=e[1].split(/[,\s/]+/).filter(Boolean),a=1;return r.length>=4&&(a=r[3].endsWith("%")?parseFloat(r[3])/100:parseFloat(r[3])),isFinite(a)?Math.max(0,Math.min(1,a)):1}if(t.startsWith("color(")||t.startsWith("hwb(")||t.startsWith("lab(")||t.startsWith("lch(")||t.startsWith("oklab(")||t.startsWith("oklch(")){let r=/\/\s*([\d.]+)(%?)\s*\)$/.exec(t);if(r){let a=parseFloat(r[1]);return r[2]?a/100:a}return 1}return 1}function Mt(n){if(!n||String(n).indexOf("gradient(")<0)return null;let t=String(n).match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}|color\([^)]*\)|(?:hwb|lab|lch|oklab|oklch)\([^)]*\)/g);if(!t||t.length<2)return null;let e=180,r=/^[a-z-]+\(\s*(-?[\d.]+)deg/.exec(n);if(r)e=parseFloat(r[1]);else if(/^[a-z-]+\(\s*to\s+/i.test(n)){let a=/^[a-z-]+\(\s*to\s+([a-z ]+?)\s*[,)]/i.exec(n),s=a?a[1].trim().toLowerCase():"",h={top:0,"top right":45,"right top":45,right:90,"bottom right":135,"right bottom":135,bottom:180,"bottom left":225,"left bottom":225,left:270,"top left":315,"left top":315};s in h&&(e=h[s])}return{colors:t.slice(0,5),angle:e}}function et(n,t,e,r,a,s){let h=Math.max(0,Math.min(s,r/2,a/2));n.beginPath();let p=n;h>.5&&typeof p.roundRect=="function"?p.roundRect(t,e,Math.max(0,r),Math.max(0,a),h):n.rect(t,e,Math.max(0,r),Math.max(0,a))}function St(n,t,e,r,a,s,h,p){let o=Math.max(0,Math.min(s,r/2,a/2)),C=Math.min(h/2,r/2,a/2),w=t+C,A=e+C,E=Math.max(0,r-C*2),l=Math.max(0,a-C*2);n.save(),n.strokeStyle=p,n.lineWidth=h,n.beginPath();let f=n;o>.5&&typeof f.roundRect=="function"?f.roundRect(w,A,E,l,Math.max(0,o-C)):n.rect(w,A,E,l),n.stroke(),n.restore()}function st(n,t){let e=Math.max(1,Math.round(n.w)),r=Math.max(1,Math.round(n.h)),a=window.devicePixelRatio||1,s=Math.min(Math.max(a,1),2),h=12e5;e*r*s*s>h&&(s=Math.max(.5,Math.sqrt(h/(e*r))));let p=document.createElement("canvas");p.width=Math.max(1,Math.round(e*s)),p.height=Math.max(1,Math.round(r*s));let o=p.getContext("2d");if(!o)throw new Error("Canvas 2D not available");let C="#ffffff";try{let i=window.getComputedStyle(document.documentElement);j(i.backgroundColor)>0&&(C=String(i.backgroundColor));let u=document.body||document.documentElement,m=window.getComputedStyle(u);j(m.backgroundColor)>0&&(C=String(m.backgroundColor))}catch{}o.fillStyle=C,o.fillRect(0,0,p.width,p.height),o.setTransform(s,0,0,s,-n.x*s,-n.y*s),o.beginPath(),o.rect(n.x,n.y,n.w,n.h),o.clip();let w=n.x,A=n.y,E=n.x+n.w,l=n.y+n.h,f=i=>i.right>w&&i.left<E&&i.bottom>A&&i.top<l,P=()=>typeof performance<"u"&&performance.now?performance.now():Date.now(),B=P(),D=0,R=5e3,H=6e3,_=500;function v(i,u,m){let S=parseFloat(i.borderTopLeftRadius)||0,g=parseFloat(i.borderTopRightRadius)||0,c=parseFloat(i.borderBottomRightRadius)||0,x=parseFloat(i.borderBottomLeftRadius)||0,L=S;return S===g&&g===c&&c===x||(L=Math.min(S,g,c,x)||0),Math.max(0,Math.min(L,u/2,m/2))}function I(i,u,m){if(u.width<.5||u.height<.5)return;let S=u.left,g=u.top,c=u.width,x=u.height,L=v(i,c,x),N=j(i.backgroundColor),F=Mt(i.backgroundImage||"");if(m>.01&&(N>0||F)){if(o.save(),o.globalAlpha=m,F){let y=F.angle*Math.PI/180,b=Math.sin(y),d=-Math.cos(y),k=S+c/2,T=g+x/2,M=(Math.abs(b)*c+Math.abs(d)*x)/2||1,z=o.createLinearGradient(k-b*M,T-d*M,k+b*M,T+d*M),U=F.colors.length;for(let W=0;W<U;W++)try{z.addColorStop(U===1?0:W/(U-1),F.colors[W])}catch{}o.fillStyle=z}else o.fillStyle=String(i.backgroundColor);et(o,S,g,c,x,L),o.fill(),o.restore()}try{let y=[i.borderTopWidth,i.borderRightWidth,i.borderBottomWidth,i.borderLeftWidth].map(T=>parseFloat(T)||0),b=[i.borderTopStyle,i.borderRightStyle,i.borderBottomStyle,i.borderLeftStyle],d=[i.borderTopColor,i.borderRightColor,i.borderBottomColor,i.borderLeftColor];if(y[0]===y[1]&&y[1]===y[2]&&y[2]===y[3]&&b[0]===b[1]&&b[1]===b[2]&&b[2]===b[3]&&d[0]===d[1]&&d[1]===d[2]&&d[2]===d[3])y[0]>0&&b[0]&&b[0]!=="none"&&b[0]!=="hidden"&&j(d[0])>0&&(o.save(),o.globalAlpha=m,St(o,S,g,c,x,L,y[0],String(d[0])),o.restore());else{o.save(),o.globalAlpha=m;let T=[[y[0],b[0],d[0],0,"x",M=>[S,g,c,M]],[y[1],b[1],d[1],1,"y",M=>[S+c-M,g,M,x]],[y[2],b[2],d[2],2,"x",M=>[S,g+x-M,c,M]],[y[3],b[3],d[3],3,"y",M=>[S,g,M,x]]];for(let[M,z,U,,,W]of T){if(!(M>0)||!z||z==="none"||z==="hidden"||j(U)<=0)continue;o.fillStyle=String(U);let J=W(M);o.fillRect(J[0],J[1],J[2],J[3])}o.restore()}}catch{}}function O(i,u,m){if(o.save(),o.globalAlpha=u,o.fillStyle="rgba(128,128,128,0.16)",et(o,i.left,i.top,i.width,i.height,4),o.fill(),o.strokeStyle="rgba(128,128,128,0.38)",o.lineWidth=1,et(o,i.left,i.top,i.width,i.height,4),o.stroke(),m){o.fillStyle="rgba(95,95,105,0.92)",o.font="11px sans-serif",o.textAlign="center",o.textBaseline="middle",o.beginPath(),o.rect(i.left,i.top,i.width,i.height),o.clip();let S=m.replace(/\s+/g," ").trim().split(" ").slice(0,14),g=Math.max(12,i.width-8),c=[],x="";for(let F of S){let y=x?x+" "+F:F;if(x&&o.measureText(y).width>g?(c.push(x),x=F):x=y,c.length>=3)break}x&&c.length<3&&c.push(x);let L=13,N=i.top+i.height/2-(c.length-1)*L/2;c.forEach((F,y)=>o.fillText(F,i.left+i.width/2,N+y*L))}o.restore()}function G(i,u,m){if(u.width<1||u.height<1)return;let S=!1;try{if(i.complete&&i.naturalWidth>0){let c=i.currentSrc||i.src||"";(c.startsWith("data:")||c.startsWith("blob:")||new URL(c,location.href).origin===location.origin)&&(S=!0)}}catch{S=!1}if(S)try{o.save(),o.globalAlpha=m,o.drawImage(i,u.left,u.top,u.width,u.height),o.restore();return}catch{}let g=(i.getAttribute("alt")||"").trim();O(u,m,g||"image")}function xt(i,u,m){if(u.width<1||u.height<1)return;let S=!1;try{if(i.width>0&&i.height>0){let g=i.toDataURL("image/png");S=typeof g=="string"&&g.length>30}}catch{S=!1}if(S)try{o.save(),o.globalAlpha=m,o.drawImage(i,u.left,u.top,u.width,u.height),o.restore();return}catch{}O(u,m,"canvas")}function yt(i,u,m,S){let g=i.tagName,c="",x=!1,L=!1;try{if(g==="SELECT"){let d=i,k=d.selectedOptions&&d.selectedOptions.length?d.selectedOptions[0]:null;c=k?String(k.textContent||k.label||""):""}else if(g==="TEXTAREA"){let d=i;c=d.value||"",c||(c=d.getAttribute("placeholder")||"",x=!!c)}else{let d=i,k=String(d.type||"text").toLowerCase();if(k==="checkbox"||k==="radio"){if(d.checked){o.save(),o.globalAlpha=S;let T=u.accentColor&&j(u.accentColor)>0?String(u.accentColor):"#3f7cf0";o.fillStyle=T;let M=Math.min(m.width,m.height)*.5,z=m.left+parseFloat(u.paddingLeft)+(parseFloat(u.borderLeftWidth)||0)+M/2,U=m.top+m.height/2;if(o.beginPath(),k==="radio")o.arc(z,U,Math.max(2,M/2),0,Math.PI*2);else{let W=Math.max(2,Math.min(parseFloat(u.width)||14,parseFloat(u.height)||14));o.rect(m.left+1,m.top+(m.height-W)/2,W-2,W-2)}o.fill(),o.restore()}return}if(k==="range"||k==="color"||k==="file"||k==="image"||k==="hidden")return;c=d.value||"",k==="password"&&c&&(L=!0),c||(c=d.getAttribute("placeholder")||"",x=!!c)}}catch{return}if(!c)return;o.save(),o.globalAlpha=S*(x?.55:1);let N=parseFloat(u.fontSize)||14,F=u.fontStyle==="italic"||u.fontStyle==="oblique"?"italic":"normal";o.font=F+" "+(u.fontWeight||"400")+" "+N.toFixed(1)+"px "+(u.fontFamily||"sans-serif"),o.fillStyle=String(u.color||"#000"),o.textBaseline="middle",o.textAlign="left";let y=(parseFloat(u.paddingLeft)||0)+(parseFloat(u.borderLeftWidth)||0)+2,b=L?"•".repeat(Math.min(c.length,24)):c.replace(/\s+/g," ");o.beginPath(),o.rect(m.left+1,m.top+1,Math.max(1,m.width-2),Math.max(1,m.height-2)),o.clip(),o.fillText(b,m.left+y,m.top+m.height/2),o.restore()}function wt(i,u){if(R<=0)return;let m=i.nodeValue||"";if(!m||!m.trim())return;let S=i.parentElement;if(!S)return;let g;try{g=getComputedStyle(S)}catch{return}if(!g||g.display==="none"||g.visibility==="hidden")return;let c;try{let b=document.createRange();b.selectNodeContents(i),c=b.getClientRects()}catch{return}if(!c||!c.length)return;let x=[];for(let b=0;b<c.length;b++){let d=c[b];d.width<1||d.height<1||f(d)&&x.push({l:d.left,t:d.top,w:d.width,h:d.height})}if(!x.length)return;x.sort((b,d)=>Math.abs(b.t-d.t)>2?b.t-d.t:b.l-d.l);let L=m.replace(/\s+/g," ").trim();if(!L)return;let N=g.textTransform||"none";if(N==="uppercase"?L=L.toUpperCase():N==="lowercase"?L=L.toLowerCase():N==="capitalize"&&(L=L.replace(/(^|[\s(])(\w)/g,(b,d,k)=>d+String(k).toUpperCase())),j(g.color)<=0)return;let F=parseFloat(g.fontSize)||14;if(F<=0)return;let y=g.fontStyle==="italic"||g.fontStyle==="oblique"?"italic":"normal";if(o.save(),o.globalAlpha=u,o.font=y+" "+(g.fontWeight||"400")+" "+F.toFixed(1)+"px "+(g.fontFamily||"sans-serif"),o.fillStyle=String(g.color||"#000"),o.textBaseline="middle",o.textAlign="left",x.length===1){let b=x[0];o.save(),o.beginPath(),o.rect(b.l-1,b.t-2,b.w+6,b.h+4),o.clip(),o.fillText(L,b.l,b.t+b.h/2),o.restore(),R-=L.length}else{let b=L.split(" "),d=0;for(let k=0;k<x.length&&d<b.length;k++){let T=x[k],M="";for(;d<b.length;){let z=M?M+" "+b[d]:b[d],U=0;try{U=o.measureText(z).width}catch{U=0}if(M&&U>T.w+1||(M=z,d++,U>T.w+1))break}if(!M||(o.save(),o.beginPath(),o.rect(T.l-1,T.t-2,T.w+6,T.h+4),o.clip(),o.fillText(M,T.l,T.t+T.h/2),o.restore(),R-=M.length,R<=0))break}}o.restore()}function tt(i,u,m){if(D++>H||P()-B>_||m>70)return;let S=i.nodeType;if(S===3){wt(i,u);return}if(S!==1)return;let g=i;if(g.id===t)return;let c=g.tagName;if(vt.has(c))return;let x;try{x=getComputedStyle(g)}catch{return}if(!x||x.display==="none")return;let L=parseFloat(x.opacity||"1"),N=u*(isFinite(L)?Math.max(0,Math.min(1,L)):1);if(N<.02)return;let F=x.visibility!=="hidden"&&x.visibility!=="collapse",y;try{y=g.getBoundingClientRect()}catch{y={left:0,top:0,width:0,height:0,right:0,bottom:0}}if(F&&y.width>.5&&y.height>.5&&f(y)){if(I(x,y,N),c==="IMG"){G(g,y,N);return}if(c==="CANVAS"){xt(g,y,N);return}if(c==="INPUT"||c==="TEXTAREA"||c==="SELECT"){yt(g,x,y,N);return}if(c==="VIDEO"){let T=g;O(y,N,T.getAttribute("aria-label")||T.getAttribute("title")||"video")}}else if(c==="INPUT"||c==="TEXTAREA"||c==="SELECT")return;let d=null;try{d=g.shadowRoot||null}catch{d=null}if(d&&!d.querySelector("slot")){let T=d.childNodes;for(let M=0;M<T.length;M++)tt(T[M],N,m+1);return}let k=g.childNodes;for(let T=0;T<k.length;T++)tt(k[T],N,m+1)}let it=document.body||document.documentElement;it&&tt(it,1,0);let X="";try{X=p.toDataURL("image/png")}catch{X=""}if(!X||X.length>16e5)try{let i=p.toDataURL("image/jpeg",.85);i&&i.length>30&&(X=i)}catch{}if(!X)throw new Error("Snapshot encoding failed");return X}var Et="1.0.3",ot="ocb-assist-host",Tt="opencode",kt="4B0gcscWEvBDSaCOZFJ-TY3meSQbQCHB7jS6bMfCvvM",Ct=[49374,4096,49372,49376,49370,49378,4097,4455,8080,3333];function K(n,t){try{if(typeof globalThis.GM_getValue=="function"){let e=globalThis.GM_getValue(n,void 0);if(e!=null)return e}}catch{}try{let e=localStorage.getItem("ocb_assist_"+n);if(e!==null)return JSON.parse(e)}catch{}return t}function Q(n,t){try{typeof globalThis.GM_setValue=="function"&&globalThis.GM_setValue(n,t)}catch{}try{localStorage.setItem("ocb_assist_"+n,JSON.stringify(t))}catch{}}function Lt(){return typeof globalThis.GM_xmlhttpRequest=="function"}async function dt(n){let t=n.method||"GET",e=n.timeout??2e4;if(Lt())return await new Promise((s,h)=>{let p=!1;try{globalThis.GM_xmlhttpRequest({method:t,url:n.url,headers:n.headers||{},data:n.data,timeout:e,onload:o=>{p||(p=!0,s({status:o.status||0,text:o.responseText||""}))},onerror:()=>{p||(p=!0,h(new Error("Network error reaching "+n.url)))},ontimeout:()=>{p||(p=!0,h(new Error("Request timed out")))},onabort:()=>{p||(p=!0,h(new Error("Request aborted")))}})}catch(o){p||(p=!0,h(o))}});let r=new AbortController,a=setTimeout(()=>r.abort(),e);try{let s=await fetch(n.url,{method:t,headers:n.headers||{},body:n.data,signal:r.signal}),h=await s.text();return{status:s.status,text:h}}catch(s){throw new Error(s instanceof Error?s.message:String(s))}finally{clearTimeout(a)}}function Rt(n){return new Promise(t=>setTimeout(t,n))}function ht(){return"Basic "+btoa(Tt+":"+kt)}function At(){let n=[],t=new Set,e=r=>{t.has(r)||(t.add(r),n.push(r))};Ct.forEach(e);for(let r=49360;r<=49440;r+=2)e(r);return n}var Y=null,V=String(K("api_base","")||"");async function lt(n){try{let t=await dt({url:n+"/api/info",headers:{Authorization:ht()},timeout:800});return t.status===200||t.status===401}catch{return!1}}async function ct(n=!1){if(!n&&Y)return Y;if(!n&&V&&await lt(V))return Y=V,Y;for(let t of At()){let e="http://127.0.0.1:"+t;if(await lt(e))return Y=e,V=e,Q("api_base",e),e}throw new Error("Can't reach the OpenCode server on this phone (127.0.0.1). Is OpenCode running?")}async function $(n,t={},e=!0){let r=t.method||"GET",a=await ct(),s=t.body===void 0?void 0:JSON.stringify(t.body),h;try{h=await dt({method:r,url:a+n,headers:{"Content-Type":"application/json",Authorization:ht()},data:s,timeout:t.timeout??2e4})}catch(o){if(e){Y=null,V="",Q("api_base","");try{await ct(!0)}catch{}return $(n,t,!1)}throw o}let p=null;try{p=h.text?JSON.parse(h.text):null}catch{p=h.text}if(h.status<200||h.status>=300){let o=p&&(p.message||p.error||p._tag);throw o&&typeof o=="object"&&(o=JSON.stringify(o)),new Error(typeof o=="string"&&o?o:"OpenCode API error (HTTP "+h.status+")")}return p}function pt(n,t){let e=n&&n.data!==void 0?n.data:n;if(e&&!Array.isArray(e)){for(let r of t)if(Array.isArray(e[r])){e=e[r];break}if(!Array.isArray(e)){let r=Object.values(e).filter(a=>a&&typeof a=="object");r.length&&(e=r)}}return Array.isArray(e)?e.filter(r=>r&&typeof r=="object"):[]}function ut(n){return n&&typeof n.title=="string"&&/browser assist/i.test(n.title)}async function at(n=40){let t=await $("/api/session?limit="+n,{timeout:12e3});return pt(t,["sessions","items"]).filter(e=>e&&typeof e.id=="string")}async function Pt(){let n=await $("/api/session",{method:"POST",body:{title:"Browser Assist"},timeout:15e3}),t=n?.data?.id||n?.id;if(!t)throw new Error("Could not create an OpenCode session");return t}async function ft(){try{let t=(await at(40)).find(ut);if(t)return t.id}catch{}return Pt()}async function Dt(){try{let t=(await at(40)).find(e=>!ut(e));if(t)return t.id}catch{}return ft()}function nt(n){return String(n&&(n.type||n.role||n.info&&(n.info.type||n.info.role))||"")}function It(n){let t=n&&(n.time?.created||n.info&&n.info.time&&n.info.time.created)||0;return typeof t=="number"?t:0}function Ot(n){if(!n||typeof n!="object")return"";let t=[],e=n.content;if(typeof e=="string"&&e.trim())t.push(e.trim());else if(Array.isArray(e))for(let r of e)r&&(r.type==="text"||r.type==="output_text")&&typeof r.text=="string"&&r.text.trim()&&t.push(r.text.trim());return!t.length&&nt(n)==="user"&&typeof n.text=="string"&&n.text.trim()&&t.push(n.text.trim()),!t.length&&typeof n.text=="string"&&n.text.trim()&&nt(n)!=="user"&&t.push(n.text.trim()),t.join(`
`).trim()}function Nt(n,t){let e="",r=-1;for(let a of n){if(nt(a)!=="assistant")continue;let s=Ot(a);if(!s)continue;let h=It(a);h&&t&&h<t-2500||h>=r&&(e=s,r=h)}return e}function Ft(n,t,e){let r=[];return r.push("[On-screen assist request]"),r.push("The user drew an area on a web page and asked a question about it."),r.push(`Page: ${t.title||"(untitled)"} (${t.url})`),r.push(""),r.push("User command:"),r.push(n),e&&e.text&&(r.push(""),r.push("Text visible inside the selected screen area (extracted from the page DOM):"),r.push('"""'),r.push(e.text),r.push('"""')),e&&e.imageDataUrl?(r.push(""),r.push("A visual snapshot of the selected screen area (rendered from the live page) is attached as selection.png.")):(r.push(""),r.push("(No visual snapshot could be captured for the selected area; rely on the extracted text above, and ask for the page URL if you need more.)")),r.join(`
`)}async function gt(n){let{prompt:t,mode:e,page:r,selection:a}=n,s=e==="overlay"?await ft():await Dt(),p={text:Ft(t,r,a)};a&&a.imageDataUrl&&(p.files=[{uri:a.imageDataUrl,name:"selection.png",description:"Selected screen area (visual snapshot)"}]);let C=(await $(`/api/session/${encodeURIComponent(s)}/prompt`,{method:"POST",body:p,timeout:45e3}))?.data?.time?.created||Date.now();if(e==="opencode")return{ok:!0,sent:!0,sessionID:s};try{await $(`/api/experimental/session/${encodeURIComponent(s)}/wait`,{method:"POST",body:{},timeout:125e3})}catch{}let w="",A=Date.now()+15e3;for(;;){try{let E=await $(`/api/session/${encodeURIComponent(s)}/message?limit=20`,{timeout:12e3}),l=pt(E,["messages","items"]);if(w=Nt(l,C),w)break}catch{}if(Date.now()>=A)break;await Rt(1e3)}return{ok:!0,sent:!0,sessionID:s,text:w||"No reply text yet — open OpenCode to see the response."}}function q(){try{let e=window.visualViewport;if(e&&e.width>0&&e.height>0)return{l:e.offsetLeft||0,t:e.offsetTop||0,w:e.width,h:e.height}}catch{}let n=window.innerWidth||1,t=window.innerHeight||1;return{l:0,t:0,w:n,h:t}}function bt(n){let t=q(),e=t.l+t.w,r=t.t+t.h,a=Math.max(t.l,Math.min(n.x,e-1)),s=Math.max(t.t,Math.min(n.y,r-1)),h=Math.max(1,Math.min(n.w,e-a)),p=Math.max(1,Math.min(n.h,r-s));return{x:a,y:s,w:h,h:p}}function mt(n){let t=document.body||document.documentElement;if(!t)return"";let e=1,r=Math.max(0,n.x-e),a=Math.max(0,n.y-e),s=n.x+n.w+e,h=n.y+n.h+e,p=new Set(["SCRIPT","STYLE","NOSCRIPT","TEMPLATE","OPTION","TEXTAREA","HEAD","TITLE","META","LINK"]),o=document.createRange(),C=[],w=0;try{let f=document.createTreeWalker(t,NodeFilter.SHOW_TEXT,{acceptNode(B){let D=B.nodeValue;if(!D||!D.trim())return NodeFilter.FILTER_REJECT;let R=B.parentElement;if(!R||p.has(R.tagName))return NodeFilter.FILTER_REJECT;let H=window.getComputedStyle(R);return H&&(H.visibility==="hidden"||H.display==="none"||parseFloat(H.opacity||"1")===0)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT}}),P;for(;(P=f.nextNode())&&!(w>24e3);){o.selectNodeContents(P);let B=o.getClientRects();if(!B||!B.length)continue;let D=null;for(let v=0;v<B.length;v++){let I=B[v];if(!(I.width<1||I.height<1)&&I.right>r&&I.left<s&&I.bottom>a&&I.top<h){D=I;break}}if(!D)continue;let R=(P.nodeValue||"").replace(/\s+/g," ").trim();if(!R)continue;let H=P.parentElement,_=H?H.closest("a[href]"):null;if(_){let v=_.getAttribute("href")||"";v&&!R.includes(v)&&/^https?:/i.test(v)&&(R+=" [link: "+v+"]")}if(C.push({text:R,top:D.top+window.scrollY,left:D.left+window.scrollX,h:D.height||14}),w+=R.length,w>8e3)break}}catch{return""}if(!C.length)return"";C.sort((f,P)=>f.top!==P.top?f.top-P.top:f.left-P.left);let A=[],E=null;for(let f of C)E&&Math.abs(f.top-E.top)<=Math.max(5,E.h*.5)?(E.parts.push(f.text),E.h=Math.max(E.h,f.h)):(E&&A.push(E.parts.join(" ")),E={top:f.top,h:f.h,parts:[f.text]});E&&A.push(E.parts.join(" "));let l=A.join(`
`).replace(/[ \t]+\n/g,`
`).trim();l.length>8e3&&(l=l.slice(0,8e3)+`
…(truncated)`);try{let f=[],P=n.x+n.w,B=n.y+n.h,D=_=>{let v=_.getBoundingClientRect();return v.width>1&&v.height>1&&v.right>n.x&&v.left<P&&v.bottom>n.y&&v.top<B},R=document.images;for(let _=0;_<R.length&&f.length<10;_++){let v=R[_];if(!D(v))continue;let I=(v.getAttribute("alt")||"").trim(),O=v.currentSrc||v.getAttribute("src")||"";O.length>140&&(O=O.slice(0,140)+"…"),f.push("[image"+(I?": "+I:"")+(O?" — "+O:"")+"]")}let H=document.querySelectorAll("input, textarea, select");for(let _=0;_<H.length&&f.length<16;_++){let v=H[_];if(!D(v))continue;let I=v.tagName==="INPUT"?String(v.getAttribute("type")||"text").toLowerCase():v.tagName.toLowerCase();if(I==="hidden")continue;if(I==="checkbox"||I==="radio"){let G=v.getAttribute("aria-label")||v.getAttribute("name")||"";f.push("["+I+(v.checked?" checked":"")+(G?": "+G:"")+"]");continue}let O="";try{O=String(v.value||"")}catch{}if(I==="password"&&(O=O?"••••":""),v.tagName==="SELECT"){let G=v.selectedOptions;G&&G.length&&(O=String(G[0].textContent||""))}O.length>120&&(O=O.slice(0,120)+"…"),f.push("["+I+": "+JSON.stringify(O)+"]")}f.length&&(l+=(l?`

`:"")+`Other elements in the selected area:
`+f.join(`
`))}catch{}return l}async function Bt(n){return st(n,ot)}async function Z(n){let t=bt(n),e="";try{e=mt(t)}catch{e=""}let r="",a="";try{r=await Bt(t)}catch(s){a=s instanceof Error?s.message:String(s)}return{rect:t,text:e,imageDataUrl:r,imageError:a,capturedAt:Date.now()}}var Ht='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2l1.8 4.7L18.5 8.5l-4.7 1.8L12 15l-1.8-4.7L5.5 8.5l4.7-1.8L12 2Z" fill="currentColor"/><path d="M19 14l.9 2.3 2.1.8-2.1.8L19 20l-.9-2.1-2.1-.8 2.1-.8.9-2.3Z" fill="currentColor" opacity=".9"/></svg>',_t='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2l1.8 4.7L18.5 8.5l-4.7 1.8L12 15l-1.8-4.7L5.5 8.5l4.7-1.8L12 2Z" fill="currentColor"/></svg>',Ut='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',zt='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"/></svg>',Wt=`
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
button, textarea, input { font: inherit; }
.hidden { display: none !important; }

.fab {
  position: fixed; right: 14px; bottom: calc(64px + env(safe-area-inset-bottom, 0px));
  width: 52px; height: 52px; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.6);
  cursor: pointer; padding: 0;
  background: linear-gradient(180deg, rgba(255,255,255,.42), rgba(255,255,255,.12)),
              linear-gradient(135deg, rgba(120,170,255,.62), rgba(170,130,255,.52));
  color: #fff; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 10px 26px rgba(0,0,0,.30), 0 2px 6px rgba(0,0,0,.16), inset 0 1px 0 rgba(255,255,255,.8), inset 0 -1px 0 rgba(255,255,255,.18);
  backdrop-filter: blur(22px) saturate(180%); -webkit-backdrop-filter: blur(22px) saturate(180%);
  z-index: 2147483647;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  -webkit-tap-highlight-color: transparent; touch-action: none; user-select: none; -webkit-user-select: none;
  transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
}
.fab::before {
  content: ""; position: absolute; inset: 2px 2px 52% 2px; border-radius: 999px 999px 40% 40%;
  background: linear-gradient(180deg, rgba(255,255,255,.55), rgba(255,255,255,0)); pointer-events: none;
}
.fab svg { position: relative; filter: drop-shadow(0 1px 2px rgba(0,0,0,.28)); pointer-events: none; }
.fab:active { transform: scale(.94); }
.fab.active { background: linear-gradient(180deg, rgba(255,255,255,.30), rgba(255,255,255,.08)),
              linear-gradient(135deg, rgba(70,125,255,.72), rgba(140,100,255,.64)); }
.fab.dragging { transition: none; transform: scale(1.06); box-shadow: 0 16px 34px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.85); }

.panel {
  position: fixed; right: auto; bottom: auto; left: 8px; top: 8px;
  width: min(380px, calc(100vw - 16px));
  max-height: 74vh; overflow: auto; -webkit-overflow-scrolling: touch;
  color: #1c1c1e;
  background: linear-gradient(180deg, rgba(255,255,255,.74), rgba(255,255,255,.50));
  border: 1px solid rgba(255,255,255,.68);
  border-radius: 28px;
  box-shadow: 0 22px 54px rgba(0,0,0,.24), 0 2px 8px rgba(0,0,0,.08), inset 0 1px 0 rgba(255,255,255,.95), inset 0 -1px 0 rgba(255,255,255,.25);
  backdrop-filter: blur(30px) saturate(190%); -webkit-backdrop-filter: blur(30px) saturate(190%);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  font-size: 14px; line-height: 1.45; z-index: 2147483647;
}
@media (prefers-color-scheme: dark) {
  .panel {
    color: #f5f5f7;
    background: linear-gradient(180deg, rgba(60,60,68,.76), rgba(34,34,40,.64));
    border: 1px solid rgba(255,255,255,.18);
    box-shadow: 0 22px 54px rgba(0,0,0,.5), 0 2px 8px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.22);
  }
}
.head {
  display: flex; align-items: center; justify-content: space-between; padding: 13px 14px 9px 16px;
  border-bottom: 1px solid rgba(0,0,0,.06);
}
@media (prefers-color-scheme: dark) { .head { border-bottom: 1px solid rgba(255,255,255,.10); } }
.title { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; letter-spacing: -.2px; }
.logo {
  width: 28px; height: 28px; border-radius: 9px; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #5b8cff, #a078ff); color: #fff;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.5), 0 2px 6px rgba(90,120,255,.35);
}
.iconbtn {
  background: rgba(120,120,128,.16); border: none; color: inherit; cursor: pointer;
  width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
}
.iconbtn:active { background: rgba(120,120,128,.30); }
.body { padding: 11px 14px 15px; display: flex; flex-direction: column; gap: 9px; }
.hint { color: rgba(60,60,67,.72); font-size: 12px; margin: 0 2px; }
@media (prefers-color-scheme: dark) { .hint { color: rgba(235,235,245,.62); } }
.row { display: flex; align-items: center; gap: 8px; }
.row.wrap { flex-wrap: wrap; }
.spacer { flex: 1; }
.btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 999px;
  border: 1px solid rgba(255,255,255,.62);
  background: linear-gradient(180deg, rgba(255,255,255,.78), rgba(255,255,255,.36));
  color: #1c1c1e; cursor: pointer; font-size: 13px; font-weight: 600;
  box-shadow: 0 1px 3px rgba(0,0,0,.08), inset 0 1px 0 rgba(255,255,255,.92);
  -webkit-tap-highlight-color: transparent; transition: transform .12s ease, background .12s ease;
  white-space: nowrap;
}
.btn:active { transform: scale(.97); }
@media (prefers-color-scheme: dark) {
  .btn { color: #f5f5f7; background: linear-gradient(180deg, rgba(255,255,255,.22), rgba(255,255,255,.08));
    border: 1px solid rgba(255,255,255,.2); box-shadow: 0 1px 3px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.25); }
}
.btn.primary {
  background: linear-gradient(180deg, #6ea0ff, #3f7cf0); color: #fff; border: 1px solid rgba(120,170,255,.7);
  box-shadow: 0 4px 12px rgba(63,124,240,.35), inset 0 1px 0 rgba(255,255,255,.45);
}
.btn.primary:active { background: linear-gradient(180deg, #5b90f6, #3270e6); }
.btn[disabled] { opacity: .55; pointer-events: none; }
.preview {
  width: 56px; height: 38px; object-fit: cover; border-radius: 10px; flex: 0 0 auto;
  border: 1px solid rgba(255,255,255,.7); box-shadow: 0 2px 8px rgba(0,0,0,.16);
  background: rgba(255,255,255,.35);
}
.sel { font-size: 12px; color: rgba(60,60,67,.65); margin-left: auto; text-align: right; }
.sel.has { color: #1f8f5f; font-weight: 600; }
@media (prefers-color-scheme: dark) { .sel { color: rgba(235,235,245,.55); } .sel.has { color: #6dd9a3; } }
.prompt {
  width: 100%; resize: vertical; min-height: 64px; max-height: 160px; padding: 12px 14px;
  border-radius: 18px; border: 1px solid rgba(0,0,0,.08);
  background: rgba(255,255,255,.58); color: #1c1c1e; font-size: 15px; line-height: 1.45; outline: none;
  box-shadow: inset 0 1px 3px rgba(0,0,0,.04);
}
.prompt::placeholder { color: rgba(60,60,67,.45); }
.prompt:focus { border-color: rgba(63,124,240,.55); box-shadow: 0 0 0 3px rgba(63,124,240,.15); }
@media (prefers-color-scheme: dark) {
  .prompt { background: rgba(0,0,0,.24); color: #f5f5f7; border: 1px solid rgba(255,255,255,.12); }
  .prompt::placeholder { color: rgba(235,235,245,.35); }
}
.seg {
  display: inline-flex; align-items: center; gap: 2px; padding: 3px; border-radius: 999px;
  background: rgba(120,120,128,.16); border: 1px solid rgba(255,255,255,.35);
  box-shadow: inset 0 1px 2px rgba(0,0,0,.06);
}
@media (prefers-color-scheme: dark) { .seg { background: rgba(255,255,255,.10); border-color: rgba(255,255,255,.12); } }
.seg-item { position: relative; display: inline-flex; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.seg-item input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.seg-item span {
  display: block; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600;
  color: rgba(60,60,67,.82); transition: background .12s ease, color .12s ease;
}
@media (prefers-color-scheme: dark) { .seg-item span { color: rgba(235,235,245,.78); } }
.seg-item input:checked + span {
  background: linear-gradient(180deg, #ffffff, rgba(255,255,255,.86)); color: #1c1c1e;
  box-shadow: 0 1px 4px rgba(0,0,0,.16), inset 0 1px 0 rgba(255,255,255,.9);
}
@media (prefers-color-scheme: dark) {
  .seg-item input:checked + span { background: linear-gradient(180deg, rgba(255,255,255,.34), rgba(255,255,255,.2)); color: #fff; }
}
.status { min-height: 18px; font-size: 12px; color: rgba(60,60,67,.72); white-space: pre-wrap; padding: 0 2px; }
.status.err { color: #d73a49; }
.status.ok { color: #1f8f5f; }
@media (prefers-color-scheme: dark) { .status { color: rgba(235,235,245,.62); } .status.err { color: #ff8a8a; } .status.ok { color: #7ee2a8; } }
.result {
  white-space: pre-wrap; word-break: break-word; font-size: 13px; line-height: 1.55; color: inherit;
  background: rgba(255,255,255,.55); border: 1px solid rgba(0,0,0,.06);
  border-radius: 18px; padding: 12px 14px; max-height: 250px; overflow: auto; -webkit-overflow-scrolling: touch;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.8);
  user-select: text; -webkit-user-select: text;
}
@media (prefers-color-scheme: dark) {
  .result { background: rgba(0,0,0,.22); border: 1px solid rgba(255,255,255,.10); box-shadow: inset 0 1px 0 rgba(255,255,255,.06); }
}
.result:empty, .result.empty { display: none; }

.draw-layer {
  position: fixed; inset: 0; z-index: 2147483647; cursor: crosshair;
  background: rgba(14,14,20,.22); touch-action: none; -webkit-user-select: none; user-select: none;
  backdrop-filter: blur(1px); -webkit-backdrop-filter: blur(1px);
}
.draw-banner {
  position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
  background: linear-gradient(180deg, rgba(255,255,255,.84), rgba(255,255,255,.60));
  color: #1c1c1e; padding: 9px 16px; border-radius: 999px; white-space: nowrap;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; font-size: 13px; font-weight: 600;
  border: 1px solid rgba(255,255,255,.78); box-shadow: 0 8px 24px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.95);
  backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
  touch-action: manipulation;
}
@media (prefers-color-scheme: dark) {
  .draw-banner { color: #f5f5f7; background: linear-gradient(180deg, rgba(70,70,78,.84), rgba(44,44,50,.74)); border: 1px solid rgba(255,255,255,.18); }
}
.linkbtn { background: none; border: none; color: #3f7cf0; text-decoration: none; cursor: pointer; font: inherit; font-weight: 700; padding: 4px 0 4px 8px; }
@media (prefers-color-scheme: dark) { .linkbtn { color: #8eb4ff; } }
.draw-box {
  position: fixed; display: none; border: 2px solid rgba(120,170,255,.96); border-radius: 10px;
  background: rgba(120,170,255,.14);
  box-shadow: 0 0 0 9999px rgba(0,0,0,.24), 0 0 0 1px rgba(255,255,255,.45) inset, 0 6px 24px rgba(0,0,0,.25);
  pointer-events: none;
}
.draw-size {
  position: absolute; left: -2px; top: -28px; padding: 2px 8px; border-radius: 999px;
  background: rgba(30,30,38,.82); color: #fff; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  font-size: 11px; font-weight: 700; white-space: nowrap; letter-spacing: .2px;
}
.draw-size.inside { top: 5px; left: 5px; }
`,rt=class{host;shadow;panel;fab;promptEl;statusEl;resultEl;sendBtn;drawBtn;previewEl;selEl;drawLayer=null;rect=null;selection=null;mode="both";busy=!1;capturing=!1;open=!1;captureToken=0;dragging=!1;fabRel=null;vpTimer=null;constructor(){let t=K("target_mode","both");(t==="both"||t==="overlay"||t==="opencode")&&(this.mode=t)}mount(){this.host=document.createElement("div"),this.host.id=ot;try{let a=typeof globalThis<"u"?globalThis:{};this.host.dataset.version=a.GM_info&&a.GM_info.script&&a.GM_info.script.version||"dev"}catch{}this.host.style.all="initial",this.host.style.position="fixed",this.host.style.right="0",this.host.style.bottom="0",this.host.style.width="0",this.host.style.height="0",this.host.style.zIndex="2147483647",this.shadow=this.host.attachShadow({mode:"open"});let t=document.createElement("style");t.textContent=Wt,this.shadow.appendChild(t),this.fab=this.buildFab(),this.panel=this.buildPanel(),this.shadow.appendChild(this.fab),this.shadow.appendChild(this.panel),(document.documentElement||document.body).appendChild(this.host);let e=a=>{a.stopPropagation()};["pointerdown","pointerup","pointermove","pointercancel","click","dblclick","mousedown","mouseup","touchstart","touchend","touchmove","contextmenu","keydown","keyup","keypress","input","change","wheel","focusin","focusout"].forEach(a=>this.host.addEventListener(a,e,!1)),this.loadFabPos(),this.positionFab(),this.initFabDrag();let r=()=>{this.dragging||this.positionFab(),this.open&&this.positionPanel()};window.addEventListener("resize",r),window.addEventListener("orientationchange",r),document.addEventListener("visibilitychange",r);try{let a=window.visualViewport;a&&a.addEventListener&&(a.addEventListener("resize",r),a.addEventListener("scroll",r))}catch{}this.vpTimer=window.setInterval(r,1e3),this.refreshControls()}buildFab(){let t=document.createElement("button");return t.className="fab",t.type="button",t.setAttribute("aria-label","Open OpenCode Assist"),t.setAttribute("title","OpenCode Assist"),t.innerHTML=Ht,t}buildPanel(){let t=document.createElement("div");t.className="panel hidden",t.setAttribute("role","dialog"),t.setAttribute("aria-label","OpenCode Assist"),t.innerHTML=`
      <div class="head">
        <div class="title"><span class="logo">${_t}</span><span>OpenCode Assist</span></div>
        <button class="iconbtn" data-act="close" aria-label="Close">${Ut}</button>
      </div>
      <div class="body">
        <div class="hint">Draw an area on the page, then tell the agent what to do.</div>
        <div class="row">
          <button class="btn" data-act="draw">${zt}<span>Draw area</span></button>
          <img class="preview hidden" data-ref="preview" alt="Selected area preview">
          <span class="sel" data-ref="sel">No area selected</span>
        </div>
        <textarea class="prompt" data-ref="prompt" rows="3" enterkeyhint="send" placeholder="Ask or command… (e.g. 'Explain this', 'Summarize', 'What is wrong here?')"></textarea>
        <div class="row wrap">
          <div class="seg" role="radiogroup" aria-label="Where to send">
            <label class="seg-item"><input type="radio" name="ocb-target" value="both"><span>Both</span></label>
            <label class="seg-item"><input type="radio" name="ocb-target" value="overlay"><span>Overlay</span></label>
            <label class="seg-item"><input type="radio" name="ocb-target" value="opencode"><span>OpenCode</span></label>
          </div>
          <span class="spacer"></span>
          <button class="btn primary" data-act="send">Send</button>
        </div>
        <div class="status" data-ref="status"></div>
        <div class="result empty" data-ref="result"></div>
      </div>`,t.addEventListener("click",r=>this.onClick(r)),t.addEventListener("change",r=>this.onChange(r)),t.addEventListener("keydown",r=>{r.key==="Escape"&&(this.toggle(!1),r.preventDefault()),r.key==="Enter"&&(r.ctrlKey||r.metaKey)&&(this.submit(),r.preventDefault())}),this.promptEl=t.querySelector('[data-ref="prompt"]'),this.statusEl=t.querySelector('[data-ref="status"]'),this.resultEl=t.querySelector('[data-ref="result"]'),this.sendBtn=t.querySelector('[data-act="send"]'),this.drawBtn=t.querySelector('[data-act="draw"]'),this.previewEl=t.querySelector('[data-ref="preview"]'),this.selEl=t.querySelector('[data-ref="sel"]');let e=t.querySelector(`input[name="ocb-target"][value="${this.mode}"]`);return e&&(e.checked=!0),t}onChange(t){let e=t.target;if(e&&e.name==="ocb-target"){let r=e.value;(r==="both"||r==="overlay"||r==="opencode")&&(this.mode=r,Q("target_mode",r))}}onClick(t){let e=t.target.closest("[data-act]");if(!e)return;let r=e.getAttribute("data-act");r==="close"?this.toggle(!1):r==="draw"?this.startDraw():r==="send"&&this.submit()}toggle(t){this.open=typeof t=="boolean"?t:!this.open,this.panel.classList.toggle("hidden",!this.open),this.fab.classList.toggle("active",this.open),this.open&&this.positionPanel()}positionPanel(){if(!this.open)return;let t=q();if(t.w<50||t.h<50)return;let e=this.fab.getBoundingClientRect(),r=12,a=Math.min(380,Math.max(200,t.w-16)),s=e.right-t.l,h;t.w<=520?h=8:h=Math.min(Math.max(8,s-a),t.w-a-8),h=Math.max(8,Math.min(h,Math.max(8,t.w-a-8))),this.panel.style.width=Math.round(a)+"px",this.panel.style.left=Math.round(t.l+h)+"px",this.panel.style.right="auto";let p=e.top-t.t,o=e.bottom-t.t,C=p-r-8,w=t.h-o-r-8,A=Math.round(t.h*.74);if(C>=Math.min(260,w)&&C>140){let E=window.innerHeight||t.t+t.h,l=Math.max(8,E-(t.t+p-r));this.panel.style.top="auto",this.panel.style.bottom=Math.round(l)+"px",this.panel.style.maxHeight=Math.round(Math.min(C,A))+"px"}else this.panel.style.bottom="auto",this.panel.style.top=Math.round(t.t+Math.max(8,o+r))+"px",this.panel.style.maxHeight=Math.round(Math.min(Math.max(120,w),A))+"px"}loadFabPos(){let t=K("fab_rel",null);if(!t||typeof t.x!="number"||typeof t.y!="number"){let e=K("fab_pos",null);e&&typeof e.left=="number"&&typeof e.top=="number"&&(t={x:e.left,y:e.top})}if(t&&typeof t.x=="number"&&typeof t.y=="number"&&isFinite(t.x)&&isFinite(t.y)){let e=q();this.fabRel={x:Math.min(Math.max(4,t.x),Math.max(4,e.w-56)),y:Math.min(Math.max(4,t.y),Math.max(4,e.h-56))}}}positionFab(){let t=q();if(t.w<50||t.h<50)return;let e,r;this.fabRel?(e=Math.min(Math.max(4,this.fabRel.x),Math.max(4,t.w-56)),r=Math.min(Math.max(4,this.fabRel.y),Math.max(4,t.h-56))):(e=Math.max(4,t.w-14-52),r=Math.max(4,t.h-64-52)),this.fab.style.left=Math.round(t.l+e)+"px",this.fab.style.top=Math.round(t.t+r)+"px",this.fab.style.right="auto",this.fab.style.bottom="auto"}initFabDrag(){let t=this.fab,e=0,r=0,a=0,s=0,h=!1,p=!1,o=null;t.addEventListener("pointerdown",w=>{if(w.pointerType==="mouse"&&w.button!==0)return;o=w.pointerId,e=w.clientX,r=w.clientY;let A=q(),E=t.getBoundingClientRect();a=E.left-A.l,s=E.top-A.t,this.fabRel={x:a,y:s},h=!0,p=!1,this.dragging=!0;try{t.setPointerCapture(o)}catch{}w.preventDefault(),w.stopPropagation()}),t.addEventListener("pointermove",w=>{if(!h||w.pointerId!==o)return;let A=w.clientX-e,E=w.clientY-r;if(!p&&Math.hypot(A,E)<8)return;p||(p=!0,t.classList.add("dragging"));let l=q(),f=Math.min(Math.max(4,a+A),Math.max(4,l.w-56)),P=Math.min(Math.max(4,s+E),Math.max(4,l.h-56));this.fabRel={x:f,y:P},t.style.left=Math.round(l.l+f)+"px",t.style.top=Math.round(l.t+P)+"px",t.style.right="auto",t.style.bottom="auto",w.preventDefault()});let C=w=>{if(!(!h||w.pointerId!==o)){h=!1,this.dragging=!1;try{t.releasePointerCapture(o)}catch{}t.classList.remove("dragging"),p?(this.fabRel&&Q("fab_rel",{x:Math.round(this.fabRel.x),y:Math.round(this.fabRel.y)}),this.open&&this.positionPanel()):this.toggle(),o=null,w.preventDefault()}};t.addEventListener("pointerup",C),t.addEventListener("pointercancel",C)}setStatus(t,e="info"){this.statusEl.textContent=t,this.statusEl.className="status"+(e==="info"?"":" "+e)}setResult(t){this.resultEl.textContent=t||"",this.resultEl.classList.toggle("empty",!t),this.resultEl.scrollTop=0}refreshControls(){let t=this.busy||this.capturing;this.sendBtn.disabled=t,this.drawBtn.disabled=t,this.refreshSel()}refreshSel(){this.rect?(this.selEl.textContent=`Area ${Math.round(this.rect.w)}×${Math.round(this.rect.h)}`,this.selEl.classList.add("has")):(this.selEl.textContent="No area selected",this.selEl.classList.remove("has")),this.selection&&this.selection.imageDataUrl?(this.previewEl.src=this.selection.imageDataUrl,this.previewEl.classList.remove("hidden")):(this.previewEl.removeAttribute("src"),this.previewEl.classList.add("hidden"))}startDraw(){if(this.drawLayer||this.busy||this.capturing)return;this.toggle(!1);let t=document.createElement("div");t.className="draw-layer",t.innerHTML=`
      <div class="draw-banner">Drag to select an area · <button class="linkbtn" data-dact="cancel" type="button">Cancel</button></div>
      <div class="draw-box" data-ref="box"><span class="draw-size" data-ref="dims"></span></div>`,this.shadow.appendChild(t),this.drawLayer=t;try{let l=q(),f=t.querySelector(".draw-banner");f&&(f.style.top=Math.round(l.t+14)+"px")}catch{}let e=t.querySelector('[data-ref="box"]'),r=t.querySelector('[data-ref="dims"]'),a=0,s=0,h=!1,p=null,o=(l,f)=>{let P=Math.min(a,l),B=Math.min(s,f),D=Math.abs(l-a),R=Math.abs(f-s),H=q();e.style.display="block",e.style.left=Math.round(H.l+P)+"px",e.style.top=Math.round(H.t+B)+"px",e.style.width=D+"px",e.style.height=R+"px",r.textContent=`${Math.round(D)} × ${Math.round(R)}`,r.classList.toggle("inside",B<34)},C=l=>{let f=l.target;if(!(f&&f.closest&&f.closest('[data-dact="cancel"]'))&&!(l.pointerType==="mouse"&&l.button!==0)&&!h){h=!0,p=l.pointerId,a=l.clientX,s=l.clientY;try{t.setPointerCapture(l.pointerId)}catch{}o(a,s),l.preventDefault(),l.stopPropagation()}},w=l=>{!h||l.pointerId!==p||(o(l.clientX,l.clientY),l.preventDefault(),l.stopPropagation())},A=l=>{if(!h||l.pointerId!==p)return;h=!1,p=null;try{t.releasePointerCapture(l.pointerId)}catch{}let f=Math.min(a,l.clientX),P=Math.min(s,l.clientY),B=Math.abs(l.clientX-a),D=Math.abs(l.clientY-s);if(B>8&&D>8){let R=q();this.rect=bt({x:f+R.l,y:P+R.t,w:B,h:D}),this.selection=null,this.endDraw(),this.captureCurrent()}else this.endDraw();l.preventDefault(),l.stopPropagation()},E=l=>{let f=l.target;f&&f.closest&&f.closest('[data-dact="cancel"]')&&(l.preventDefault(),l.stopPropagation(),this.endDraw())};t.addEventListener("pointerdown",C),t.addEventListener("pointermove",w),t.addEventListener("pointerup",A),t.addEventListener("pointercancel",A),t.addEventListener("click",E)}endDraw(){this.drawLayer&&(this.drawLayer.remove(),this.drawLayer=null),this.toggle(!0),this.refreshSel(),this.rect&&this.setStatus("Area selected. Type a command and hit Send.","ok")}async captureCurrent(){if(!this.rect)return;let t=++this.captureToken;this.capturing=!0,this.setStatus("Capturing area…","info"),this.refreshControls();try{let e=await Z(this.rect);if(t!==this.captureToken)return;this.selection=e,this.captureNote(e)}catch(e){t===this.captureToken&&this.setStatus("Could not capture the area: "+(e instanceof Error?e.message:String(e)),"err")}finally{t===this.captureToken&&(this.capturing=!1,this.refreshControls())}}captureNote(t){t.imageDataUrl?this.setStatus("Area selected. Type a command and hit Send.","ok"):t.text?this.setStatus("Area selected (text only — screenshot unavailable). Type a command and hit Send.","ok"):this.setStatus("Area selected, but no text or screenshot could be read here. Try another area.","err")}async submit(){if(this.busy||this.capturing)return;let t=(this.promptEl.value||"").trim();if(!t){this.setStatus("Type a command or question first.","err");return}this.busy=!0,this.refreshControls(),this.setResult("");try{let e=this.selection;if(!e&&this.rect&&(this.setStatus("Capturing area…","info"),e=await Z(this.rect),this.selection=e,this.refreshSel()),!e){this.setStatus("Capturing page…","info");let a=q();e=await Z({x:a.l,y:a.t,w:a.w,h:a.h})}if(!e.text&&!e.imageDataUrl){this.setStatus("Could not read anything in the selected area. Draw over some content.","err");return}this.setStatus(this.mode==="opencode"?"Sending to OpenCode…":"Asking OpenCode… (waiting for the reply)","info");let r=await gt({prompt:t,mode:this.mode,page:{url:location.href,title:document.title},selection:e});if(!r.ok){this.setStatus("Request failed.","err");return}this.mode==="opencode"?(this.setStatus("Sent to OpenCode. Check your OpenCode session for the answer.","ok"),this.setResult("")):this.mode==="both"?(this.setStatus("Sent to OpenCode — reply:","ok"),this.setResult(r.text||"(No text reply)")):(this.setStatus("Reply:","ok"),this.setResult(r.text||"(No text reply)"))}catch(e){this.setStatus(e instanceof Error?e.message:String(e),"err")}finally{this.busy=!1,this.refreshControls()}}};function qt(){if(window.top===window.self&&!document.getElementById(ot))try{let n=new rt;n.mount(),globalThis.__OCB_ASSIST__={version:Et,overlay:n,captureSelection:Z,runAssist:gt,extractTextInRect:mt,listSessions:at}}catch(n){console.error("[ocb-assist] mount failed",n)}}qt();})();

