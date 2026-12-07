/* جیم‌ست — این فایل خودکار از src/app.js ساخته می‌شود؛ برای تغییر، src/app.js را ویرایش و npm run build:app را اجرا کنید. */
const app=document.getElementById("app"),toastEl=document.getElementById("toast"),WEEKDAYS=["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"],STATUS={pending:{label:"در انتظار",cls:"warn"},peer_pending:{label:"در انتظار قبول هم‌رشته",cls:"warn"},coach_pending:{label:"در انتظار مربی",cls:"warn"},approved:{label:"تأییدشده",cls:"ok"},rejected:{label:"ردشده",cls:"bad"},cancelled:{label:"لغوشده",cls:"soft"},expired:{label:"منقضی",cls:"soft"}},ROLE_LABEL={manager:"مدیر باشگاه",coach:"مربی",athlete:"ورزشکار"},state={me:null,tab:"login",forgot:null,reg:{role:"athlete"},sub:null,classId:null,planAthlete:null,planKind:"training",justRegisteredManager:!1,justRegisteredCoach:!1,chatRequest:null,swapTargetClass:null,swapSent:null,deepLink:null,payResult:null},esc=e=>String(e??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t]),$=e=>document.querySelector(e),$$=e=>Array.from(document.querySelectorAll(e));async function API(e,t={}){const s=await fetch("/api"+e,{method:t.method||"GET",headers:t.body?{"content-type":"application/json"}:{},body:t.body?JSON.stringify(t.body):void 0,credentials:"same-origin"});let n={};try{n=await s.json()}catch{}if(!s.ok){const a=new Error(n.error||`خطا در ارتباط با سرور (کد ${s.status})`);throw a.status=s.status,a}return n}function enDigits(e){return String(e??"").replace(/[۰-۹]/g,t=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(t))).replace(/[٠-٩]/g,t=>String("٠١٢٣٤٥٦٧٨٩".indexOf(t))).replace(/[^\d]/g,"")}function toast(e,t="ok"){toastEl.textContent=e,toastEl.className="toast show "+t,clearTimeout(toast._t),toast._t=setTimeout(()=>{toastEl.className="toast"},3600)}function fmtDate(e){if(!e)return"";try{return new Date(String(e).replace(" ","T")+"Z").toLocaleString("fa-IR",{dateStyle:"short",timeStyle:"short"})}catch{return e}}function classSchedules(e){const t=Array.isArray(e.schedules)&&e.schedules.length?e.schedules:[{weekday:e.weekday,time:e.time,end_time:e.end_time}],s=new Map;for(const n of t){const a=String(n.time||""),o=String(n.end_time||""),l=`${a}|${o}`;s.has(l)||s.set(l,{time:a,end:o,days:[]}),s.get(l).days.push(WEEKDAYS[Number(n.weekday)]||"")}return[...s.values()].map(n=>`${n.days.join("، ")} ساعت ${n.time}${n.end?" تا "+n.end:""}`).join(" · ")}const J_MONTHS=["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"],faNum=e=>String(e??"").replace(/\d/g,t=>"۰۱۲۳۴۵۶۷۸۹"[Number(t)]),money=e=>`${faNum(Number(e||0).toLocaleString("en-US"))} تومان`,jdiv=(e,t)=>~~(e/t),jmod=(e,t)=>e-~~(e/t)*t;function jalCal(e,t){const s=[-61,9,38,199,426,686,756,818,1111,1181,1210,1635,2060,2097,2192,2262,2324,2394,2456,3178],n=s.length,a=e+621;let o=-14,l=s[0],r=0,u=0;if(e<l||e>=s[n-1])return{leap:0,gy:a,march:20};for(let k=1;k<n&&(r=s[k],u=r-l,!(e<r));k+=1)o=o+jdiv(u,33)*8+jdiv(jmod(u,33),4),l=r;let m=e-l;o=o+jdiv(m,33)*8+jdiv(jmod(m,33)+3,4),jmod(u,33)===4&&u-m===4&&(o+=1);const h=jdiv(a,4)-jdiv((jdiv(a,100)+1)*3,4)-150,f=20+o-h;let b=0;return t||(u-m<6&&(m=m-u+jdiv(u+4,33)*33),b=jmod(jmod(m+1,33)-1,4),b===-1&&(b=4)),{leap:b,gy:a,march:f}}function g2d(e,t,s){let n=jdiv((e+jdiv(t-8,6)+100100)*1461,4)+jdiv(153*jmod(t+9,12)+2,5)+s-34840408;return n=n-jdiv(jdiv(e+100100+jdiv(t-8,6),100)*3,4)+752,n}function d2g(e){let t=4*e+139361631;t=t+jdiv(jdiv(4*e+183187720,146097)*3,4)*4-3908;const s=jdiv(jmod(t,1461),4)*5+308,n=jdiv(jmod(s,153),5)+1,a=jmod(jdiv(s,153),12)+1;return{gy:jdiv(t,1461)-100100+jdiv(8-a,6),gm:a,gd:n}}function j2d(e,t,s){const n=jalCal(e,!0);return g2d(n.gy,3,n.march)+(t-1)*31-jdiv(t,7)*(t-7)+s-1}function d2j(e){const t=d2g(e).gy;let s=t-621;const n=jalCal(s,!1),a=g2d(t,3,n.march);let o=e-a,l,r;if(o>=0){if(o<=185)return l=1+jdiv(o,31),r=jmod(o,31)+1,{jy:s,jm:l,jd:r};o-=186}else s-=1,o+=179,n.leap===1&&(o+=1);return l=7+jdiv(o,30),r=jmod(o,30)+1,{jy:s,jm:l,jd:r}}function isoToJalali(e){const t=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(e||""));return t?d2j(g2d(Number(t[1]),Number(t[2]),Number(t[3]))):null}function jalaliToIso(e,t,s){const{gy:n,gm:a,gd:o}=d2g(j2d(e,t,s));return`${n}-${String(a).padStart(2,"0")}-${String(o).padStart(2,"0")}`}function jalaliMonthLength(e,t){return t<=6?31:t<=11||jalCal(e,!1).leap===0?30:29}function jalaliLabel(e){const t=isoToJalali(e);return t?`${faNum(t.jd)} ${J_MONTHS[t.jm-1]} ${faNum(t.jy)}`:""}function todayIso(){const e=new Date;return`${e.getFullYear()}-${String(e.getMonth()+1).padStart(2,"0")}-${String(e.getDate()).padStart(2,"0")}`}function faDate(e){try{return new Date(e+"T12:00:00Z").toLocaleDateString("fa-IR",{month:"long",day:"numeric"})}catch{return e}}function faFullDate(e){try{return new Date(e+"T12:00:00Z").toLocaleDateString("fa-IR",{year:"numeric",month:"long",day:"numeric"})}catch{return e}}function datesLine(e,t=8){const s=Array.isArray(e.sessionDates)?e.sessionDates:[],n=s.slice(0,t).map(faDate),a=s.length-n.length;return n.join(' <span class="sep">·</span> ')+(a>0?` <span class="more">+${a} جلسهٔ دیگر</span>`:"")}function faWeekday(e){try{const t=(new Date(e+"T12:00:00Z").getUTCDay()+1)%7;return WEEKDAYS[t]||""}catch{return""}}function tile(e,t,s,n){return`<button type="button" class="stat" ${n.goto?`data-goto="${n.goto}"`:`data-scroll="${n.scroll}"`}>
    <span class="ic">${e}</span>
    <div><b>${t}</b><small>${s}</small></div>
    <span class="chev">‹</span>
  </button>`}function subHead(e,t=""){return`<div class="sub-head">
    <button type="button" class="btn ghost small" data-back>بازگشت به پنل</button>
    <div class="sub-title">
      <h2 class="page-title">${esc(e)}</h2>
      ${t?`<span class="hint">${esc(t)}</span>`:""}
    </div>
  </div>`}function navSnapshot(){return{sub:state.sub,classId:state.classId,planAthlete:state.planAthlete,planKind:state.planKind,chatRequest:state.chatRequest,swapTargetClass:state.swapTargetClass,swapSent:state.swapSent}}function applyNav(e){const t=e&&typeof e=="object"?e:{};state.sub=t.sub||null,state.classId=t.classId??null,state.planAthlete=t.planAthlete??null,state.planKind=t.planKind==="nutrition"?"nutrition":"training",state.chatRequest=t.chatRequest??null,state.swapTargetClass=t.swapTargetClass??null,state.swapSent=t.swapSent??null}function goTo(e){Object.assign(state,e),history.pushState(navSnapshot(),""),state.me?renderDashboard():renderAuth()}function goBack(){if(history.state&&typeof history.state=="object"&&"sub"in history.state){history.back();return}state.sub=null,state.classId=null,state.planAthlete=null,history.replaceState(navSnapshot(),""),renderDashboard()}let skipPop=!1;window.addEventListener("popstate",e=>{if(skipPop){skipPop=!1;return}const t=e.state&&typeof e.state=="object"?e.state:{sub:null},s=document.getElementById("profileSheet");if(s&&!s.hidden&&!t.sheet){s.hidden=!0,document.body.classList.remove("sheet-open");return}if(!state.me){renderAuth();return}applyNav(t),renderDashboard()});function bindNav(e){e.querySelectorAll("[data-back]").forEach(t=>{t.onclick=()=>goBack()}),e.querySelectorAll("[data-goto]").forEach(t=>{t.onclick=()=>goTo({sub:t.dataset.goto})}),e.querySelectorAll("[data-goto-class]").forEach(t=>{t.onclick=()=>goTo({classId:Number(t.dataset.class),sub:t.dataset.gotoClass})}),e.querySelectorAll("[data-class-pick]").forEach(t=>{t.onclick=()=>goTo({classId:Number(t.dataset.classPick)})}),e.querySelectorAll("[data-plan]").forEach(t=>{t.onclick=()=>goTo({planAthlete:Number(t.dataset.plan),planKind:t.dataset.planKind==="nutrition"?"nutrition":"training",sub:"coach-plan"})}),e.querySelectorAll("[data-scroll]").forEach(t=>{t.onclick=()=>{const s=document.querySelector(t.dataset.scroll);s&&s.scrollIntoView({behavior:"smooth",block:"start"})}})}function sessionsBox(e){const t=Number(e.sessions)||0,s=e.remainingSessions==null?t:Number(e.remainingSessions),n=Array.isArray(e.sessionDates)?e.sessionDates:[];return`<div class="sessions">
    <div class="sessions-head"><b>${s}</b> جلسهٔ باقی‌مانده از ${t} جلسه</div>
    ${n.length?`<div class="session-dates">${datesLine(e)}</div>`:'<div class="session-dates">جلسه‌ای برای آینده باقی نمانده است.</div>'}
  </div>`}const APP_VERSION="۱.۲۱";function shell(e){const t=state.me.user,s=state.me.gym,n=(t.name||"؟").trim().charAt(0);return`
  <header class="topbar">
    <div class="logo-row"><span class="logo-sm">🏋️</span><b>جیم‌ست</b></div>
    <div class="top-actions">
      <button class="bell" id="bellBtn" type="button" aria-label="اعلان‌ها">🔔<span class="bell-dot" id="bellDot" hidden></span></button>
      <button class="avatar-btn" id="profileBtn" aria-label="پروفایل و حساب من">${esc(n)}</button>
    </div>
  </header>
  <main class="wrap">${e}</main>

  <div class="sheet-backdrop" id="profileSheet" hidden>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="پروفایل من">
      <div class="sheet-head">
        <div class="avatar-lg">${esc(n)}</div>
        <div class="sheet-id">
          <b>${esc(t.name)}</b>
          <span class="badge soft">${ROLE_LABEL[t.role]}</span>
        </div>
        <button class="sheet-x" id="profileClose" aria-label="بستن">✕</button>
      </div>

      <div class="kv">
        <div class="kv-row"><span>شماره موبایل</span><b dir="ltr">${faNum(esc(t.phone))}</b></div>
        <div class="kv-row"><span>باشگاه</span><b>${esc(s.name)}</b></div>
        <div class="kv-row"><span>کد باشگاه</span><b>${esc(s.code)}</b></div>
        ${s.phone?`<div class="kv-row"><span>تلفن باشگاه</span><b dir="ltr">${faNum(esc(s.phone))}</b></div>`:""}
        ${s.mobile?`<div class="kv-row"><span>موبایل باشگاه</span><b dir="ltr">${faNum(esc(s.mobile))}</b></div>`:""}
        <div class="kv-row"><span>نقش</span><b>${ROLE_LABEL[t.role]}</b></div>
      </div>

      <button class="sheet-item" id="aboutBtn" aria-expanded="false">
        <span>درباره ما</span><span class="chev">›</span>
      </button>
      <div class="about-box" id="aboutBox" hidden>
        <b>جیم‌ست</b>
        <p>مدیریت یکپارچهٔ باشگاه، مربی و ورزشکار</p>
        <div class="about-ver">نسخهٔ ${APP_VERSION}</div>
      </div>

      <button class="btn ghost sheet-logout" id="logoutBtn">خروج از حساب</button>
    </div>
  </div>`}function bindShell(){const e=$("#profileSheet"),t=$("#aboutBox"),s=$("#aboutBtn"),n=()=>{e.hidden=!1,document.body.classList.add("sheet-open"),history.pushState({...navSnapshot(),sheet:!0},"")},a=()=>{e.hidden=!0,document.body.classList.remove("sheet-open"),history.state&&history.state.sheet&&(skipPop=!0,history.back())};$("#profileBtn").onclick=n,$("#profileClose").onclick=a,e.onclick=r=>{r.target===e&&a()},s.onclick=()=>{const r=t.hidden;t.hidden=!r,s.classList.toggle("open",r),s.setAttribute("aria-expanded",String(r))};const o=$("#logoutBtn");o&&(o.onclick=async()=>{try{await API("/auth/logout",{method:"POST"})}catch{}state.me=null,state.sub=null,state.classId=null,state.planAthlete=null,state.tab="login",a(),history.replaceState({sub:null},""),renderAuth()});const l=$("#bellBtn");l&&(l.onclick=()=>goTo({sub:"notifications"})),refreshBell(),bindNav(app),bindReceiptViewer(),history.replaceState(navSnapshot(),"")}function bindReceiptViewer(){bindReceiptViewer.done||(bindReceiptViewer.done=!0,document.addEventListener("click",async e=>{const t=e.target.closest("[data-receipt-open]");if(!t)return;e.preventDefault();const s=t.dataset.receiptOpen;try{const n=await fetch(`/api/payments/receipts/${encodeURIComponent(s)}`,{credentials:"same-origin",cache:"no-store"});if(!n.ok)throw new Error("رسید باز نشد؛ دوباره تلاش کنید");const a=URL.createObjectURL(await n.blob());if(!window.open(a,"_blank")){window.location.href=a;return}setTimeout(()=>URL.revokeObjectURL(a),12e4)}catch(n){toast(n.message,"err")}}))}let bellTimer=null;const BELL_INTERVAL=12e4;async function refreshBell(){if(clearTimeout(bellTimer),!state.me||document.hidden){bellTimer=setTimeout(refreshBell,BELL_INTERVAL);return}try{const e=await API("/notifications"),t=$("#bellDot");t&&(t.hidden=!e.unread,t.textContent=e.unread>9?"۹+":faNum(e.unread))}catch{}bellTimer=setTimeout(refreshBell,BELL_INTERVAL)}document.addEventListener("visibilitychange",()=>{!document.hidden&&state.me&&refreshBell()});function renderAuth(){app.innerHTML=`
  <div class="auth">
    <div class="brand">
      <div class="logo">🏋️</div>
      <h1>جیم‌ست</h1>
      <p>مدیریت یکپارچهٔ باشگاه، مربی و ورزشکار</p>
    </div>

    <div class="card">
      ${state.forgot?"":`<div class="seg">
        <button data-tab="login" class="${state.tab==="login"?"on":""}">ورود</button>
        <button data-tab="register" class="${state.tab==="register"?"on":""}">ثبت‌نام</button>
      </div>`}
      ${state.deepLink?'<div class="hint block">از لینک یک درخواست تبادل جلسه وارد شده‌اید؛ بعد از ورود مستقیم به همان درخواست می‌روید.</div>':""}
      ${state.forgot?forgotForm():state.tab==="login"?loginForm():registerForm()}
    </div>
  </div>`,$$("[data-tab]").forEach(e=>{e.onclick=()=>{state.tab=e.dataset.tab,state.forgot=null,renderAuth()}}),state.forgot?bindForgot():state.tab==="login"?bindLogin():bindRegister()}const REG_RULES={fName:e=>String(e).trim().length>=2?"":"نام را کامل بنویسید (حداقل ۲ نویسه)",fGymName:e=>String(e).trim().length>=2?"":"نام باشگاه را بنویسید",fAddress:e=>String(e).trim().length>=3?"":"آدرس باشگاه را کامل‌تر بنویسید",fGymPhone:e=>{const t=enDigits(e);return t?/^\d{8,13}$/.test(t)?"":"تلفن باشگاه باید ۸ تا ۱۳ رقم باشد":""},fGymMobile:e=>{const t=enDigits(e);return t?/^09\d{9}$/.test(t)?"":"موبایل باشگاه باید با ۰۹ شروع شود و ۱۱ رقم باشد":""},fCode:e=>/^[A-Za-z0-9]{3,20}$/.test(String(e).trim())?"":"نام اختصاری باید ۳ تا ۲۰ نویسهٔ انگلیسی یا عدد باشد",fPhone:e=>/^09\d{9}$/.test(enDigits(e))?"":"شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد",fPass:e=>/^\d{4}$/.test(enDigits(e))?"":"رمز باید دقیقاً ۴ رقم باشد"};function bindRegisterValidation(e){if(!e)return;const t=n=>{let a=n.parentElement.querySelector(".field-err");return a||(a=document.createElement("div"),a.className="field-err",a.hidden=!0,n.parentElement.appendChild(a)),a},s=n=>{const a=REG_RULES[n.id];if(!a)return!0;const o=a(n.value),l=t(n);return l.textContent=o,l.hidden=!o,n.classList.toggle("bad",!!o),n.setAttribute("aria-invalid",o?"true":"false"),!o};e.querySelectorAll("input").forEach(n=>{n.addEventListener("blur",()=>s(n)),n.addEventListener("input",()=>{n.classList.contains("bad")&&s(n)})}),e._validateAll=()=>{const a=Array.from(e.querySelectorAll("input")).filter(o=>!s(o))[0];return a&&a.focus(),!a}}function phonePassFields(){return`
    <div class="field">
      <label for="fPhone">شماره موبایل</label>
      <input id="fPhone" inputmode="numeric" autocomplete="tel" placeholder="09121234567" required>
    </div>
    <div class="field">
      <label for="fPass">رمز ۴ رقمی</label>
      <input id="fPass" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>`}function loginForm(){return`
  <form class="form" id="loginForm">
    <div class="field">
      <label for="loginPhone">شماره موبایل</label>
      <input id="loginPhone" inputmode="numeric" autocomplete="tel" placeholder="09xxxxxxxxx" required>
    </div>
    <div class="field">
      <label for="loginPass">رمز ۴ رقمی</label>
      <input id="loginPass" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>
    <button class="btn" type="submit">ورود به حساب</button>
    <button class="linkbtn" type="button" id="forgotBtn">رمز را فراموش کرده‌ام</button>
  </form>`}function bindLogin(){const e=$("#loginForm"),t=$("#forgotBtn");t&&(t.onclick=()=>{state.forgot={step:"phone",phone:enDigits($("#loginPhone").value)},renderAuth()}),e.onsubmit=async s=>{s.preventDefault();const n=e.querySelector("button[type=submit]");n.disabled=!0;try{const a=await API("/auth/login",{method:"POST",body:{phone:enDigits($("#loginPhone").value),password:enDigits($("#loginPass").value)}});state.me=a,toast("خوش آمدید "+a.user.name),consumePayResult(),consumeDeepLink()||await renderDashboard()}catch(a){toast(a.message,"err"),n.disabled=!1}}}function forgotForm(){const e=state.forgot;return e.step==="phone"?`
  <form class="form" id="forgotForm">
    <div class="forgot-head">
      <b>فراموشی رمز</b>
      <span class="sub">شمارهٔ موبایلی که با آن ثبت‌نام کرده‌اید را وارد کنید؛ کد ۴ رقمی برایتان پیامک می‌شود.</span>
    </div>
    <div class="field">
      <label for="fpPhone">شماره موبایل</label>
      <input id="fpPhone" inputmode="numeric" autocomplete="tel" placeholder="09xxxxxxxxx" value="${esc(e.phone||"")}" required>
    </div>
    <button class="btn" type="submit">دریافت کد تأیید</button>
    <button class="linkbtn" type="button" id="fpBack">بازگشت به ورود</button>
  </form>`:e.step==="code"?`
  <form class="form" id="forgotForm">
    <div class="forgot-head">
      <b>کد تأیید</b>
      <span class="sub">کد ۴ رقمی فرستاده‌شده به <span dir="ltr">${esc(e.phone)}</span> را وارد کنید.</span>
    </div>
    ${e.sandbox&&e.code?`<div class="hint block">کد تأیید شما <b dir="ltr">${esc(e.code)}</b> است.</div>`:""}
    <div class="field">
      <label for="fpCode">کد ۴ رقمی</label>
      <input id="fpCode" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="4" placeholder="••••" required>
    </div>
    <button class="btn" type="submit">تأیید کد</button>
    <div class="forgot-foot">
      <button class="linkbtn" type="button" id="fpResend">ارسال دوبارهٔ کد</button>
      <button class="linkbtn" type="button" id="fpBack">تغییر شماره</button>
    </div>
  </form>`:`
  <form class="form" id="forgotForm">
    <div class="forgot-head">
      <b>رمز جدید</b>
      <span class="sub">یک رمز ۴ رقمی تازه برای حسابتان انتخاب کنید؛ بعد از ذخیره با همان وارد می‌شوید.</span>
    </div>
    <div class="field">
      <label for="fpPass">رمز جدید</label>
      <input id="fpPass" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>
    <div class="field">
      <label for="fpPass2">تکرار رمز جدید</label>
      <input id="fpPass2" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>
    <button class="btn" type="submit">ذخیرهٔ رمز جدید</button>
    <button class="linkbtn" type="button" id="fpBack">بازگشت به ورود</button>
  </form>`}function bindForgot(){const e=$("#forgotForm"),t=$("#fpBack");t&&(t.onclick=()=>{state.forgot=null,state.tab="login",renderAuth()});const s=$("#fpResend");s&&(s.onclick=async()=>{s.disabled=!0;try{const n=await API("/auth/forgot-password",{method:"POST",body:{phone:state.forgot.phone}});state.forgot={step:"code",phone:state.forgot.phone,sandbox:n.sandbox,code:n.code||""},toast("کد تازه فرستاده شد"),renderAuth()}catch(n){toast(n.message,"err"),s.disabled=!1}}),e.onsubmit=async n=>{n.preventDefault();const a=e.querySelector("button[type=submit]"),o=state.forgot.step;a.disabled=!0;try{if(o==="phone"){const u=enDigits($("#fpPhone").value);if(!/^09\d{9}$/.test(u)){toast("شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد","err"),a.disabled=!1;return}const m=await API("/auth/forgot-password",{method:"POST",body:{phone:u}});state.forgot={step:"code",phone:u,sandbox:m.sandbox,code:m.code||""},toast("کد تأیید فرستاده شد"),renderAuth();return}if(o==="code"){const u=enDigits($("#fpCode").value);if(u.length!==4){toast("کد ۴ رقمی را کامل وارد کنید","err"),a.disabled=!1;return}const m=await API("/auth/verify-code",{method:"POST",body:{phone:state.forgot.phone,code:u}});state.forgot={step:"new",phone:state.forgot.phone,resetToken:m.resetToken},renderAuth();return}const l=enDigits($("#fpPass").value),r=enDigits($("#fpPass2").value);if(!/^\d{4}$/.test(l)){toast("رمز باید دقیقاً ۴ رقم باشد","err"),a.disabled=!1;return}if(l!==r){toast("دو رمزی که وارد کردید یکسان نیستند","err"),a.disabled=!1;return}await API("/auth/reset-password",{method:"POST",body:{resetToken:state.forgot.resetToken,password:l}}),state.forgot=null,state.tab="login",renderAuth(),toast("رمز شما تغییر کرد؛ با رمز جدید وارد شوید")}catch(l){toast(l.message,"err"),a.disabled=!1}}}function registerForm(){const e=state.reg.role||"athlete";return`
  <div class="roles">
    ${[["athlete","ورزشکار"],["coach","مربی"],["manager","مدیر باشگاه"]].map(([t,s])=>`<button type="button" data-role="${t}" class="${e===t?"on":""}">${s}</button>`).join("")}
  </div>
  <form class="form" id="regForm">
    ${e==="manager"?managerFields():e==="coach"?coachFields():athleteFields()}
    <button class="btn" type="submit" id="regSubmit">ساخت حساب</button>
    <div class="hint" id="regHint"></div>
  </form>`}function managerFields(){return`
    <div class="field"><label for="fName">نام و نام خانوادگی مدیر</label>
      <input id="fName" required placeholder="مثلاً علی رضایی"></div>
    <div class="field"><label for="fGymName">نام باشگاه</label>
      <input id="fGymName" required placeholder="باشگاه جیم‌فیت"></div>
    <div class="field"><label for="fAddress">آدرس باشگاه</label>
      <input id="fAddress" required placeholder="شهر، خیابان، پلاک"></div>
    <div class="field"><label for="fGymPhone">تلفن ثابت باشگاه (اختیاری)</label>
      <input id="fGymPhone" inputmode="tel" placeholder="02188887777">
      <div class="hint">اختیاری است؛ در پنل مربی و ورزشکار نمایش داده می‌شود.</div></div>
    <div class="field"><label for="fGymMobile">موبایل باشگاه (اختیاری)</label>
      <input id="fGymMobile" inputmode="tel" placeholder="09121234567">
      <div class="hint">اختیاری است؛ در پنل مربی و ورزشکار نمایش داده می‌شود.</div></div>
    <div class="field"><label for="fCode">نام اختصاری باشگاه (یکتا)</label>
      <input id="fCode" required placeholder="GYMFIT" autocapitalize="characters" style="direction:ltr;text-align:left">
      <div class="hint">مربی‌ها و ورزشکارها با همین کد باشگاه شما را پیدا می‌کنند. به حروف بزرگ/کوچک و فاصله حساس نیست.</div>
    </div>
    ${phonePassFields()}`}function gymSearchBlock(){return`
    <div class="field">
      <span class="lbl">انتخاب باشگاه</span>
      <input id="gymSearch" placeholder="نام اختصاری باشگاه را بنویسید… (مثلاً GYMFIT)" autocomplete="off" style="direction:ltr;text-align:left">
      <div class="results" id="gymResults"></div>
      <div id="gymChosen" hidden></div>
      <div class="hint">فقط باشگاه‌هایی نمایش داده می‌شوند که نام اختصاری‌شان با عبارت شما مطابقت دارد.</div>
    </div>`}function coachFields(){return`
    <div class="field"><label for="fName">نام و نام خانوادگی مربی</label>
      <input id="fName" required placeholder="مثلاً سارا محمدی"></div>
    ${phonePassFields()}
    ${gymSearchBlock()}
    <div class="field">
      <span class="lbl">رشته‌های ورزشی که تدریس می‌کنید (چندتایی)</span>
      <div class="sports" id="sportChips"></div>
      <div class="hint" id="sportChipsHint">ابتدا نام اختصاری باشگاه را انتخاب کنید تا رشته‌های تعریف‌شدهٔ همان باشگاه نمایش داده شود.</div>
    </div>`}function athleteFields(){return`
    <div class="field"><label for="fName">نام و نام خانوادگی ورزشکار</label>
      <input id="fName" required placeholder="مثلاً مهدی احمدی"></div>
    ${phonePassFields()}
    ${gymSearchBlock()}
    <div class="hint block">بعد از ساخت حساب، مستقیم به بخش «ثبت نام کلاس» می‌روید و مربی و کلاس را همان‌جا انتخاب می‌کنید.</div>`}function bindRegister(){const e=state.reg.role||"athlete";$$("[data-role]").forEach(s=>{s.onclick=()=>{state.reg={role:s.dataset.role},renderAuth()}}),e!=="manager"&&bindGymSearch(e==="athlete"?onGymPickedForAthlete:onGymPickedForCoach),e==="coach"&&($("#sportChips").onclick=s=>{const n=s.target.closest(".sport");if(!n)return;state.reg.sports=state.reg.sports||[];const a=n.dataset.sport;state.reg.sports=state.reg.sports.includes(a)?state.reg.sports.filter(o=>o!==a):[...state.reg.sports,a],n.classList.toggle("on")});const t=$("#regForm");bindRegisterValidation(t),t.onsubmit=async s=>{if(s.preventDefault(),t._validateAll&&!t._validateAll()){toast("فیلدهای مشخص‌شده را اصلاح کنید","err");return}const n=$("#regSubmit");n.disabled=!0;try{let a;if(e==="manager")a=await API("/auth/register-manager",{method:"POST",body:{name:$("#fName").value,gymName:$("#fGymName").value,address:$("#fAddress").value,gymPhone:enDigits($("#fGymPhone").value),gymMobile:enDigits($("#fGymMobile")?$("#fGymMobile").value:""),code:$("#fCode").value,phone:enDigits($("#fPhone").value),password:enDigits($("#fPass").value)}});else if(e==="coach"){if(!state.reg.gym)throw new Error("باشگاه خود را از لیست انتخاب کنید");if(!(state.reg.sports||[]).length)throw new Error("حداقل یک رشتهٔ ورزشی انتخاب کنید");a=await API("/auth/register-coach",{method:"POST",body:{name:$("#fName").value,phone:enDigits($("#fPhone").value),password:enDigits($("#fPass").value),gymCode:state.reg.gym.code,sports:state.reg.sports}})}else{if(!state.reg.gym)throw new Error("باشگاه خود را از لیست انتخاب کنید");a=await API("/auth/register-athlete",{method:"POST",body:{name:$("#fName").value,phone:enDigits($("#fPhone").value),password:enDigits($("#fPass").value),gymCode:state.reg.gym.code}})}state.me=a,state.justRegisteredManager=e==="manager",state.justRegisteredCoach=e==="coach",toast(e==="manager"?"حساب مدیر ساخته شد؛ برای شروع رشته‌های ورزشی را تعریف کنید":e==="coach"?"حساب مربی ساخته شد؛ برای شروع اولین کلاس خود را بسازید":"حساب ساخته شد؛ حالا کلاس خود را انتخاب کنید"),e==="athlete"&&(state.sub="athlete-enroll",state.classId=null),await renderDashboard()}catch(a){toast(a.message,"err"),n.disabled=!1}}}function bindGymSearch(e){const t=$("#gymSearch"),s=$("#gymResults"),n=$("#gymChosen");if(!t)return;let a=[],o=null,l=0;const r=m=>{a=m,s.innerHTML=m.length?m.map((h,f)=>`<button type="button" class="result" data-i="${f}"><b>${esc(h.code)}</b><span>${esc(h.name)}</span></button>`).join(""):'<div class="hint block">باشگاهی با این نام اختصاری پیدا نشد.</div>'},u=async()=>{const m=++l;try{const h=await API("/public/gyms?q="+encodeURIComponent(t.value.trim()));if(m!==l)return;r(h.gyms||[])}catch(h){if(m!==l)return;s.innerHTML=`<div class="hint block">${esc(h.message)}</div>`}};t.oninput=()=>{clearTimeout(o);const m=t.value.trim();if(m.length<2){l+=1,a=[],s.innerHTML=m?'<div class="hint block">حداقل دو نویسه از نام اختصاری باشگاه را بنویسید.</div>':"";return}o=setTimeout(u,200)},s.onclick=m=>{const h=m.target.closest(".result");if(!h)return;const f=a[Number(h.dataset.i)];f&&(state.reg.gym=f,t.value=`${f.code} — ${f.name}`,s.innerHTML="",n.hidden=!1,n.innerHTML=`<span class="chip">✓ ${esc(f.code)} — ${esc(f.name)}</span>`,e&&e(f))}}async function onGymPickedForCoach(e){const t=$("#sportChips"),s=$("#sportChipsHint");state.reg.sports=[],t.innerHTML='<div class="hint">در حال خواندن رشته‌های باشگاه از سرور…</div>';try{const n=await API(`/public/gyms/${e.id}/sports`);if(!n.sports.length){t.innerHTML="",s.textContent="مدیر این باشگاه هنوز رشتهٔ ورزشی تعریف نکرده است؛ بعد از تعریف می‌توانید ثبت‌نام کنید.";return}t.innerHTML=n.sports.map(a=>`<button type="button" class="sport" data-sport="${esc(a.name)}">${esc(a.name)}</button>`).join(""),s.textContent="فقط رشته‌هایی نمایش داده می‌شوند که مدیر همین باشگاه تعریف کرده است."}catch(n){t.innerHTML=`<div class="hint block">${esc(n.message)}</div>`}}async function onGymPickedForAthlete(e){const t=$("#coachOptions"),s=$("#classOptions");state.reg.coach=null,state.reg.klass=null,s.innerHTML='<div class="hint">ابتدا مربی را انتخاب کنید.</div>',t.innerHTML='<div class="hint">در حال خواندن مربیان از سرور…</div>';try{const n=await API(`/public/gyms/${e.id}/coaches`);if(!n.coaches.length){t.innerHTML='<div class="hint block">این باشگاه هنوز مربی‌ای ندارد.</div>';return}t.innerHTML=n.coaches.map(a=>`<button type="button" class="result" data-coach="${a.id}">
             <b style="direction:rtl">${esc(a.name)}</b>
             <span>${esc(a.sports||"بدون رشته")} · ${a.classes} کلاس</span>
           </button>`).join(""),t.onclick=a=>{const o=a.target.closest("[data-coach]");if(!o)return;t.querySelectorAll(".result").forEach(u=>u.classList.remove("selected")),o.classList.add("selected");const l=n.coaches.find(u=>String(u.id)===o.dataset.coach);state.reg.coach=l;const r=state.reg.gym;loadClasses(l,r)}}catch(n){t.innerHTML=`<div class="hint block">${esc(n.message)}</div>`}}async function loadClasses(e,t){const s=$("#classOptions");state.reg.klass=null,s.innerHTML='<div class="hint">در حال خواندن کلاس‌ها از سرور…</div>';try{const n=await API(`/public/coaches/${e.id}/classes`);if(!n.classes.length){s.innerHTML='<div class="hint block">این مربی هنوز کلاسی نساخته است.</div>';return}s.innerHTML=n.classes.map(a=>{const o=a.enrolled>=a.capacity;return`<button type="button" class="result" data-class="${a.id}" ${o?"disabled":""}>
          <b style="direction:rtl">${esc(a.name)}</b>
          <span>${classSchedules(a)} · ${a.enrolled}/${a.capacity} ورزشکار${o?" — ظرفیت پر":""}</span>
        </button>`}).join(""),s.onclick=a=>{const o=a.target.closest("[data-class]");!o||o.disabled||(s.querySelectorAll(".result").forEach(l=>l.classList.remove("selected")),o.classList.add("selected"),state.reg.klass=n.classes.find(l=>String(l.id)===o.dataset.class))}}catch(n){s.innerHTML=`<div class="hint block">${esc(n.message)}</div>`}}function classRow(e){return`
  <div class="row">
    <div class="row-main">
      <b>${esc(e.name)}</b>
      <span class="sub">${esc(e.sport)} · ${esc(classSchedules(e))}${e.coach_name?" · مربی: "+esc(e.coach_name):""}</span>
    </div>
    <div class="row-side">
      <span class="pill">${e.enrolled}/${e.capacity} ورزشکار</span>
      <span class="pill soft">${e.sessions} جلسه</span>
    </div>
  </div>`}function classPeriod(e){return!e.start_date&&!e.end_date?"":`${e.start_date?faFullDate(e.start_date):"—"} تا ${e.end_date?faFullDate(e.end_date):"—"}`}function coachClassRow(e){const t=classPeriod(e);return`
  <div class="row class-row">
    <div class="row-main">
      <b>${esc(e.name)}</b>
      <span class="sub">${esc(e.sport)} · ${esc(classSchedules(e))}</span>
      ${t?`<span class="sub">دوره: ${esc(t)}</span>`:""}
      ${sessionsBox(e)}
    </div>
    <div class="row-side">
      <span class="pill">${e.enrolled}/${e.capacity} ورزشکار</span>
      <div class="row-actions">
        <button class="btn ghost small" data-edit-class="${e.id}">ویرایش</button>
        <button class="btn danger small" data-del-class="${e.id}">حذف</button>
      </div>
    </div>
  </div>`}function pairsOf(e){let t=e?e.pairs:null;if(typeof t=="string"&&t.trim())try{t=JSON.parse(t)}catch{t=[]}const s=Array.isArray(t)?t:[],n=/^\d{4}-\d{2}-\d{2}$/,a=s.map(o=>({from:String(o&&o.from||""),to:String(o&&o.to||"")})).filter(o=>n.test(o.from)||n.test(o.to));return a.length?a:e&&e.from_session?[{from:e.from_session,to:e.to_session||""}]:[]}function swapRouteText(e){const t=pairsOf(e),s=e.peer_name?` — پذیرفته‌شده توسط <b>${esc(e.peer_name)}</b>`:"";if(t.length>1){const o=t.map(l=>`${faDate(l.from)} ↔ ${faDate(l.to)}`).join(" · ");return`<b>${faNum(t.length)} جلسه</b> از «${esc(e.from_class)}» را با <b>${faNum(t.length)} جلسه</b> از «${esc(e.to_class||"—")}» عوض می‌کند<div class="sub">${o}</div>${s}`}const n=t[0]&&t[0].from||e.from_session,a=t[0]&&t[0].to||e.to_session;return`جلسهٔ <b>${n?faDate(n):"—"}</b> از «${esc(e.from_class)}» را با جلسهٔ <b>${a?faDate(a):"—"}</b> از «${esc(e.to_class||"—")}» عوض می‌کند${s}`}const shareCache=new Map;function shareTextFor(e){const t=`${location.origin}/?r=athlete-${e.id}`,s=pairsOf(e);return`${e.type==="swap"?s.length>1?`درخواست تبادل ${faNum(s.length)} جلسه در جیم‌ست: ${s.map(a=>`${faDate(a.from)} از «${e.from_class}» ↔ ${faDate(a.to)} از «${e.to_class||"—"}»`).join(" ، ")}. هر ورزشکار کلاس مقصد که مایل باشد می‌تواند از همین لینک قبول کند.`:`درخواست تبادل جلسه در جیم‌ست: جلسهٔ ${s[0]&&s[0].from?faDate(s[0].from):"—"} از «${e.from_class}» را با جلسهٔ ${s[0]&&s[0].to?faDate(s[0].to):"—"} از «${e.to_class||"—"}» عوض می‌کنم. هر ورزشکار این کلاس که مایل باشد می‌تواند از همین لینک قبول کند.`:`درخواست «${e.from_class}» در جیم‌ست`}
${t}`}function shareRequest(e,t){const s=shareCache.get(Number(e))||"";if(!s)return;const n=s.split(`
`),a=n.pop();t==="wa"?window.open("https://wa.me/?text="+encodeURIComponent(s),"_blank"):t==="tg"?window.open("https://t.me/share/url?url="+encodeURIComponent(a)+"&text="+encodeURIComponent(n.join(`
`)),"_blank"):navigator.clipboard.writeText(a).then(()=>toast("لینک درخواست کپی شد")).catch(()=>toast("کپی نشد؛ لینک: "+a,"err"))}function requestRow(e,t){const s=state.me&&state.me.user?state.me.user:null,n=s?Number(s.id):0,a=STATUS[e.status]||STATUS.pending,o=s&&Number(e.athlete_id)===n,l=s&&e.peer_athlete_id&&Number(e.peer_athlete_id)===n,r=["pending","peer_pending","coach_pending"].includes(e.status),u=e.type==="swap"?swapRouteText(e):e.type==="transfer"?`جلسهٔ <b>${e.from_session?faDate(e.from_session):"—"}</b> از «${esc(e.from_class)}»
           به جلسهٔ <b>${e.to_session?faDate(e.to_session):"—"}</b> از «${esc(e.to_class||"—")}»`:`لغو ثبت‌نام در «${esc(e.from_class)}»`,m=e.type==="swap"?"تبادل جلسه":e.type==="transfer"?"جابجایی یک جلسه":"لغو";e.type==="swap"&&shareCache.set(Number(e.id),shareTextFor(e));const h=e.type==="swap"?pairsOf(e):[],f=e.type==="swap"&&e.canAccept&&e.status==="peer_pending"?`<div class="hint">${h.length>1?`با قبول شما، <b>${faNum(h.length)} جلسه</b> از کلاس شما (${h.map(p=>faDate(p.to)).join("، ")}) با <b>${faNum(h.length)} جلسه</b> از «${esc(e.from_class)}» (${h.map(p=>faDate(p.from)).join("، ")}) عوض می‌شود.`:`با قبول شما، جلسهٔ <b>${h[0]&&h[0].to?faDate(h[0].to):"—"}</b> از کلاس شما با جلسهٔ <b>${h[0]&&h[0].from?faDate(h[0].from):"—"}</b> از «${esc(e.from_class)}» عوض می‌شود.`}</div>
         <textarea class="note-input" data-peer-note="${e.id}" rows="2" placeholder="توضیح اختیاری برای هم‌رشته…"></textarea>
         <div class="actions wrap-actions">
           <button class="btn ok small" type="button" data-swap-accept="${e.id}">قبول تبادل</button>
         </div>`:"",b=t&&(e.status==="pending"||e.status==="coach_pending")?`<textarea class="note-input" data-note="${e.id}" rows="2" placeholder="توضیح اختیاری برای ورزشکار…"></textarea>
         <div class="actions wrap-actions">
           <button class="btn ok small" type="button" data-approve="${e.id}">تأیید</button>
           <button class="btn danger small" type="button" data-reject="${e.id}">رد</button>
         </div>`:"",k=[`<button type="button" class="btn ghost small" data-chat="${e.id}">گفت‌وگو${Number(e.message_count)?` (${faNum(e.message_count)})`:""}</button>`];o&&r&&k.push(`<button type="button" class="btn danger small" data-cancel-req="${e.id}">لغو درخواست</button>`);const i=e.status==="pending"||e.status==="peer_pending";return e.type==="swap"&&(o||l)&&i&&k.push(`<div class="share-row">
      <button type="button" class="btn ghost small" data-share="wa" data-share-id="${e.id}">واتساپ</button>
      <button type="button" class="btn ghost small" data-share="tg" data-share-id="${e.id}">تلگرام</button>
      <button type="button" class="btn ghost small" data-share="copy" data-share-id="${e.id}">کپی لینک</button>
    </div>`),`
  <div class="req${e.type==="swap"?" swap":""}">
    <div class="req-head">
      <b>${esc(e.athlete_name)}</b>
      <span class="badge ${a.cls}">${a.label}</span>
    </div>
    <div class="req-body">
      <span class="tag${e.type==="swap"?" swap":""}">${m}</span>
      <span>${u}</span>
    </div>
    <div class="meta">مربی: ${esc(e.coach_name)} · ${fmtDate(e.created_at)}${e.peer_decided_at?` · پذیرفته‌شده توسط ${esc(e.peer_name||"هم‌رشته")}: ${fmtDate(e.peer_decided_at)}`:""}</div>
    ${e.athlete_note?`<div class="note">توضیح ورزشکار: ${esc(e.athlete_note)}</div>`:""}
    ${e.peer_note?`<div class="note">توضیح هم‌رشته: ${esc(e.peer_note)}</div>`:""}
    ${e.note?`<div class="note">توضیح مربی: ${esc(e.note)}</div>`:""}
    ${e.status==="expired"?'<div class="note">جلسه گذشته و درخواست منقضی شد.</div>':""}
    ${f}
    ${b}
    <div class="actions wrap-actions">${k.join("")}</div>
  </div>`}function requestActions(e,t){bindRequestActions(e,t)}function bindRequestActions(e,t){e.querySelectorAll("[data-approve]").forEach(s=>{s.onclick=()=>decide(s.dataset.approve,"approve",t)}),e.querySelectorAll("[data-reject]").forEach(s=>{s.onclick=()=>decide(s.dataset.reject,"reject",t)}),e.querySelectorAll("[data-swap-accept]").forEach(s=>{s.onclick=()=>decideSwap(s.dataset.swapAccept,t)}),e.querySelectorAll("[data-cancel-req]").forEach(s=>{s.onclick=()=>cancelRequest(s.dataset.cancelReq,t)}),e.querySelectorAll("[data-chat]").forEach(s=>{s.onclick=()=>openChat(Number(s.dataset.chat))}),e.querySelectorAll("[data-share]").forEach(s=>{s.onclick=()=>shareRequest(s.dataset.shareId,s.dataset.share)})}async function decide(e,t,s){const n=document.querySelector(`[data-note="${e}"]`),a=n?n.value:"";try{await API(`/coach/requests/${e}/decision`,{method:"POST",body:{action:t,note:a}}),toast(t==="approve"?"درخواست تأیید شد":"درخواست رد شد"),await s()}catch(o){toast(o.message,"err")}}async function decideSwap(e,t){const s=document.querySelector(`[data-peer-note="${e}"]`);try{const n=await API(`/athlete/swap/${e}/decision`,{method:"POST",body:{action:"accept",note:s?s.value:""}});toast(n.status==="approved"?"تبادل جلسه نهایی شد":"قبول کردید؛ منتظر تأیید مربی است"),await t()}catch(n){toast(n.message,"err")}}async function cancelRequest(e,t){if(confirm("این درخواست لغو شود؟"))try{await API(`/athlete/requests/${e}/cancel`,{method:"POST"}),toast("درخواست لغو شد"),await t()}catch(s){toast(s.message,"err")}}function openChat(e){goTo({sub:"request-chat",chatRequest:Number(e)})}async function renderDashboard(){if(!state.me)return state.sub=null,renderAuth();try{if(state.sub==="notifications")return await renderNotifications();if(state.sub==="request-chat")return await renderRequestChat();const e=state.me.user.role;e==="manager"?await renderManager():e==="coach"?await renderCoach():await renderAthlete()}catch(e){if(e.status===401){state.me=null,renderAuth(),toast("نشست شما منقضی شد؛ دوباره وارد شوید","err");return}toast(e.message,"err")}}async function renderNotifications(){const e=await API("/notifications");if(app.innerHTML=shell(`
    ${subHead("اعلان‌ها",e.unread?`${faNum(e.unread)} اعلان خوانده‌نشده`:"همه خوانده شده")}
    <section class="panel">
      ${e.notifications.length?e.notifications.map(t=>`<div class="notif-item${t.read_at?"":" unread"}">
                  <b>${esc(t.title)}</b>
                  ${t.body?`<div class="meta">${esc(t.body)}</div>`:""}
                  <div class="meta">${fmtDate(t.created_at)}</div>
                </div>`).join(""):'<div class="hint block">اعلانی ندارید.</div>'}
    </section>`),bindShell(),e.unread)try{await API("/notifications/read",{method:"POST"})}catch{}refreshBell(),window.scrollTo({top:0})}async function renderRequestChat(){const e=Number(state.chatRequest),t=state.me.user;let s=null,n="";try{s=await API(`/requests/${e}/messages`)}catch(l){n=l.message}const a=n?`<section class="panel"><div class="hint block">${esc(n)}</div></section>`:`<section class="panel">
        <div class="chat-thread" id="chatThread">
          ${s.messages.length?s.messages.map(l=>`<div class="chat-msg${Number(l.sender_id)===Number(t.id)?" mine":""}">
                      <div class="chat-who">${esc(l.sender_name)} · ${esc(ROLE_LABEL[l.sender_role]||"")}</div>
                      <div class="chat-body">${esc(l.body)}</div>
                      <div class="chat-time">${fmtDate(l.created_at)}</div>
                    </div>`).join(""):'<div class="hint block">هنوز پیامی در این گفت‌وگو نیست.</div>'}
        </div>
        <form class="form" id="chatForm">
          <label>پیام تازه
            <textarea id="chatBody" rows="3" maxlength="600" placeholder="مثلاً: آن روز من هم کلاس دیگری دارم…"></textarea>
          </label>
          <button class="btn" type="submit" id="chatSend">ارسال پیام</button>
        </form>
      </section>`;app.innerHTML=shell(`${subHead("گفت‌وگوی درخواست",`درخواست شمارهٔ ${faNum(e)}`)}${a}`),bindShell();const o=$("#chatForm");o&&(o.onsubmit=async l=>{l.preventDefault();const r=$("#chatBody").value.trim();if(!r)return toast("متن پیام خالی است","err");const u=$("#chatSend");u.disabled=!0;try{await API(`/requests/${e}/messages`,{method:"POST",body:{body:r}}),await renderRequestChat()}catch(m){toast(m.message,"err"),u.disabled=!1}}),window.scrollTo({top:0})}function pendingEnrollmentRow(e,t){const s=t==="coach"?"مدیر باشگاه":"مربی",n=Number(e.fee)||0,a=Number(e.coach_approved)===1||Number(e.manager_approved)===1,o=Number(t==="coach"?e.coach_approved:e.manager_approved)===1,l=e.payment_status==="receipt"?'<span class="sub">رسید واریز فرستاده شده — با تأیید شما شهریه پرداخت‌شده ثبت می‌شود</span>':e.payment_status==="unpaid"?`<span class="sub">شهریه: ${money(n)} — ${a?"پرداخت شهریه برای ورزشکار فعال شد":"در انتظار تأیید و بعد پرداخت شهریه"}</span>`:"",r=n>0?a?"ثبت‌نام بعد از پرداخت شهریه تکمیل می‌شود":"با تأیید شما دکمهٔ پرداخت شهریه برای ورزشکار روشن می‌شود":`با تأیید شما یا ${s} تکمیل می‌شود`;return`
  <div class="row">
    <div class="row-main"><b>${esc(e.athlete_name)}</b>
      <span class="sub">${esc(e.class_name)}${e.coach_name?" · مربی: "+esc(e.coach_name):""}${e.athlete_phone?" · "+esc(e.athlete_phone):""}</span>
      ${l}
      <span class="sub">${r}</span>
    </div>
    <div class="row-side">
      ${e.receipt_id?`<a class="btn ghost small" href="/api/payments/receipts/${e.receipt_id}" target="_blank" rel="noopener" data-receipt-open="${e.receipt_id}">مشاهدهٔ رسید</a>`:""}
      ${o&&e.payment_status!=="receipt"?'<span class="pill soft">تأیید شده</span>':`<button class="btn ok small" type="button" data-approve-enroll="${e.id}">تأیید ثبت‌نام</button>`}
    </div>
  </div>`}function bindEnrollmentApprovals(e,t,s){e.querySelectorAll("[data-approve-enroll]").forEach(n=>{n.onclick=async()=>{n.disabled=!0;try{const a=await API(`/${t}/enrollments/${n.dataset.approveEnroll}/approve`,{method:"POST"});toast(a&&a.awaitingPayment?"تأیید شد؛ دکمهٔ پرداخت شهریه برای ورزشکار روشن شد":"ثبت‌نام تأیید شد"),await s()}catch(a){toast(a.message,"err"),n.disabled=!1}}})}function managerCoachRow(e){return`
  <div class="row">
    <div class="row-main"><b>${esc(e.name)}</b>
      <span class="sub">${esc(e.sports||"بدون رشته")} · ${esc(e.phone)}</span></div>
    <div class="row-side"><span class="pill">${e.classes} کلاس</span><span class="pill soft">${e.athletes} ورزشکار</span></div>
  </div>`}function managerSportRow(e){return`
  <div class="row">
    <div class="row-main"><b>${esc(e.name)}</b>
      <span class="sub">${e.used} کلاس در این رشته</span></div>
    <div class="row-side">
      <button class="btn danger small" data-del-sport="${e.id}">حذف</button>
    </div>
  </div>`}function payBadge(e,t){const s=String(t||"");return Number(e||0)===0?'<span class="badge soft">بدون شهریه</span>':s==="paid"?'<span class="badge ok">شهریه پرداخت‌شده</span>':s==="receipt"?'<span class="badge warn">رسید در انتظار تأیید</span>':'<span class="badge bad">در انتظار پرداخت شهریه</span>'}function classAthleteGroups(e){const t=new Map;for(const s of e){const n=String(s.class_id);t.has(n)||t.set(n,{name:s.class_name,coach:s.coach_name,rows:[]}),t.get(n).rows.push(s)}return[...t.values()]}function athleteGroupBlock(e,t){return`
  <div class="ath-group">
    <div class="ath-group-head">
      <div class="row-main"><b>${esc(e.name)}</b><span class="sub">${e.coach?"مربی: "+esc(e.coach):"بدون کلاس"}</span></div>
      <span class="pill soft">${e.rows.length} ورزشکار</span>
    </div>
    ${e.rows.map(t).join("")}
  </div>`}function managerAthleteRow(e){return`
  <div class="row">
    <div class="row-main"><b>${esc(e.athlete_name)}</b>
      <span class="sub" dir="ltr">${esc(e.athlete_phone)}</span></div>
    <div class="row-side">${payBadge(e.fee,e.payment_status)}</div>
  </div>`}function managerNoClassRow(e){return`
  <div class="row">
    <div class="row-main"><b>${esc(e.name)}</b>
      <span class="sub" dir="ltr">${esc(e.phone)}</span></div>
    <div class="row-side"><span class="badge soft">بدون ثبت‌نام در کلاس</span></div>
  </div>`}function managerAthletesBody(e){const t=e.classAthletes||[],s=new Set(t.map(o=>String(o.athlete_id))),n=classAthleteGroups(t).map(o=>athleteGroupBlock(o,managerAthleteRow)),a=(e.athletes||[]).filter(o=>!s.has(String(o.id)));return a.length&&n.push(athleteGroupBlock({name:"ورزشکاران بدون کلاس",coach:"",rows:a},managerNoClassRow)),n.length?`<div class="stack">${n.join("")}</div>`:'<div class="hint block">هنوز ورزشکاری در کلاس‌ها ثبت‌نام نکرده است.</div>'}function coachAthleteRow(e){return`
  <div class="athlete-item">
    <div class="row">
      <div class="row-main"><b>${esc(e.athlete_name)}</b></div>
      <div class="row-side">${payBadge(e.fee,e.payment_status)}<a class="pill phone" dir="ltr" href="tel:${esc(e.athlete_phone)}">${esc(e.athlete_phone)}</a></div>
    </div>
    <div class="actions wrap-actions">
      <button type="button" class="btn ghost small" data-plan="${e.athlete_id}" data-plan-kind="training">برنامهٔ تمرین${e.training_body?" ✓":""}</button>
      <button type="button" class="btn ghost small" data-plan="${e.athlete_id}" data-plan-kind="nutrition">برنامهٔ تغذیه${e.nutrition_body?" ✓":""}</button>
    </div>
  </div>`}function jalaliMonthLabel(e){const t=isoToJalali(`${String(e||"").slice(0,7)}-01`);return t?`${J_MONTHS[t.jm-1]} ${faNum(t.jy)}`:String(e||"")}const providerLabel=e=>e==="zarinpal"?"زرین‌پال":e==="sandbox"?"درگاه آزمایشی":"درگاه بانکی";function financeStat(e,t,s){return`<div class="stat passive">
    <span class="ic">${e}</span>
    <div><b>${t}</b><small>${s}</small></div>
  </div>`}function financeClassRow(e){const t=Number(e.paid_count)||0,s=Number(e.enrolled)||0,n=[];Number(e.receipt_amount)&&n.push(`رسید در انتظار تأیید: ${money(e.receipt_amount)} (${faNum(e.receipt_count)} نفر)`),Number(e.unpaid_amount)&&n.push(`در انتظار پرداخت: ${money(e.unpaid_amount)} (${faNum(e.unpaid_count)} نفر)`);const a=t?t>=s?"ok":"warn":"soft";return`
  <div class="row">
    <div class="row-main"><b>${esc(e.name)}</b>
      <span class="sub">${esc(e.coach_name)} · شهریهٔ هر نفر ${money(e.fee)}</span>
      ${n.length?`<span class="sub">${n.join(" · ")}</span>`:""}</div>
    <div class="row-side">
      <b>${money(e.paid_amount)}</b>
      <span class="badge ${a}">پرداخت‌شده ${faNum(t)} از ${faNum(s)}</span>
    </div>
  </div>`}function financeTxRow(e){const s=e.method==="online"?providerLabel(e.provider):"رسید بانکی تأییدشده";return`
  <div class="row">
    <div class="row-main"><b>${esc(e.athlete_name)}</b>
      <span class="sub">${esc(e.class_name)} — ${s}${e.ref?` — کد پیگیری ${faNum(e.ref)}`:""}</span></div>
    <div class="row-side">
      <b>${money(e.amount)}</b>
      <span class="sub">${fmtDate(e.at)}</span>
    </div>
  </div>`}function financeMonthRow(e){return`
  <div class="row">
    <div class="row-main"><b>${jalaliMonthLabel(e.month)}</b>
      <span class="sub">${faNum(e.cnt)} پرداخت</span></div>
    <div class="row-side"><b>${money(e.total)}</b></div>
  </div>`}async function renderManager(){const e=await API("/manager/overview");if(state.sub==="mgr-swap-policy"){const n=await API("/manager/swap-policy");app.innerHTML=shell(`
      ${subHead("سیاست تبادل جلسه",n.label)}
      <section class="panel">
        <div class="hint block">تبادل جلسه بین دو ورزشکار هم‌رشتهٔ یک مربی انجام می‌شود و ظرفیت کلاس‌ها را تغییر نمی‌دهد.</div>
        <form class="form" id="swapPolicyForm">
          ${n.options.map(o=>`<label class="radio-row">
                <input type="radio" name="swapPolicy" value="${esc(o.value)}" ${o.value===n.policy?"checked":""}>
                <span>${esc(o.label)}</span>
              </label>`).join("")}
          <button class="btn" type="submit" id="swapPolicySave">ذخیرهٔ سیاست</button>
        </form>
      </section>`),bindShell();const a=$("#swapPolicyForm");a.onsubmit=async o=>{o.preventDefault();const l=(a.querySelector("input[name=swapPolicy]:checked")||{}).value;if(!l)return toast("یکی از گزینه‌ها را انتخاب کنید","err");const r=$("#swapPolicySave");r.disabled=!0;try{await API("/manager/swap-policy",{method:"PUT",body:{policy:l}}),toast("سیاست تبادل جلسه ذخیره شد"),await renderManager()}catch(u){toast(u.message,"err"),r.disabled=!1}},window.scrollTo({top:0});return}if(state.sub==="mgr-sports"){const n=await API("/manager/sports");app.innerHTML=shell(`
      ${subHead("رشته‌های ورزشی باشگاه",`${n.sports.length} رشته`)}
      <section class="panel">
        <h3>افزودن رشتهٔ ورزشی</h3>
        <form class="form grid" id="sportForm">
          <label>رشتهٔ ورزشی<input id="sportName" required maxlength="40" placeholder="مثلاً بدنسازی، یوگا، والیبال ساحلی"></label>
          <button class="btn full" type="submit">افزودن رشته</button>
          <div class="full hint">هر نامی که می‌خواهید بنویسید؛ لیست ثابتی وجود ندارد. همین رشته‌ها در فرم ثبت‌نام مربی و فرم ساخت کلاس مربیان باشگاه نمایش داده می‌شود.</div>
        </form>
      </section>
      <section class="panel">
        <h3>رشته‌های تعریف‌شده (${n.sports.length})</h3>
        ${n.sports.length?n.sports.map(managerSportRow).join(""):'<div class="hint block">هنوز رشته‌ای تعریف نشده است؛ اولین رشته را از فرم بالا اضافه کنید.</div>'}
      </section>`),bindShell();const a=$("#sportForm");a.onsubmit=async o=>{o.preventDefault();const l=a.querySelector("button[type=submit]"),r=$("#sportName").value.trim();l.disabled=!0;try{await API("/manager/sports",{method:"POST",body:{name:r}}),toast(`رشتهٔ «${r}» اضافه شد`),await renderManager()}catch(u){toast(u.message,"err"),l.disabled=!1}},app.querySelectorAll("[data-del-sport]").forEach(o=>{o.onclick=async()=>{const l=n.sports.find(r=>String(r.id)===o.dataset.delSport);if(l&&confirm(`رشتهٔ «${l.name}» حذف شود؟`)){o.disabled=!0;try{await API(`/manager/sports/${l.id}`,{method:"DELETE"}),toast("رشته حذف شد"),await renderManager()}catch(r){toast(r.message,"err"),o.disabled=!1}}}}),window.scrollTo({top:0});return}if(state.sub==="mgr-finance"){const n=await API("/manager/finance"),a=n.summary||{},o=n.classes||[],l=n.recent||[],r=n.months||[];app.innerHTML=shell(`
      ${subHead("گزارش مالی باشگاه",`جمع شهریه‌های واریزشده: ${money(a.total)}`)}
      <section class="panel">
        <h3>شهریه‌های واریزشده</h3>
        <div class="finance-total">${money(a.total)}</div>
        <div class="hint">${faNum(a.count)} پرداخت ثبت‌شده${Number(a.count)?` — میانگین هر پرداخت ${money(a.average)}`:""}</div>
      </section>
      <section class="stats">
        ${financeStat("📅",money(a.monthTotal),`واریزی ${jalaliMonthLabel(a.month)}`)}
        ${financeStat("🧾",money(a.receiptTotal),`${faNum(a.receiptCount)} رسید در انتظار تأیید`)}
        ${financeStat("⏳",money(a.unpaidTotal),`${faNum(a.unpaidCount)} ثبت‌نام در انتظار پرداخت`)}
      </section>
      <section class="panel">
        <h3>شهریه به تفکیک کلاس</h3>
        ${o.length?o.map(financeClassRow).join(""):'<div class="hint block">هنوز ورزشکاری در کلاس‌ها ثبت‌نام نکرده است.</div>'}
      </section>
      <section class="panel">
        <h3>آخرین واریزی‌ها</h3>
        ${l.length?l.map(financeTxRow).join(""):'<div class="hint block">هنوز شهریه‌ای واریز نشده است.</div>'}
      </section>
      ${r.length?`<section class="panel"><h3>ماه‌های گذشته</h3>${r.map(financeMonthRow).join("")}</section>`:""}
      <div class="hint">مبلغ‌ها شامل پرداخت آنلاین و رسیدهای تأییدشده است؛ رسیدهای در انتظار تأیید در بخش «ثبت‌نام‌های در انتظار تأیید شما» در پنل اصلی دیده می‌شوند.</div>`),bindShell(),window.scrollTo({top:0});return}if(state.sub){const a={"mgr-athletes":{title:"ورزشکاران باشگاه",meta:`${e.athletes.length} ورزشکار`,body:e.athletes.length?managerAthletesBody(e):'<div class="hint block">هنوز ورزشکاری ثبت‌نام نکرده است.</div>'},"mgr-coaches":{title:"مربیان باشگاه",meta:`${e.coaches.length} مربی`,body:e.coaches.length?e.coaches.map(managerCoachRow).join(""):'<div class="hint block">هنوز مربی‌ای ثبت‌نام نکرده است.</div>'},"mgr-classes":{title:"همهٔ کلاس‌های باشگاه",meta:`${e.classes.length} کلاس`,body:e.classes.length?e.classes.map(classRow).join(""):'<div class="hint block">کلاسی ساخته نشده است.</div>'},"mgr-today":{title:`کلاس‌های امروز (${WEEKDAYS[e.todayWeekday]})`,meta:`${e.today.length} کلاس`,body:e.today.length?e.today.map(classRow).join(""):'<div class="hint block">امروز کلاسی برگزار نمی‌شود.</div>'},"mgr-requests":{title:"درخواست‌های جابجایی و لغو",meta:`${e.counts.pending} در انتظار`,body:e.requests.length?e.requests.map(o=>requestRow(o,!1)).join(""):'<div class="hint block">درخواستی ثبت نشده است.</div>'}}[state.sub];if(a){app.innerHTML=shell(`${subHead(a.title,a.meta)}
        <section class="panel">${a.body}</section>`),bindShell(),bindRequestActions(app,renderManager),window.scrollTo({top:0});return}state.sub=null}const t=state.justRegisteredManager?`<section class="panel welcome">
         <h3>حساب مدیر شما ساخته شد 🎉</h3>
         <p class="hint">برای شروع، لطفاً رشته‌های ورزشی باشگاه را تعریف کنید.</p>
         <div class="actions wrap-actions">
           <button class="btn" type="button" data-goto="mgr-sports">تعریف رشته‌های ورزشی</button>
           <button class="btn ghost" type="button" id="dismissWelcome">بستن</button>
         </div>
       </section>`:"";app.innerHTML=shell(`
    <h2 class="page-title">پنل مدیر باشگاه</h2>

    ${t}

    <section class="stats">
      ${tile("🏃",e.counts.athletes,"ورزشکار",{goto:"mgr-athletes"})}
      ${tile("🧑‍🏫",e.counts.coaches,"مربی",{goto:"mgr-coaches"})}
      ${tile("🗓",e.counts.classes,"کلاس",{goto:"mgr-classes"})}
      ${tile("🏷",e.counts.sports,"رشتهٔ ورزشی",{goto:"mgr-sports"})}
      ${tile("⏱",e.today.length,"کلاس امروز",{goto:"mgr-today"})}
      ${tile("💰",faNum(Number(e.counts.collected||0).toLocaleString("en-US")),"تومان شهریه واریزشده",{goto:"mgr-finance"})}
      ${tile("📩",e.counts.pending,"درخواست در انتظار",{goto:"mgr-requests"})}
      ${tile("🔁","تبادل","سیاست تبادل جلسه",{goto:"mgr-swap-policy"})}
    </section>

    ${(e.pendingEnrollments||[]).length?`<section class="panel" id="mgrPendingEnroll">
             <h3>ثبت‌نام‌های در انتظار تأیید شما (${e.pendingEnrollments.length})</h3>
             <div class="hint">با تأیید شما یا مربی کلاس، دکمهٔ «پرداخت شهریه» برای ورزشکار روشن می‌شود و ثبت‌نام بعد از پرداخت تکمیل می‌شود.</div>
             ${e.pendingEnrollments.map(n=>pendingEnrollmentRow(n,"manager")).join("")}
           </section>`:""}

    <div class="hint">برای دیدن جزئیات هر بخش روی آن کلیک کنید.</div>
  `),bindShell(),bindEnrollmentApprovals(app,"manager",renderManager);const s=$("#dismissWelcome");s&&(s.onclick=()=>{state.justRegisteredManager=!1,renderManager()})}async function renderCoach(){const e=await API("/coach/overview"),t=e.requests.filter(a=>a.status==="pending"||a.status==="coach_pending").length;if(state.sub==="coach-athletes"){app.innerHTML=shell(`
      ${subHead("ورزشکاران من",`${e.athletes.length} ورزشکار در کلاس‌های شما`)}
      <section class="panel">
        ${(e.classAthletes||[]).length?`<div class="stack">${classAthleteGroups(e.classAthletes).map(a=>athleteGroupBlock(a,coachAthleteRow)).join("")}</div>`:'<div class="hint block">هنوز ورزشکاری در کلاس‌های شما ثبت‌نام نکرده است.</div>'}
      </section>`),bindShell(),window.scrollTo({top:0});return}if(state.sub==="coach-plan"){const a=e.athletes.find(h=>String(h.id)===String(state.planAthlete));if(!a)return state.sub="coach-athletes",renderCoach();const o=state.planKind==="nutrition"?"nutrition":"training",l=o==="nutrition"?"برنامهٔ تغذیه":"برنامهٔ تمرین",r=(o==="nutrition"?a.nutrition_body:a.training_body)||"",u=o==="nutrition"?a.nutrition_updated:a.training_updated,m=o==="nutrition"?"مثلاً:&#10;صبحانه — نان سنگک، پنیر و گردو&#10;ناهار — مرغ گریل با برنج&#10;میان‌وعده — میوه و ماست&#10;شام — ماهی و سبزیجات&#10;نکته: روزی ۸ لیوان آب و مکمل طبق نظر مربی":"مثلاً:&#10;شنبه — سینه و جلو بازو&#10;دوشنبه — پا و شکم";app.innerHTML=shell(`
      ${subHead(l,`${a.name}${a.class_name?" — "+a.class_name:""}`)}
      <section class="panel">
        <form class="form" id="planForm">
          <label>متن ${l} برای ${esc(a.name)}
            <textarea id="planBody" rows="14" maxlength="20000" placeholder="${m}">${esc(r)}</textarea>
          </label>
          <div class="hint">این متن با همان شکستن خط‌ها در بخش «برنامه‌های من» پنل ورزشکار نمایش داده می‌شود.</div>
          ${u?`<div class="hint">آخرین ذخیره: ${fmtDate(u)}</div>`:""}
          <div class="actions wrap-actions">
            <button class="btn" type="submit" id="planSave">ذخیرهٔ ${l}</button>
            <button class="btn ghost" type="button" id="planBack">بازگشت به ورزشکاران من</button>
          </div>
          <div class="hint">برای پاک کردن این برنامه، متن را خالی کنید و ذخیره بزنید.</div>
        </form>
      </section>`),bindShell(),bindPlanForm(a,o),window.scrollTo({top:0});return}if(state.sub==="coach-sports"){const a=e.sports.map(o=>({sport:o,list:e.classes.filter(l=>l.sport===o)}));app.innerHTML=shell(`
      ${subHead("رشته‌های من",`${e.sports.length} رشته`)}
      <section class="panel">
        ${a.length?a.map(({sport:o,list:l})=>`
            <div class="row">
              <div class="row-main"><b>${esc(o)}</b>
                <span class="sub">${l.length?l.map(r=>esc(r.name)).join("، "):"کلاسی در این رشته نساخته‌اید"}</span></div>
              <div class="row-side"><span class="pill">${l.length} کلاس</span></div>
            </div>`).join(""):'<div class="hint block">رشته‌ای برای شما ثبت نشده است.</div>'}
      </section>`),bindShell(),window.scrollTo({top:0});return}if(state.sub==="coach-classes"){const a=(e.gymSports||[]).map(r=>r.name),o=a.filter(r=>e.sports.includes(r)),l=[...new Set([...o,...a,...e.classes.map(r=>r.sport)])];app.innerHTML=shell(`
      ${subHead("کلاس‌های من",`${e.classes.length} کلاس`)}
      <section class="panel" id="classFormPanel">
      <h3 id="classFormTitle">ساخت کلاس جدید</h3>
      <form class="form grid" id="classForm">
        <label>رشتهٔ ورزشی
          <select id="clsSport" required>
            ${l.length?l.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join(""):'<option value="">(رشته‌ای توسط مدیر باشگاه تعریف نشده)</option>'}
          </select>
          <span class="hint">این فهرست همان رشته‌هایی است که مدیر باشگاه تعریف کرده است.</span>
        </label>
        <label>نام کلاس<input id="clsName" required maxlength="60" placeholder="مثلاً بدنسازی صبح"></label>
        <div class="full hint">نام کلاس را خودتان می‌نویسید؛ فقط رشته باید از فهرست مدیر باشگاه باشد.</div>
        <label>روزها و ساعت‌های کلاس (چند روز در هفته)
          <div class="slots" id="clsSlots"></div>
          <span class="hint">برای هر روز، ساعت شروع و پایان کلاس را وارد کنید.</span>
        </label>
        <div class="full">
          <button class="btn ghost small" type="button" id="addSlot">+ افزودن روز دیگر</button>
        </div>
        <label>تاریخ شروع دوره<input id="clsStart" type="text" readonly placeholder="انتخاب تاریخ شمسی"></label>
        <div class="full" id="jpWrapStart" hidden>
          <div class="jp">
            <div class="jp-head">
              <button type="button" class="btn ghost small" data-jp-prev>‹</button>
              <b id="jpTitleStart"></b>
              <button type="button" class="btn ghost small" data-jp-next>›</button>
            </div>
            <div class="jp-grid jp-days-head">
              ${WEEKDAYS.map(r=>`<span>${r.slice(0,1)}</span>`).join("")}
            </div>
            <div class="jp-grid" id="jpDaysStart"></div>
            <div class="jp-actions">
              <button type="button" class="btn ghost small" data-jp-today>امروز</button>
              <button type="button" class="btn ghost small" data-jp-clear>پاک کردن تاریخ</button>
            </div>
          </div>
        </div>
        <label>تاریخ پایان دوره<input id="clsEnd" type="text" readonly placeholder="انتخاب تاریخ شمسی"></label>
        <div class="full" id="jpWrapEnd" hidden>
          <div class="jp">
            <div class="jp-head">
              <button type="button" class="btn ghost small" data-jp-prev>‹</button>
              <b id="jpTitleEnd"></b>
              <button type="button" class="btn ghost small" data-jp-next>›</button>
            </div>
            <div class="jp-grid jp-days-head">
              ${WEEKDAYS.map(r=>`<span>${r.slice(0,1)}</span>`).join("")}
            </div>
            <div class="jp-grid" id="jpDaysEnd"></div>
            <div class="jp-actions">
              <button type="button" class="btn ghost small" data-jp-today>امروز</button>
              <button type="button" class="btn ghost small" data-jp-clear>پاک کردن تاریخ</button>
            </div>
          </div>
        </div>
        <div class="full hint">تاریخ شروع و پایان دوره اختیاری است؛ اگر خالی بماند جلسات از امروز محاسبه می‌شود.</div>
        <label>ظرفیت ورزشکار<input id="clsCapacity" type="number" min="1" max="200" placeholder="مثلاً ۱۲" required></label>
        <label>تعداد جلسات<input id="clsSessions" type="number" min="1" max="100" placeholder="مثلاً ۸" required></label>
        <label>شهریهٔ کلاس (تومان)<input id="clsFee" type="number" min="0" step="1000" inputmode="numeric" placeholder="مثلاً ۱۲۰۰۰۰۰" value="1200000">
          <span class="hint">ثبت‌نام کلاس‌های دارای شهریه تا پرداخت شهریه توسط ورزشکار تکمیل نمی‌شود. برای کلاس رایگان ۰ بگذارید.</span>
        </label>
        <button class="btn full" type="submit" id="clsSubmit">ساخت کلاس</button>
        <div class="full" id="clsCancelWrap" hidden>
          <button class="btn ghost small" type="button" id="clsCancel">انصراف از ویرایش</button>
        </div>
      </form>
      </section>

      <section class="panel" id="coachClasses">
        <h3>کلاس‌های من (${e.classes.length})</h3>
        ${e.classes.length?e.classes.map(coachClassRow).join(""):'<div class="hint block">هنوز کلاسی نساخته‌اید.</div>'}
      </section>`),bindShell(),bindClassForm(e),window.scrollTo({top:0});return}if(state.sub==="coach-requests"){app.innerHTML=shell(`
      ${subHead("درخواست‌های ورزشکاران",`${t} در انتظار بررسی`)}
      <section class="panel" id="coachRequests">
        ${e.requests.length?e.requests.map(a=>requestRow(a,!0)).join(""):'<div class="hint block">درخواستی برای کلاس‌های شما ثبت نشده است.</div>'}
      </section>`),bindShell(),requestActions($("#coachRequests"),renderCoach),window.scrollTo({top:0});return}const s=state.justRegisteredCoach?`<section class="panel welcome">
         <h3>حساب مربی شما ساخته شد 🎉</h3>
         <p class="hint">برای شروع، لطفاً اولین کلاس خود را بسازید.</p>
         <div class="actions wrap-actions">
           <button class="btn" type="button" data-goto="coach-classes">ساخت کلاس جدید</button>
           <button class="btn ghost" type="button" id="dismissWelcome">بستن</button>
         </div>
       </section>`:"";app.innerHTML=shell(`
    <h2 class="page-title">پنل مربی</h2>

    ${s}

    <section class="stats">
      ${tile("🏃",e.athletesCount,"ورزشکار من",{goto:"coach-athletes"})}
      ${tile("🗓",e.classes.length,"کلاس من",{goto:"coach-classes"})}
      ${tile("📩",t,"درخواست در انتظار",{goto:"coach-requests"})}
      ${tile("🥇",e.sports.length,"رشته",{goto:"coach-sports"})}
    </section>

    ${(e.pendingEnrollments||[]).length?`<section class="panel" id="coachPendingEnroll">
             <h3>ثبت‌نام‌های در انتظار تأیید شما (${e.pendingEnrollments.length})</h3>
             <div class="hint">با تأیید شما دکمهٔ «پرداخت شهریه» برای ورزشکار روشن می‌شود؛ ثبت‌نام بعد از پرداخت شهریه تکمیل می‌شود.</div>
             ${e.pendingEnrollments.map(a=>pendingEnrollmentRow(a,"coach")).join("")}
           </section>`:""}

    <div class="hint">برای دیدن کلاس‌ها، ورزشکاران و درخواست‌ها روی هر بخش کلیک کنید.</div>
  `),bindShell(),bindEnrollmentApprovals(app,"coach",renderCoach);const n=$("#dismissWelcome");n&&(n.onclick=()=>{state.justRegisteredCoach=!1,renderCoach()})}function bindPlanForm(e,t){const s=$("#planForm"),n=$("#planBody"),a=$("#planBack");a&&(a.onclick=()=>goBack()),s&&(s.onsubmit=async o=>{o.preventDefault();const l=$("#planSave");l.disabled=!0,l.textContent="در حال ذخیره…";try{const r=await API(`/coach/athletes/${e.id}/plans/${t}`,{method:"PUT",body:{body:n.value}});toast(r.cleared?"برنامه پاک شد":"برنامه ذخیره شد"),state.sub="coach-athletes",history.replaceState(navSnapshot(),""),await renderDashboard()}catch(r){toast(r.message||"ذخیره نشد","bad"),l.disabled=!1,l.textContent=`ذخیرهٔ ${t==="nutrition"?"برنامهٔ تغذیه":"برنامهٔ تمرین"}`}})}function bindClassForm(e){const t=$("#classForm"),s=$("#clsSlots"),n=$("#clsName"),a=$("#clsSport"),o=[{weekday:0,time:"",end_time:""}],l=()=>{s.innerHTML=o.map((c,d)=>`
      <div class="slot-row">
        <select data-slot-day="${d}" aria-label="روز هفته">
          ${WEEKDAYS.map((w,C)=>`<option value="${C}" ${Number(c.weekday)===C?"selected":""}>${w}</option>`).join("")}
        </select>
        <input data-slot-time="${d}" type="time" value="${esc(c.time||"")}" aria-label="ساعت شروع" required>
        <input data-slot-end="${d}" type="time" value="${esc(c.end_time||"")}" aria-label="ساعت پایان" required>
        ${o.length>1?`<button type="button" class="btn ghost small" data-slot-remove="${d}">حذف</button>`:""}
      </div>`).join(""),s.querySelectorAll("[data-slot-day]").forEach(c=>{c.onchange=()=>{o[Number(c.dataset.slotDay)].weekday=Number(c.value)}}),s.querySelectorAll("[data-slot-time]").forEach(c=>{c.onchange=()=>{o[Number(c.dataset.slotTime)].time=c.value}}),s.querySelectorAll("[data-slot-end]").forEach(c=>{c.onchange=()=>{o[Number(c.dataset.slotEnd)].end_time=c.value}}),s.querySelectorAll("[data-slot-remove]").forEach(c=>{c.onclick=()=>{o.splice(Number(c.dataset.slotRemove),1),l()}})};l();const r=$("#clsStart"),u=$("#clsEnd"),m=(c,d)=>{c.dataset.iso=d||"",c.value=d?jalaliLabel(d):""},h={start:{el:r,wrap:$("#jpWrapStart"),days:$("#jpDaysStart"),title:$("#jpTitleStart"),view:null},end:{el:u,wrap:$("#jpWrapEnd"),days:$("#jpDaysEnd"),title:$("#jpTitleEnd"),view:null}},f=c=>{h[c].wrap.hidden=!0},b=()=>{f("start"),f("end")},k=c=>!h[c].wrap.hidden,i=(c,d)=>{if(c==="end"){if(r.dataset.iso&&d<r.dataset.iso){toast("تاریخ پایان نباید قبل از شروع دوره باشد","err");return}m(u,d)}else m(r,d),u.dataset.iso&&u.dataset.iso<d&&(m(u,""),toast("تاریخ پایان پاک شد چون قبل از شروع بود","err"));f(c)},p=c=>{const d=h[c];d.title.textContent=`${J_MONTHS[d.view.jm-1]} ${faNum(d.view.jy)}`;const w=d.el.dataset.iso||"",C=todayIso(),P=(new Date(jalaliToIso(d.view.jy,d.view.jm,1)+"T12:00:00Z").getUTCDay()+1)%7,S=[];for(let j=0;j<P;j+=1)S.push("<span></span>");for(let j=1;j<=jalaliMonthLength(d.view.jy,d.view.jm);j+=1){const E=jalaliToIso(d.view.jy,d.view.jm,j);S.push(`<button type="button" class="jp-day${E===w?" sel":""}${E===C?" today":""}" data-jp-day="${E}">${faNum(j)}</button>`)}d.days.innerHTML=S.join(""),d.days.querySelectorAll("[data-jp-day]").forEach(j=>{j.onclick=()=>i(c,j.dataset.jpDay)})},g=c=>{if(k(c)){f(c);return}b();const d=h[c],w=isoToJalali(d.el.dataset.iso)||isoToJalali(todayIso());d.view={jy:w.jy,jm:w.jm},d.wrap.hidden=!1,p(c)};r.onclick=()=>g("start"),u.onclick=()=>g("end"),["start","end"].forEach(c=>{const d=h[c];d.wrap.querySelector("[data-jp-prev]").onclick=()=>{d.view.jm-=1,d.view.jm<1&&(d.view.jm=12,d.view.jy-=1),p(c)},d.wrap.querySelector("[data-jp-next]").onclick=()=>{d.view.jm+=1,d.view.jm>12&&(d.view.jm=1,d.view.jy+=1),p(c)},d.wrap.querySelector("[data-jp-today]").onclick=()=>i(c,todayIso()),d.wrap.querySelector("[data-jp-clear]").onclick=()=>{m(d.el,""),f(c)}});const _=$("#clsSubmit"),y=$("#clsCancelWrap"),L=()=>{state.editClassId=null,t.reset(),o.length=0,o.push({weekday:0,time:"",end_time:""}),l(),m(r,""),m(u,""),b(),$("#classFormTitle").textContent="ساخت کلاس جدید",_.textContent="ساخت کلاس",y.hidden=!0},x=c=>{if(state.editClassId=c.id,n.value=c.name,!Array.from(a.options).some(w=>w.value===c.sport)){const w=document.createElement("option");w.value=c.sport,w.textContent=c.sport,a.appendChild(w)}a.value=c.sport,$("#clsCapacity").value=c.capacity,$("#clsSessions").value=c.sessions,$("#clsFee").value=Number(c.fee)||0,m(r,c.start_date),m(u,c.end_date),b(),o.length=0,(c.schedules&&c.schedules.length?c.schedules:[{weekday:c.weekday,time:c.time,end_time:c.end_time}]).forEach(w=>o.push({weekday:Number(w.weekday),time:w.time,end_time:w.end_time||""})),l(),$("#classFormTitle").textContent=`ویرایش کلاس «${c.name}»`,_.textContent="ذخیره تغییرات",y.hidden=!1,$("#classFormPanel").scrollIntoView({behavior:"smooth",block:"start"})};$("#clsCancel").onclick=()=>{L(),toast("ویرایش لغو شد")},app.querySelectorAll("[data-edit-class]").forEach(c=>{c.onclick=()=>{const d=e.classes.find(w=>String(w.id)===c.dataset.editClass);d&&x(d)}}),app.querySelectorAll("[data-del-class]").forEach(c=>{c.onclick=async()=>{const d=e.classes.find(w=>String(w.id)===c.dataset.delClass);if(d&&confirm(`کلاس «${d.name}» حذف شود؟ برنامه و ${d.enrolled} ثبت‌نام آن هم پاک می‌شود.`)){c.disabled=!0;try{await API(`/coach/classes/${d.id}`,{method:"DELETE"}),toast("کلاس حذف شد"),state.editClassId===d.id&&(state.editClassId=null),await renderCoach()}catch(w){toast(w.message,"err"),c.disabled=!1}}}}),$("#addSlot").onclick=()=>{if(o.length>=10)return toast("حداکثر ۱۰ روز و ساعت برای هر کلاس","err");s.querySelectorAll("[data-slot-day]").forEach(d=>{o[Number(d.dataset.slotDay)].weekday=Number(d.value)}),s.querySelectorAll("[data-slot-time]").forEach(d=>{o[Number(d.dataset.slotTime)].time=d.value});const c=o[o.length-1];o.push({weekday:(Number(c.weekday)+1)%7,time:c.time||"",end_time:c.end_time||""}),l()},t.onsubmit=async c=>{c.preventDefault();const d=t.querySelector("button[type=submit]");d.disabled=!0;try{const w=Array.from(s.querySelectorAll(".slot-row")).map(S=>({weekday:Number(S.querySelector("[data-slot-day]").value),time:S.querySelector("[data-slot-time]").value,end_time:S.querySelector("[data-slot-end]").value}));if(w.find(S=>!S.time||!S.end_time||S.end_time<=S.time&&S.end_time!=="00:00"))throw new Error("ساعت شروع و پایان هر روز را درست وارد کنید (پایان باید بعد از شروع باشد)");const P=state.editClassId;if(r.dataset.iso&&u.dataset.iso&&u.dataset.iso<r.dataset.iso)throw new Error("تاریخ پایان دوره نباید قبل از شروع باشد");await API(P?`/coach/classes/${P}`:"/coach/classes",{method:P?"PUT":"POST",body:{name:n.value,sport:a.value,schedules:w,capacity:Number(enDigits($("#clsCapacity").value)),sessions:Number(enDigits($("#clsSessions").value)),fee:Number(enDigits($("#clsFee")?$("#clsFee").value:"0"))||0,start_date:r.dataset.iso||"",end_date:u.dataset.iso||""}}),toast(P?"تغییرات کلاس ذخیره شد":"کلاس ساخته شد"),state.editClassId=null,await renderCoach()}catch(w){toast(w.message,"err"),d.disabled=!1}}}async function renderAthlete(){const e=await API("/athlete/overview"),t=Array.isArray(e.myClasses)?e.myClasses:e.currentClass?[e.currentClass]:[],s=t.find(i=>String(i.id)===String(state.classId))||t[0]||null,n=e.requests.filter(i=>i.status==="pending").length,a=n>0,o=e.plans||{},l=(o.training?1:0)+(o.nutrition?1:0),r=t.reduce((i,p)=>i+Number(p.remainingSessions??p.sessions??0),0),u=(e.incomingSwaps||[]).length,m=s?(e.availableClasses||[]).filter(i=>String(i.coach_id)===String(s.coach_id)):[],h=()=>t.length>1?`<div class="actions wrap-actions">${t.map(i=>`<button type="button" class="btn ${String(i.id)===String(s?.id)?"":"ghost"} small" data-class-pick="${i.id}">${esc(i.name)}</button>`).join("")}</div>`:"",f=[...e.requests.filter(i=>i.type==="swap"&&["peer_pending","coach_pending","approved"].includes(i.status)).map(i=>({...i,swapRole:"owner"})),...(e.incomingSwapHistory||[]).filter(i=>i.type==="swap"&&i.peer_athlete_id&&["coach_pending","approved"].includes(i.status)).map(i=>({...i,swapRole:"peer"}))],b=new Set(e.requests.filter(i=>i.type==="transfer"&&(i.status==="pending"||i.status==="approved")&&i.from_session&&s&&String(i.from_class_id)===String(s.id)).map(i=>i.from_session)),k=s?(s.sessionDates||[]).filter(i=>!b.has(i)):[];if(state.sub==="athlete-sessions"){app.innerHTML=shell(`
      ${subHead("جلسات من",s?`${s.name} — ${s.remainingSessions??s.sessions} جلسهٔ باقی‌مانده`:"بدون کلاس فعال")}
      ${h()}
      <section class="panel">
        ${s?`<div class="hint block">مربی: ${esc(s.coach_name)} · ${esc(classSchedules(s))}</div>
               <div class="session-list">
                 ${(s.sessionDates||[]).length?(s.sessionDates||[]).map(i=>{const p=e.requests.find(c=>c.type==="transfer"&&(c.status==="pending"||c.status==="approved")&&c.from_session===i&&String(c.from_class_id)===String(s.id)),g=e.requests.find(c=>c.type==="swap"&&(c.status==="peer_pending"||c.status==="coach_pending"||c.status==="approved")&&String(c.from_class_id)===String(s.id)&&pairsOf(c).some(d=>d.from===i)),_=g?pairsOf(g).find(c=>c.from===i):null,y=(e.incomingSwapHistory||[]).find(c=>c.type==="swap"&&(c.status==="coach_pending"||c.status==="approved")&&String(c.to_class_id)===String(s.id)&&pairsOf(c).some(d=>d.to===i)),L=y?pairsOf(y).find(c=>c.to===i):null,x=g?`<span class="badge ${g.status==="approved"?"ok":"warn"}">${g.status==="approved"?`تبادل شد با جلسهٔ ${faDate(_.to)} از «${esc(g.to_class)}»`:`در انتظار تبادل با جلسهٔ ${faDate(_.to)} از «${esc(g.to_class)}»`}</span>`:y?`<span class="badge ${y.status==="approved"?"ok":"warn"}">${y.status==="approved"?`تبادل شد با جلسهٔ ${faDate(L.from)} از «${esc(y.from_class)}»`:`در انتظار تأیید مربی برای تبادل با «${esc(y.from_class)}»`}</span>`:p?`<span class="badge ${p.status==="approved"?"ok":"warn"}">${p.status==="approved"?`منتقل شد به ${esc(p.to_class)} — ${faDate(p.to_session)}`:`در انتظار انتقال به ${esc(p.to_class)}`}</span>`:'<span class="badge soft">در کلاس خودم</span>';return`<div class="session-item">
                             <span>${faWeekday(i)} ${faDate(i)}</span>
                             ${x}
                           </div>`}).join(""):'<div class="hint block">جلسه‌ای برای آینده باقی نمانده است.</div>'}
               </div>
               ${f.length?`<div class="sessions-head">جلسه‌های تبادل‌شدهٔ من</div>
                      <div class="session-list">
                        ${f.map(i=>`<div class="session-item">
                              <span>${pairsOf(i).map(p=>`${faDate(p.from)} از «${esc(i.from_class)}» ↔ ${faDate(p.to)} از «${esc(i.to_class||"—")}»`).join("<br>")}</span>
                              <span class="badge ${i.status==="approved"?"ok":"warn"}">${i.status==="approved"?"تبادل تأیید شد":i.status==="coach_pending"?"در انتظار تأیید مربی":i.swapRole==="owner"?"در انتظار پذیرش هم‌رشته":"در انتظار تأیید مربی"}</span>
                            </div>`).join("")}
                      </div>`:""}`:'<div class="hint block">در حال حاضر در هیچ کلاسی ثبت‌نام نیستید.</div>'}
      </section>`),bindShell(),window.scrollTo({top:0});return}if(state.sub==="athlete-transfer"){app.innerHTML=shell(`
      ${subHead("درخواست جابجایی یک جلسه",s?`کلاس «${s.name}» — ${s.remainingSessions??s.sessions} جلسهٔ باقی‌مانده`:"بدون کلاس فعال")}
      ${h()}
      ${s?`<section class="panel">
              <div class="sessions">
                <div class="sessions-head">جلسات باقی‌ماندهٔ کلاس فعلی: <b>${s.remainingSessions??s.sessions}</b> جلسه از ${s.sessions}</div>
                <div class="session-dates">${(s.sessionDates||[]).length?datesLine(s):"جلسه‌ای برای آینده باقی نمانده است."}</div>
              </div>
              ${k.length&&m.length?`<form class="form" id="transferForm">
                      <label>۱) جلسهٔ مورد نظر از کلاس «${esc(s.name)}»
                        <select id="fromSession" required>
                          ${k.map(i=>`<option value="${i}">${faWeekday(i)} ${faDate(i)}</option>`).join("")}
                        </select>
                      </label>
                      <label>۲) کلاس مقصد (کلیهٔ کلاس‌های ${esc(s.coach_name)})
                        <select id="transferTarget" required>
                          ${m.map(i=>{const p=i.enrolled>=i.capacity;return`<option value="${i.id}" ${p?"disabled":""}>
                                ${esc(i.name)} — ${esc(classSchedules(i))} (${i.enrolled}/${i.capacity})${p?" — پر":""}
                              </option>`}).join("")}
                        </select>
                      </label>
                      <label>۳) جلسهٔ مورد نظر از کلاس مقصد
                        <select id="toSession" required></select>
                      </label>
                      <div class="full" id="transferInfo"></div>
                      <label>توضیح برای مربی (اختیاری)
                        <textarea id="transferNote" rows="2" maxlength="400" placeholder="مثلاً: آن روز مسافرتم…"></textarea>
                      </label>
                      <button class="btn" type="submit" ${a?"disabled":""}>ارسال درخواست جابجایی جلسه</button>
                    </form>
                    <div class="hint">با تأیید مربی فقط همان یک جلسه در کلاس مقصد برگزار می‌شود؛ ثبت‌نام شما در کلاس «${esc(s.name)}» باقی می‌ماند و بقیهٔ جلسات طبق برنامهٔ خودش ادامه پیدا می‌کند.</div>`:`<div class="hint block">${m.length?"جلسهٔ قابل جابجایی برای آینده نمانده است.":"کلاس دیگری از این مربی برای جابجایی وجود ندارد."}</div>`}
              <div class="divider"></div>
              <div class="stack">
                <label class="lbl" for="cancelNote">توضیح برای مربی (اختیاری)</label>
                <textarea id="cancelNote" rows="2" maxlength="400" placeholder="مثلاً: به دلیل تغییر ساعت کاری…"></textarea>
                <button class="btn ghost" id="cancelReq" ${a?"disabled":""}>ارسال درخواست لغو ثبت‌نام</button>
              </div>
            </section>`:'<section class="panel"><div class="hint block">برای جابجایی ابتدا باید در کلاسی ثبت‌نام باشید.</div></section>'}`),bindShell(),bindTransfer({...e,availableClasses:m},a,s?s.id:null),window.scrollTo({top:0});return}if(state.sub==="athlete-swap"){const i=await API("/athlete/swap"+(s?`?classId=${s.id}`:"")),p=i.source;app.innerHTML=shell(`
      ${subHead("تبادل جلسه",i.policyLabel||"")}
      ${h()}
      ${i.policy==="off"?'<section class="panel"><div class="hint block">تبادل جلسه در این باشگاه غیرفعال است.</div></section>':p?`<section class="panel">
                 <div class="swap-alert">
                   کلاس شما: <b>${esc(p.name)}</b> · ${esc(p.sport)} · ${esc(p.schedule)}
                   <div class="meta">${faNum(p.freeDates.length)} جلسهٔ آزاد برای تبادل</div>
                 </div>
                 <div class="hint block">جلسهٔ آزاد یعنی هنوز در هیچ درخواست جابجایی یا تبادلی رزرو نشده است.</div>
               </section>
               <section class="panel">
                 <h3>کلاس‌های هم‌رشتهٔ ${esc(p.coach_name)}</h3>
                 <div class="hint">درخواست برای «کلاس مقصد» ساخته می‌شود، نه برای یک نفر؛ همهٔ ورزشکاران آن کلاس درخواست را می‌بینند و هر کس مایل باشد قبول می‌کند.</div>
                 ${i.targets.length?i.targets.map(g=>`<div class="row">
                             <div class="row-main"><b>${esc(g.name)}</b>
                               <span class="sub">${esc(g.sport)} · ${esc(g.schedule)}</span>
                               <span class="sub">${faNum(g.classmates)} ورزشکار در این کلاس</span></div>
                             <div class="row-side">
                               <button class="btn small" type="button" data-swap-target="${g.id}" ${g.classmates?"":"disabled"}>${g.classmates?"درخواست تبادل":"کلاس خالی است"}</button>
                             </div>
                           </div>`).join(""):'<div class="hint block">کلاس هم‌رشتهٔ دیگری از این مربی برای شما نیست.</div>'}
               </section>`:'<section class="panel"><div class="hint block">برای تبادل ابتدا باید در کلاسی ثبت‌نام باشید.</div></section>'}
      ${(i.openRequests||[]).length?`<section class="panel">
               <h3>درخواست‌های باز کلاس‌های ${p?esc(p.coach_name):""}</h3>
               ${i.openRequests.map(g=>requestRow(g,!1)).join("")}
             </section>`:""}`),bindShell(),bindRequestActions(app,renderAthlete),app.querySelectorAll("[data-swap-target]").forEach(g=>{g.onclick=()=>goTo({sub:"athlete-swap-new",classId:p?p.id:null,swapTargetClass:Number(g.dataset.swapTarget)})}),window.scrollTo({top:0});return}if(state.sub==="athlete-swap-new"){const i=await API("/athlete/swap"+(s?`?classId=${s.id}`:"")),p=i.source,g=p&&((i.targets||[]).find(v=>Number(v.id)===Number(state.swapTargetClass))||i.targets[0]);app.innerHTML=shell(`
      ${subHead("درخواست تبادل جلسه",g?`کلاس مقصد: ${g.name}`:"")}
      ${!p||!g?'<section class="panel"><div class="hint block">این کلاس دیگر برای تبادل در دسترس نیست؛ از تابلوی تبادل دوباره انتخاب کنید.</div></section>':`<section class="panel">
              <form class="form" id="swapForm">
                <label>کلاس مقصد (هم‌رشتهٔ ${esc(p.coach_name)})
                  <select id="swapTarget" required>
                    ${(i.targets||[]).map(v=>`<option value="${v.id}" ${Number(v.id)===Number(g.id)?"selected":""}>${esc(v.name)} — ${esc(v.schedule)} (${faNum(v.classmates)} ورزشکار)</option>`).join("")}
                  </select>
                </label>
                <div class="pair-pick">
                  <label>۱) جلسه از کلاس شما (مبدأ)
                    <select id="swapFromDate">
                      ${p.freeDates.length?`<option value="">— انتخاب جلسه —</option>${p.freeDates.map(v=>`<option value="${v}">${faWeekday(v)} ${faDate(v)}</option>`).join("")}`:'<option value="">جلسهٔ آزادی ندارید</option>'}
                    </select>
                  </label>
                  <label>۲) جلسه از کلاس مقصد
                    <select id="swapToDate">
                      <option value="">— انتخاب جلسه —</option>
                    </select>
                  </label>
                </div>
                <div class="hint">
                  از فهرست اول یک جلسه و از فهرست دوم جلسهٔ متناظر را انتخاب کنید؛ همان جفت به ترتیب در فهرست پایین اضافه می‌شود.
                  جلسه‌ای که جفت شد از فهرست‌ها حذف می‌شود و دیگر قابل انتخاب نیست.
                </div>
                <div class="pairs-box" id="swapPairs"></div>
                <div class="swap-alert" id="swapInfo"></div>
                <div class="check-row">
                  <label class="check-box">
                    <input type="checkbox" id="swapAll">
                    <span>همهٔ جلسات باقی‌ماندهٔ دو کلاس را یک‌جا تبادل کن</span>
                  </label>
                  <div class="hint">
                    برای وقتی که می‌خواهید کل کلاس را با کلاسی دیگر عوض کنید. تعداد جلسات آزاد دو کلاس باید برابر باشد؛
                    در این حالت هر جلسهٔ مبدأ با یک جلسهٔ مقصد به ترتیب تاریخ جفت می‌شود.
                  </div>
                </div>
                <label>توضیح برای هم‌رشته‌ها (اختیاری)
                  <textarea id="swapNote" rows="2" maxlength="400" placeholder="مثلاً: آن روز مسافرتم…"></textarea>
                </label>
                <button class="btn" type="submit" id="swapSubmit" ${p.freeDates.length?"":"disabled"}>ثبت درخواست تبادل</button>
              </form>
              <div class="hint">بعد از ثبت، بلافاصله لینک همین درخواست را با دکمه‌های واتساپ/تلگرام برای گروه کلاس می‌فرستید. با قبول یک ورزشکار از کلاس مقصد، ${i.policy==="auto"?"تبادل خودکار نهایی می‌شود":"درخواست برای تأیید مربی می‌رود"}؛ ثبت‌نام هیچ‌کدام از دو نفر تغییر نمی‌کند.</div>
            </section>`}`),bindShell();const _=$("#swapForm"),y=$("#swapTarget"),L=$("#swapToDate"),x=$("#swapFromDate"),c=$("#swapAll"),d=$("#swapInfo"),w=$("#swapPairs"),C=$("#swapSubmit"),P=()=>(i.targets||[]).find(v=>String(v.id)===y.value);let S=[];const j=v=>`${faWeekday(v)} ${faDate(v)}`,E=(v,T,N,q)=>{const A=v.value,M=T.filter(D=>!N.has(D));v.innerHTML=M.length?`<option value="">— انتخاب جلسه —</option>${M.map(D=>`<option value="${D}">${j(D)}</option>`).join("")}`:`<option value="">${q}</option>`,v.disabled=!M.length,v.value=M.includes(A)?A:""},H=()=>{if(!S.length){w.innerHTML='<div class="hint">هنوز جفتی نساخته‌اید: از فهرست اول یک جلسه از کلاس خودتان و از فهرست دوم یک جلسه از کلاس مقصد انتخاب کنید.</div>';return}w.innerHTML=`<div class="hint">${faNum(S.length)} جفت، به ترتیب انتخاب:</div>`+S.map((v,T)=>`<div class="pair-line">
              <span class="pair-no">${faNum(T+1)}</span>
              <span class="pair-dates"><em class="pair-who">مبدأ</em>${j(v.from)}</span>
              <span class="pair-arrow">↔</span>
              <span class="pair-dates"><em class="pair-who">مقصد</em>${j(v.to)}</span>
              <button type="button" class="pair-remove" data-pair-remove="${T}" title="حذف این جفت" aria-label="حذف این جفت">×</button>
            </div>`).join(""),w.querySelectorAll("[data-pair-remove]").forEach(v=>{v.onclick=()=>{c&&(c.checked=!1),S.splice(Number(v.dataset.pairRemove),1),R()}})},R=()=>{const v=P(),T=p.freeDates||[],N=v&&v.freeDates||[];E(x,T,new Set(S.map(q=>q.from)),"همهٔ جلسات شما جفت شده است"),E(L,N,new Set(S.map(q=>q.to)),N.length?"همهٔ جلسات این کلاس جفت شده است":"جلسهٔ آزادی در این کلاس نیست"),H(),C&&(C.disabled=!S.length||!T.length)},I=()=>{const v=x.value,T=L.value;v&&T&&(S.push({from:v,to:T}),x.value="",L.value=""),R()},B=()=>{if(c){if(S=[],c.checked){const v=P(),T=[...p.freeDates||[]].sort(),N=[...v&&v.freeDates||[]].sort();if(!T.length||T.length!==N.length){c.checked=!1,d.innerHTML=`برای تبادل همهٔ جلسات، تعداد جلسات آزاد دو کلاس باید برابر باشد (شما ${faNum(T.length)} و مقصد ${faNum(N.length)} جلسه)؛ جفت‌ها را دستی بسازید.`,R();return}S=T.map((q,A)=>({from:q,to:N[A]}))}R()}},F=()=>{const v=P();S=[],c&&(c.checked=!1),d.innerHTML=v?`کلاس <b>${esc(v.name)}</b> · ${esc(v.schedule)} · ${faNum(v.classmates)} ورزشکار`:"",R()};_&&y&&(y.onchange=F,x.onchange=I,L.onchange=I,c&&(c.onchange=B),R()),_&&(_.onsubmit=async v=>{v.preventDefault();const T=$("#swapSubmit");T.disabled=!0;try{if(!S.length)throw new Error("حداقل یک جفت جلسه بسازید");const N=await API("/athlete/requests",{method:"POST",body:{type:"swap",classId:p.id,toClassId:Number($("#swapTarget").value),fromSessions:S.map(q=>q.from),toSessions:S.map(q=>q.to),pairs:S.map(q=>({from:q.from,to:q.to})),all:!!($("#swapAll")&&$("#swapAll").checked),note:$("#swapNote").value}});toast("درخواست تبادل ثبت شد؛ لینک آن را برای کلاس مقصد بفرستید"),goTo({sub:"athlete-swap-sent",swapSent:N.id})}catch(N){toast(N.message,"err"),T.disabled=!1}}),window.scrollTo({top:0});return}if(state.sub==="athlete-swap-sent"){const p=((await API("/athlete/overview")).requests||[]).find(g=>Number(g.id)===Number(state.swapSent));app.innerHTML=shell(`
      ${subHead("درخواست تبادل ثبت شد",`درخواست شمارهٔ ${faNum(state.swapSent)}`)}
      ${p?`<section class="panel">
               <div class="swap-alert">
                 <b>حالا آن را برای کلاس مقصد بفرستید</b>
                 <div class="hint">لینک زیر را در گروه واتساپ یا کانال تلگرام کلاس بفرستید تا هم‌رشته‌هایی که مایل‌اند قبول کنند.</div>
               </div>
               ${requestRow(p,!1)}
               <div class="actions wrap-actions">
                 <button type="button" class="btn ghost small" data-goto="athlete-requests">همهٔ درخواست‌های من</button>
                 <button type="button" class="btn ghost small" data-back>بازگشت به پنل</button>
               </div>
             </section>`:'<section class="panel"><div class="hint block">این درخواست پیدا نشد.</div></section>'}`),bindShell(),bindRequestActions(app,renderAthlete),window.scrollTo({top:0});return}if(state.sub==="athlete-enroll"){app.innerHTML=shell(`
      ${subHead("ثبت نام کلاس",t.length?`${faNum(t.length)} کلاس فعال دارید`:"مربی و کلاس مورد نظر را انتخاب کنید")}
      <section class="panel">
        <div class="hint block">با انتخاب مربی و کلاس، جای شما در آن کلاس <b>رزرو</b> می‌شود. ثبت‌نام بعد از <b>تأیید مربی</b> و پرداخت شهریه کامل می‌شود؛ دکمهٔ «پرداخت شهریه» تا تأیید مربی روشن نمی‌شود.</div>
        <form class="form" id="enrollForm">
          <label>انتخاب مربی
            <select id="enrollCoach" required>
              <option value="">— انتخاب مربی —</option>
              ${(e.coaches||[]).map(i=>`<option value="${i.id}" ${i.classes&&i.classes.length?"":"disabled"}>
                    ${esc(i.name)}${i.sports?" — "+esc(i.sports):""}${i.classes&&i.classes.length?"":" (کلاس آزاد ندارد)"}
                  </option>`).join("")}
            </select>
          </label>
          <label>انتخاب کلاس
            <select id="enrollClass" disabled required>
              <option value="">ابتدا مربی را انتخاب کنید</option>
            </select>
          </label>
          <div class="full" id="enrollInfo"></div>
          <div class="actions wrap-actions full">
            <button class="btn" type="submit" id="enrollBtn" disabled>ثبت نام کلاس</button>
            <button class="btn" type="button" id="enrollPayBtn">پرداخت شهریه</button>
          </div>
        </form>
      </section>`),bindShell(),bindEnroll(e),bindPayButtons(),window.scrollTo({top:0});return}if(state.sub==="athlete-plans"){const i=(p,g,_)=>{const y=o[p];return`<section class="panel">
        <div class="panel-head">
          <h3>${g} ${_}</h3>
          ${y?`<span class="badge ok">${fmtDate(y.updatedAt)}</span>`:'<span class="badge soft">ثبت نشده</span>'}
        </div>
        ${y?`<div class="plan-text">${esc(y.body)}</div>
               ${y.coachName?`<div class="hint">مربی: ${esc(y.coachName)}</div>`:""}`:'<div class="hint block">مربی هنوز برنامه‌ای در این بخش برای شما ثبت نکرده است.</div>'}
      </section>`};app.innerHTML=shell(`
      ${subHead("برنامه‌های من","برنامهٔ تمرین و برنامهٔ تغذیه، جداگانه")}
      ${i("training","🏋️","برنامهٔ تمرین")}
      ${i("nutrition","🥗","برنامهٔ تغذیه")}`),bindShell(),window.scrollTo({top:0});return}if(state.sub==="athlete-requests"){const i=e.requests||[],p=e.incomingSwaps||[],g=new Set(p.map(y=>Number(y.id))),_=(e.incomingSwapHistory||[]).filter(y=>!g.has(Number(y.id)));app.innerHTML=shell(`
      ${subHead("درخواست‌های من",`${faNum(i.length)} درخواست ساخته‌شده`)}
      ${p.length?`<section class="panel">
               <h3>درخواست تبادل به کلاس شما (${faNum(p.length)})</h3>
               <div class="hint">با انتخاب یکی از جلسات خودتان تبادل را قبول می‌کنید (سیاست باشگاه: ${esc(e.swapPolicyLabel||"")}).</div>
               ${p.map(y=>requestRow(y,!1)).join("")}
             </section>`:""}
      ${_.length?`<section class="panel"><h3>تبادل‌های دریافتی</h3>
               ${_.map(y=>requestRow(y,!1)).join("")}
             </section>`:""}
      <section class="panel">
        <h3>درخواست‌های ساخته‌شده</h3>
        ${i.length?i.map(y=>requestRow(y,!1)).join(""):'<div class="hint block">هنوز درخواستی نساخته‌اید.</div>'}
      </section>`),bindShell(),bindRequestActions(app,renderAthlete),window.scrollTo({top:0});return}app.innerHTML=shell(`
    <h2 class="page-title">پنل ورزشکار</h2>

    <section class="stats two">
      ${tile("🎫",r,"جلسهٔ باقی‌مانده",{goto:"athlete-sessions"})}
      ${tile("📩",n,"درخواست",{goto:"athlete-requests"})}
      ${tile("📋",l?faNum(l):"—","برنامه‌های من",{goto:"athlete-plans"})}
      ${tile("🔁",u,"تبادل برای کلاس شما",{goto:"athlete-requests"})}
    </section>

    ${u?`<section class="panel">
             <div class="swap-alert">
               <b>${faNum(u)} درخواست تبادل برای کلاس شما</b>
               <div class="hint">هم‌رشته‌های شما می‌خواهند جلسه‌ها را عوض کنند؛ از «درخواست‌ها» با انتخاب یکی از جلسات خودتان قبول کنید.</div>
               <div class="actions wrap-actions">
                 <button class="btn small" type="button" data-goto="athlete-requests">بررسی درخواست‌ها</button>
               </div>
             </div>
           </section>`:""}

    <section class="panel">
      <div class="panel-head">
        <h3>کلاس‌های من</h3>
        <span class="badge ${t.length?"ok":"soft"}">${t.length} کلاس فعال</span>
      </div>
      ${t.length?t.map(i=>`<div class="class-card">
                  <b>${esc(i.name)}</b>
                  <div class="meta">${esc(i.sport)} · ${esc(classSchedules(i))}</div>
                  <div class="meta">مربی: ${esc(i.coach_name)} · ${i.enrolled}/${i.capacity} ورزشکار · ${i.remainingSessions??i.sessions} جلسهٔ باقی‌مانده</div>
                  <div class="actions wrap-actions">
                    <button type="button" class="btn ghost small" data-goto-class="athlete-sessions" data-class="${i.id}">جلسات این کلاس</button>
                    <button type="button" class="btn ghost small" data-goto-class="athlete-transfer" data-class="${i.id}">جابجایی جلسه / لغو ثبت‌نام</button>
                    <button type="button" class="btn ghost small" data-goto-class="athlete-swap" data-class="${i.id}">تبادل جلسه</button>
                  </div>
                </div>`).join(""):'<div class="hint block">در حال حاضر در هیچ کلاسی ثبت‌نام نیستید.</div>'}
      <div class="actions wrap-actions">
        <button type="button" class="btn" data-goto="athlete-enroll">ثبت نام کلاس</button>
      </div>
    </section>

    ${(e.pendingClasses||[]).length?`<section class="panel">
             <h3>رزروهای من (${faNum(e.pendingClasses.length)})</h3>
             ${e.pendingClasses.map(i=>{const p=Number(i.fee)||0,g=Number(i.coach_approved)===1||Number(i.manager_approved)===1,_=i.payment_status==="unpaid",y=i.payment_status==="receipt",L=g&&(_||y),x=y?"رسید واریز ارسال شده — در انتظار تأیید مدیر یا مربی":_&&!g?`کلاس رزرو شده — شهریه: ${money(p)} — در انتظار تأیید مدیر یا مربی`:_?`کلاس رزرو شده — شهریه: ${money(p)} — در انتظار پرداخت`:"در انتظار تأیید مدیر یا مربی";return`<div class="row">
                   <div class="row-main"><b>${esc(i.class_name)}</b>
                     <span class="sub">مربی: ${esc(i.coach_name)}</span>
                     <span class="sub">${x}</span>
                   </div>
                   ${_||y?`<button type="button" class="btn small" data-pay="${i.id}" data-pay-class="${esc(i.class_name)}" data-pay-fee="${p}" ${L?"":'disabled title="پرداخت شهریه بعد از تأیید مدیر یا مربی روشن می‌شود"'}>پرداخت شهریه</button>`:""}
                 </div>`}).join("")}
             <div class="hint">دکمهٔ «پرداخت شهریه» بعد از تأیید مربی روشن می‌شود؛ شهریه را می‌توانید آنلاین پرداخت کنید یا تصویر رسید واریز را همین‌جا بارگذاری کنید.</div>
           </section>`:""}

  `),bindShell(),bindPayButtons()}async function startTuitionPayment(e){let t=null;try{t=(await API("/athlete/enroll",{method:"POST",body:{classId:Number(e)}})).enrollmentId}catch(n){if(n.status!==409)throw n;const o=((await API("/athlete/overview")).pendingClasses||[]).find(l=>Number(l.class_id)===Number(e));if(!o)throw n;t=o.id}if(!t)throw new Error("رزرو کلاس ساخته نشد؛ دوباره تلاش کنید");const s=await API("/payments",{method:"POST",body:{enrollmentId:t}});window.location.href=s.redirectUrl}function bindPayButtons(){$$("[data-pay]").forEach(e=>{e.onclick=()=>{openPaySheet({enrollmentId:Number(e.dataset.pay),className:e.dataset.payClass||"",fee:Number(e.dataset.payFee)||0})}})}function closePaySheet(){const e=$("#paySheet");e&&e.remove(),document.body.classList.remove("sheet-open")}async function reserveEnrollment(e){if(e.enrollmentId)return Number(e.enrollmentId);const t=await API("/athlete/enroll",{method:"POST",body:{classId:Number(e.classId)}});if(!t.enrollmentId)throw new Error("رزرو کلاس ساخته نشد؛ دوباره تلاش کنید");return Number(t.enrollmentId)}function openPaySheet(e){closePaySheet();const t=Number(e.fee)||0,s=document.createElement("div");s.className="sheet-backdrop",s.id="paySheet",s.innerHTML=`
    <div class="sheet" role="dialog" aria-modal="true" aria-label="پرداخت شهریه">
      <div class="sheet-head">
        <div class="sheet-id">
          <b>پرداخت شهریه</b>
          <span class="hint plain">${esc(e.className||"")}${t>0?" — "+money(t):" — بدون شهریه"}</span>
        </div>
        <button class="sheet-x" type="button" id="paySheetClose" aria-label="بستن">✕</button>
      </div>
      <button class="sheet-item" type="button" id="payOnlineBtn">
        <span>💳 پرداخت آنلاین از طریق درگاه بانکی</span>
        <span class="chev">›</span>
      </button>
      <button class="sheet-item" type="button" id="payReceiptBtn">
        <span>🧾 بارگذاری تصویر واریز</span>
        <span class="chev">›</span>
      </button>
      <div class="receipt-box" id="payReceiptBox" hidden>
        <div class="hint plain">تصویر رسید کارت‌به‌کارت یا فیش بانکی را انتخاب کنید؛ بعد از تأیید مدیر یا مربی ثبت‌نام کامل می‌شود.</div>
        <input type="file" id="payReceiptFile" accept="image/*">
        <img id="payReceiptPreview" alt="پیش‌نمایش رسید واریز" hidden>
        <button class="btn" type="button" id="payReceiptSend" disabled>ارسال رسید</button>
      </div>
    </div>`,document.body.appendChild(s),document.body.classList.add("sheet-open"),s.onclick=a=>{a.target===s&&closePaySheet()},$("#paySheetClose").onclick=closePaySheet;let n="";$("#payOnlineBtn").onclick=async a=>{if(t<=0)return toast("این کلاس شهریه ندارد؛ از دکمهٔ «ثبت نام کلاس» استفاده کنید","err");const o=a.currentTarget;o.disabled=!0;try{const l=await reserveEnrollment(e),r=await API("/payments",{method:"POST",body:{enrollmentId:l}});window.location.href=r.redirectUrl}catch(l){toast(l.message,"err"),o.disabled=!1}},$("#payReceiptBtn").onclick=()=>{const a=$("#payReceiptBox");a.hidden=!a.hidden},$("#payReceiptFile").onchange=async a=>{const o=a.target.files&&a.target.files[0],l=$("#payReceiptSend"),r=$("#payReceiptPreview");if(n="",l.disabled=!0,!!o)try{n=await compressReceipt(o),r.src=n,r.hidden=!1,l.disabled=!1}catch(u){toast(u.message,"err")}},$("#payReceiptSend").onclick=async a=>{if(!n)return toast("اول تصویر رسید را انتخاب کنید","err");const o=a.currentTarget;o.disabled=!0;try{const l=await reserveEnrollment(e);await API("/payments/receipt",{method:"POST",body:{enrollmentId:l,image:n}}),closePaySheet(),toast("رسید واریز ارسال شد؛ بعد از تأیید مدیر یا مربی ثبت‌نام کامل می‌شود"),state.sub=null,await renderAthlete()}catch(l){toast(l.message,"err"),o.disabled=!1}}}function compressReceipt(e){return new Promise((t,s)=>{if(!e||!String(e.type).startsWith("image/"))return s(new Error("فقط تصویر رسید مجاز است"));const n=URL.createObjectURL(e),a=new Image;a.onload=()=>{const l=Math.min(1,1e3/Math.max(a.width,a.height)),r=document.createElement("canvas");r.width=Math.max(1,Math.round(a.width*l)),r.height=Math.max(1,Math.round(a.height*l));const u=r.getContext("2d");u.fillStyle="#fff",u.fillRect(0,0,r.width,r.height),u.drawImage(a,0,0,r.width,r.height),URL.revokeObjectURL(n),t(r.toDataURL("image/jpeg",.7))},a.onerror=()=>{URL.revokeObjectURL(n),s(new Error("تصویر رسید خوانده نشد"))},a.src=n})}function bindEnroll(e){const t=$("#enrollCoach");if(t){const s=$("#enrollClass"),n=$("#enrollInfo"),a=$("#enrollBtn"),o=$("#enrollPayBtn"),l=e.coaches||[],r=f=>{const b=(e.pendingClasses||[]).find(k=>Number(k.class_id)===Number(f));return!!(b&&(Number(b.coach_approved)===1||Number(b.manager_approved)===1))},u=f=>{const b=f?r(f):!1;o.disabled=!b,o.title=b?"":"پرداخت شهریه بعد از تأیید مدیر یا مربی روشن می‌شود"},m=()=>{const f=l.find(p=>String(p.id)===t.value),b=f&&(f.classes||[]).find(p=>String(p.id)===s.value);if(!b){n.innerHTML="",a.disabled=!0,u(null);return}const k=Number(b.fee)||0,i=(b.conflicts||[])[0];a.disabled=!!i,u(b.id),n.innerHTML=sessionsBox(b)+`<div class="fee-line">${k>0?`شهریهٔ این کلاس: <b>${money(k)}</b> — بعد از تأیید مربی، دکمهٔ پرداخت شهریه روشن می‌شود.`:"این کلاس شهریه ندارد؛ ثبت‌نام با تأیید مربی کامل می‌شود."}</div>`+(i?`<div class="hint block">⚠ این کلاس با کلاس «${esc(i.name)}» مربی ${esc(i.coach_name)} (${esc(i.schedule)}) تداخل ساعت دارد؛ در یک ساعت نمی‌توانید در دو کلاس باشید.</div>`:"")},h=()=>{const f=l.find(b=>String(b.id)===t.value);if(n.innerHTML="",a.disabled=!0,u(null),!f||!(f.classes||[]).length){s.disabled=!0,s.innerHTML='<option value="">این مربی کلاسی ندارد</option>';return}s.disabled=!1,s.innerHTML=f.classes.map(b=>{const k=b.enrolled>=b.capacity,i=(b.conflicts||[])[0],p=Number(b.fee)||0,g=k?" — ظرفیت پر":i?` — تداخل با «${esc(i.name)}»`:"";return`<option value="${b.id}" ${k?"disabled":""}>
            ${esc(b.name)} — ${esc(classSchedules(b))} (${b.enrolled}/${b.capacity})${p>0?` · شهریه ${money(p)}`:" · بدون شهریه"}${g}
          </option>`}).join(""),m()};t.onchange=h,s.onchange=m,$("#enrollForm").onsubmit=async f=>{if(f.preventDefault(),!s.value)return toast("کلاس مورد نظر را انتخاب کنید","err");a.disabled=!0;try{(await API("/athlete/enroll",{method:"POST",body:{classId:Number(s.value)}})).reservation?(toast("کلاس رزرو شد؛ بعد از تأیید مربی دکمهٔ «پرداخت شهریه» روشن می‌شود"),state.sub=null,await renderAthlete()):(toast("درخواست ثبت‌نام ارسال شد؛ منتظر تأیید مربی"),await renderAthlete())}catch(b){toast(b.message,"err"),a.disabled=!1}},o.onclick=()=>{if(!s.value)return toast("کلاس مورد نظر را انتخاب کنید","err");const f=l.find(k=>String(k.id)===t.value),b=f&&(f.classes||[]).find(k=>String(k.id)===s.value);openPaySheet({classId:Number(s.value),className:b?b.name:"",fee:b&&Number(b.fee)||0})}}}function bindTransfer(e,t,s){const n=$("#transferTarget");if(n){const l=$("#toSession"),r=$("#transferInfo"),u=$("#transferForm button[type=submit]"),m=()=>{const h=e.availableClasses.find(b=>String(b.id)===n.value);r.innerHTML=h?sessionsBox(h):"";const f=h&&Array.isArray(h.sessionDates)?h.sessionDates:[];l.disabled=!f.length,l.innerHTML=f.length?f.map(b=>`<option value="${b}">${faWeekday(b)} ${faDate(b)}</option>`).join(""):'<option value="">این کلاس جلسه‌ای برای آینده ندارد</option>',u&&(u.disabled=!f.length||t)};n.onchange=m,m()}const a=$("#transferForm");a&&(a.onsubmit=async l=>{l.preventDefault();const r=$("#fromSession"),u=$("#toSession");if(!r.value||!u.value)return toast("جلسهٔ مبدأ و مقصد را انتخاب کنید","err");const m=a.querySelector("button[type=submit]");m.disabled=!0;try{await API("/athlete/requests",{method:"POST",body:{type:"transfer",classId:Number(s),toClassId:Number(n.value),fromSession:r.value,toSession:u.value,note:$("#transferNote")?$("#transferNote").value:""}}),toast("درخواست جابجایی جلسه برای مربی ارسال شد"),await renderAthlete()}catch(h){toast(h.message,"err"),m.disabled=!1}});const o=$("#cancelReq");o&&(o.onclick=async()=>{if(confirm("درخواست لغو ثبت‌نام در این کلاس برای مربی ارسال شود؟"))try{await API("/athlete/requests",{method:"POST",body:{type:"cancel",classId:Number(s),note:$("#cancelNote")?$("#cancelNote").value:""}}),toast("درخواست لغو برای مربی ارسال شد"),await renderAthlete()}catch(l){toast(l.message,"err")}})}function readDeepLink(){try{const e=new URLSearchParams(location.search).get("r"),t=/^(athlete|coach)-(\d+)$/.exec(String(e||""));return t?{role:t[1],id:Number(t[2])}:null}catch{return null}}function readPayResult(){try{const e=new URL(location.search),t=Number(e.searchParams.get("pay"));if(!t)return null;const s=String(e.searchParams.get("status")||"");return e.searchParams.delete("pay"),e.searchParams.delete("status"),history.replaceState({sub:null},"",e.pathname+e.search),{id:t,status:s}}catch{return null}}function consumePayResult(){const e=state.payResult;return state.payResult=null,e&&(e.status==="paid"?toast("شهریه پرداخت شد؛ ثبت‌نام کلاس تکمیل شد"):e.status==="cancelled"?toast("پرداخت شهریه لغو شد؛ کلاس شما رزرو مانده است","err"):toast("پرداخت شهریه انجام نشد؛ کلاس شما رزرو مانده است","err")),!1}function consumeDeepLink(){const e=state.deepLink;if(state.deepLink=null,!e||!state.me)return!1;const t=state.me.user.role;return e.role==="athlete"&&t==="athlete"?(goTo({sub:"request-chat",chatRequest:e.id}),!0):e.role==="coach"&&t==="coach"?(goTo({sub:"coach-requests"}),!0):!1}(async function(){if(!window.__gymsetBooted){window.__gymsetBooted=!0,state.deepLink=readDeepLink(),state.payResult=readPayResult();try{state.me=await API("/me"),consumePayResult(),consumeDeepLink()||await renderDashboard()}catch{state.me=null,renderAuth()}}})();

/*gymset-end*/

