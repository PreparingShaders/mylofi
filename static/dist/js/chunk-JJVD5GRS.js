import{a as Mt,d as K}from"./chunk-ERUCRJ3A.js";function o(t){return String(t??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}var Ct={authModal(t="login",e={}){let a={login:{label:"\u0412\u0445\u043E\u0434",title:"\u0412\u043E\u0439\u0442\u0438"},register:{label:"\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F",title:"\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0434\u043D\u0435\u0432\u043D\u0438\u043A"},"forgot-password":{label:"\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435",title:"\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C"},"verify-code":{label:"\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435",title:"\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043A\u043E\u0434"},"new-password":{label:"\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C",title:"\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C"}},s=a[t]||a.login;return`
            <div class="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" tabindex="-1">
                <div class="auth-modal__backdrop" data-action="close-auth-modal"></div>
                <!-- NOTE: the panel itself must NOT carry data-action="close-auth-modal".
                     The global click delegate in app.js resolves closest('[data-action]')
                     and would treat every click inside the form (inputs, submit,
                     switch buttons) as a close request, instantly hiding the modal.
                     Only the backdrop and the close (\u2715) button may close it. -->
                <div class="auth-modal__panel" data-auth-panel>
                    <div class="auth-modal__header">
                        <div class="auth-modal__header-left">
                            <div class="auth-modal__title-group">
                                <h2 id="auth-modal-title" class="auth-modal__title">
                                    <span data-auth-mode-label="${s.label}">${s.title}</span>
                                </h2>
                            </div>
                        </div>
                        <button type="button" class="auth-modal__close" data-action="close-auth-modal" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                        </button>
                    </div>
                    <div class="auth-modal__body">
                        <div class="auth-modal__form-container" data-auth-form-container>
                            ${this.authForm(t,e)}
                        </div>
                    </div>
                </div>
            </div>
        `},authForm(t,e={}){let a=t==="login",s=t==="register",n=t==="forgot-password",r=t==="verify-code",i=t==="new-password",l=`
            <div class="auth-modal__error hidden" data-auth-error></div>
        `;if(a)return`
                <form id="login-form" class="auth-modal__form space-y-2.5" data-auth-mode="login">
                    ${l}
                    <div class="auth-modal__field-group">
                        <label for="login-email" class="auth-modal__field-label">Email</label>
                        <input type="email" id="login-email" name="email" placeholder="Email" required autocomplete="email" class="auth-modal__input">
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="login-password" class="auth-modal__field-label">\u041F\u0430\u0440\u043E\u043B\u044C</label>
                        <input type="password" id="login-password" name="password" placeholder="\u041F\u0430\u0440\u043E\u043B\u044C" required autocomplete="current-password" class="auth-modal__input">
                    </div>
                    <div class="auth-modal__field-group">
                        <button type="button" data-action="switch-auth-mode" data-mode="forgot-password" class="auth-modal__forgot-link">
                            \u0417\u0430\u0431\u044B\u043B\u0438 \u043F\u0430\u0440\u043E\u043B\u044C?
                        </button>
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="register">
                        \u0417\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u0442\u044C\u0441\u044F
                    </button>
                    <button type="submit" form="login-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        \u0412\u043E\u0439\u0442\u0438
                    </button>
                </div>
            `;if(s)return`
                <form id="register-form" class="auth-modal__form space-y-2.5" data-auth-mode="register">
                    ${l}
                    <div class="auth-modal__field-group">
                        <label for="register-email" class="auth-modal__field-label">Email</label>
                        <input type="email" id="register-email" name="email" placeholder="Email" required autocomplete="email" class="auth-modal__input" value="${o(e.email||"")}">
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="register-name" class="auth-modal__field-label">\u0418\u043C\u044F</label>
                        <input type="text" id="register-name" name="full_name" placeholder="\u0418\u043C\u044F" autocomplete="name" class="auth-modal__input">
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="register-password" class="auth-modal__field-label">\u041F\u0430\u0440\u043E\u043B\u044C</label>
                        <input type="password" id="register-password" name="password" placeholder="\u041F\u0430\u0440\u043E\u043B\u044C" required autocomplete="new-password" class="auth-modal__input" data-auth-password>
                        <div class="auth-modal__password-meter" data-auth-password-meter hidden>
                            <div class="auth-modal__meter-bar">
                                <div class="auth-modal__meter-fill" data-auth-password-fill></div>
                            </div>
                            <div class="auth-modal__meter-meta">
                                <span class="auth-modal__meter-label" data-auth-password-label>\u0421\u043B\u0430\u0431\u044B\u0439</span>
                                <span class="auth-modal__meter-req">10+ \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432, \u0446\u0438\u0444\u0440\u044B, \u043F\u0440\u043E\u043F\u0438\u0441\u043D\u044B\u0435 \u0438 \u0441\u0442\u0440\u043E\u0447\u043D\u044B\u0435 \u0431\u0443\u043A\u0432\u044B, \u0441\u043F\u0435\u0446\u0441\u0438\u043C\u0432\u043E\u043B\u044B</span>
                            </div>
                        </div>
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="register-password-confirm" class="auth-modal__field-label">\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C</label>
                        <input type="password" id="register-password-confirm" name="password_confirm" placeholder="\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C" required autocomplete="new-password" class="auth-modal__input" data-auth-password-confirm>
                        <div class="auth-modal__match" data-auth-password-match hidden></div>
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="login">
                        \u0412\u043E\u0439\u0442\u0438
                    </button>
                    <button type="submit" form="register-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        \u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0434\u043D\u0435\u0432\u043D\u0438\u043A
                    </button>
                </div>
            `;if(n){let u=e.email||"";return`
                <form id="forgot-password-form" class="auth-modal__form space-y-2.5" data-auth-mode="forgot-password">
                    ${l}
                    <p class="auth-modal__hint text-sm text-surface-600 dark:text-zinc-400">
                        \u0412\u0432\u0435\u0434\u0438\u0442\u0435 email, \u0438 \u043C\u044B \u043F\u0440\u0438\u0448\u043B\u0451\u043C \u043A\u043E\u0434 \u0434\u043B\u044F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043F\u0430\u0440\u043E\u043B\u044F.
                    </p>
                    <div class="auth-modal__field-group">
                        <label for="forgot-email" class="auth-modal__field-label">Email</label>
                        <input type="email" id="forgot-email" name="email" placeholder="Email" required autocomplete="email" class="auth-modal__input" value="${o(u)}">
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="login">
                        \u041D\u0430\u0437\u0430\u0434 \u043A \u0432\u0445\u043E\u0434\u0443
                    </button>
                    <button type="submit" form="forgot-password-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        \u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043A\u043E\u0434
                    </button>
                </div>
            `}if(r){let u=e.purpose==="reset_password";return`
                <form id="verify-code-form" class="auth-modal__form space-y-2.5" data-auth-mode="verify-code" data-auth-purpose="${e.purpose||"register"}">
                    ${l}
                    <p class="auth-modal__hint text-sm text-surface-600 dark:text-zinc-400">
                        ${u?"\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043A\u043E\u0434 \u0438\u0437 \u043F\u0438\u0441\u044C\u043C\u0430 \u0434\u043B\u044F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043F\u0430\u0440\u043E\u043B\u044F.":"\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043A\u043E\u0434 \u0438\u0437 \u043F\u0438\u0441\u044C\u043C\u0430 \u0434\u043B\u044F \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438."}
                    </p>
                    <div class="auth-modal__code-inputs" data-auth-code-inputs>
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="0">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="1">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="2">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="3">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="4">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="5">
                    </div>
                    <input type="hidden" name="code" data-auth-code-value>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="${u?"forgot-password":"register"}">
                        \u041D\u0430\u0437\u0430\u0434
                    </button>
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary auth-modal__resend-btn" data-action="resend-code" data-auth-resend data-resend-purpose="${e.purpose||"register"}">
                        <span class="auth-modal__resend-text">\u0417\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E</span>
                        <span class="auth-modal__resend-timer" data-auth-resend-timer hidden>(30\u0441)</span>
                    </button>
                    <button type="submit" form="verify-code-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary" data-auth-verify-submit>
                        ${u?"\u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C":"\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C"}
                    </button>
                </div>
            `}return i?`
                <form id="new-password-form" class="auth-modal__form space-y-2.5" data-auth-mode="new-password">
                    ${l}
                    <div class="auth-modal__field-group">
                        <label for="new-password" class="auth-modal__field-label">\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C</label>
                        <input type="password" id="new-password" name="password" placeholder="\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C" required autocomplete="new-password" class="auth-modal__input" data-auth-password>
                        <div class="auth-modal__password-meter" data-auth-password-meter hidden>
                            <div class="auth-modal__meter-bar">
                                <div class="auth-modal__meter-fill" data-auth-password-fill></div>
                            </div>
                            <div class="auth-modal__meter-meta">
                                <span class="auth-modal__meter-label" data-auth-password-label>\u0421\u043B\u0430\u0431\u044B\u0439</span>
                                <span class="auth-modal__meter-req">10+ \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432, \u0446\u0438\u0444\u0440\u044B, \u043F\u0440\u043E\u043F\u0438\u0441\u043D\u044B\u0435 \u0438 \u0441\u0442\u0440\u043E\u0447\u043D\u044B\u0435 \u0431\u0443\u043A\u0432\u044B, \u0441\u043F\u0435\u0446\u0441\u0438\u043C\u0432\u043E\u043B\u044B</span>
                            </div>
                        </div>
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="new-password-confirm" class="auth-modal__field-label">\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C</label>
                        <input type="password" id="new-password-confirm" name="password_confirm" placeholder="\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C" required autocomplete="new-password" class="auth-modal__input" data-auth-password-confirm>
                        <div class="auth-modal__match" data-auth-password-match hidden></div>
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="login">
                        \u041D\u0430\u0437\u0430\u0434 \u043A \u0432\u0445\u043E\u0434\u0443
                    </button>
                    <button type="submit" form="new-password-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        \u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C
                    </button>
                </div>
            `:this.authForm("login")},initAuthModal(t,e){t.querySelector(".auth-modal__backdrop")?.addEventListener("click",s=>{s.stopPropagation(),this.closeAuthModal(t)}),t.querySelectorAll('[data-action="close-auth-modal"]').forEach(s=>{s.addEventListener("click",n=>{n.stopPropagation(),this.closeAuthModal(t)})});let a=s=>{s.key==="Escape"&&this.closeAuthModal(t)};document.addEventListener("keydown",a),t._authEscHandler=a,t.addEventListener("click",s=>{let n=s.target.closest('[data-action="switch-auth-mode"]');if(n){let i=n.dataset.mode,l=t._authCtx||{};this._switchAuthForm(t,i,l)}let r=s.target.closest('[data-action="resend-code"]');if(r){s.preventDefault(),s.stopPropagation();let i=t._authCtx||{},l=r.dataset.resendPurpose||i.purpose||"register";e.Auth.handleResendCode(i.email,l,e,t)}}),t.addEventListener("input",s=>{let n=s.target.closest("[data-auth-code-cell]");if(!n)return;let r=Array.from(t.querySelectorAll("[data-auth-code-cell]")),i=r.indexOf(n);if(n.value=n.value.replace(/\D/g,"").slice(0,1),n.value&&i<r.length-1&&r[i+1].focus(),this._updateCodeValue(t),r.every(u=>u.value.length===1)){let u=t.querySelector("[data-auth-verify-submit]");u&&u.click()}}),t.addEventListener("keydown",s=>{let n=s.target.closest("[data-auth-code-cell]");if(!n)return;let r=Array.from(t.querySelectorAll("[data-auth-code-cell]")),i=r.indexOf(n);s.key==="Backspace"&&!n.value&&i>0&&r[i-1].focus()}),t.addEventListener("paste",s=>{if(!s.target.closest("[data-auth-code-cell]"))return;s.preventDefault();let r=(s.clipboardData||window.clipboardData).getData("text/plain").replace(/\D/g,"").slice(0,6);if(!r)return;let i=Array.from(t.querySelectorAll("[data-auth-code-cell]"));if(r.split("").forEach((u,c)=>{i[c]&&(i[c].value=u)}),this._updateCodeValue(t),i.every(u=>u.value.length===1)){let u=t.querySelector("[data-auth-verify-submit]");u&&u.click()}}),t._bodyWasLocked=document.body.classList.contains("overflow-hidden"),document.body.classList.add("overflow-hidden"),this.initPasswordStrength(t)},initPasswordStrength(t){let e=t.querySelector("[data-auth-password]"),a=t.querySelector("[data-auth-password-confirm]"),s=t.querySelector("[data-auth-password-meter]"),n=t.querySelector("[data-auth-password-fill]"),r=t.querySelector("[data-auth-password-label]"),i=t.querySelector("[data-auth-password-match]");if(!e||!s||!n||!r)return;let l=c=>{if(!c)return{score:0,checks:{}};let d={len10:c.length>=10,lower:/[a-z]/.test(c),upper:/[A-Z]/.test(c),digit:/\d/.test(c),symbol:/[^A-Za-z0-9]/.test(c)};return{score:Object.values(d).filter(Boolean).length,checks:d}},u=()=>{let c=e.value||"",{score:d,checks:m}=l(c),h=c.length>0;if(s.hidden=!h,!h){n.style.width="0%",n.className="auth-modal__meter-fill",r.textContent="\u0421\u043B\u0430\u0431\u044B\u0439",r.className="auth-modal__meter-label",i&&(i.hidden=!0);return}let p=[{key:0,pct:"20%",color:"bg-red-500",text:"\u0421\u043B\u0430\u0431\u044B\u0439",cls:"text-red-500"},{key:1,pct:"40%",color:"bg-orange-500",text:"\u041D\u0438\u0437\u043A\u0438\u0439",cls:"text-orange-500"},{key:2,pct:"60%",color:"bg-amber-500",text:"\u0421\u0440\u0435\u0434\u043D\u0438\u0439",cls:"text-amber-500"},{key:3,pct:"80%",color:"bg-lime-500",text:"\u0425\u043E\u0440\u043E\u0448\u0438\u0439",cls:"text-lime-500"},{key:4,pct:"100%",color:"bg-emerald-500",text:"\u041D\u0430\u0434\u0435\u0436\u043D\u044B\u0439",cls:"text-emerald-500"}],_=p[Math.min(d,p.length-1)];if(n.style.width=_.pct,n.className=`auth-modal__meter-fill ${_.color}`,r.textContent=_.text,r.className=`auth-modal__meter-label ${_.cls}`,a&&i){let b=a.value||"";if(b.length>0){i.hidden=!1;let y=b===c;i.textContent=y?"\u041F\u0430\u0440\u043E\u043B\u0438 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0442":"\u041F\u0430\u0440\u043E\u043B\u0438 \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0442",i.className=`auth-modal__match ${y?"text-emerald-500":"text-red-500"}`}else i.hidden=!0}};e.addEventListener("input",u),a&&a.addEventListener("input",u),u()},_switchAuthForm(t,e,a={}){t._authCtx=a;let s=t.querySelector("[data-auth-form-container]"),n=t.querySelector("[data-auth-mode-label]");if(s){if(s.innerHTML=this.authForm(e,a),n){let r={login:{label:"\u0412\u0445\u043E\u0434",title:"\u0412\u043E\u0439\u0442\u0438"},register:{label:"\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F",title:"\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0434\u043D\u0435\u0432\u043D\u0438\u043A"},"forgot-password":{label:"\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435",title:"\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C"},"verify-code":{label:"\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435",title:"\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043A\u043E\u0434"},"new-password":{label:"\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C",title:"\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C"}},i=r[e]||r.login;n.dataset.authModeLabel=i.label,n.textContent=i.title}if(e==="verify-code"){this.initResendTimer(t);let r=t.querySelector("[data-auth-code-cell]");r&&r.focus()}this.initPasswordStrength(t)}},_updateCodeValue(t){let e=t.querySelectorAll("[data-auth-code-cell]"),a=Array.from(e).map(n=>n.value).join(""),s=t.querySelector("[data-auth-code-value]");s&&(s.value=a)},initResendTimer(t){let e=t.querySelector("[data-auth-resend]"),a=t.querySelector("[data-auth-resend-timer]"),s=t.querySelector(".auth-modal__resend-text");if(!e)return;e.disabled=!0;let n=30,r=()=>{if(a&&(a.hidden=!1,a.textContent=`(${n}\u0441)`),n--,n<=0){e.disabled=!1,a&&(a.hidden=!0),s&&(s.textContent="\u0417\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043A\u043E\u0434 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E");return}setTimeout(r,1e3)};r()},closeAuthModal(t){if(!t)return Promise.resolve();t._authEscHandler&&(document.removeEventListener("keydown",t._authEscHandler),delete t._authEscHandler),t._bodyWasLocked||document.body.classList.remove("overflow-hidden");let e=t.querySelector("[data-auth-panel]"),a=t.querySelector(".auth-modal__backdrop");return e&&(e.classList.add("scale-95","opacity-0"),e.style.transformOrigin="center bottom"),a&&a.classList.add("opacity-0"),new Promise(s=>{setTimeout(()=>{t.remove(),s()},200)})}};var Nt={protein:{title:"\u0411\u0435\u043B\u043A\u0438",role:"\u0421\u0442\u0440\u043E\u044F\u0442 \u043C\u044B\u0448\u0446\u044B, \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435 \u0438 \u0434\u0430\u044E\u0442 \u0447\u0443\u0432\u0441\u0442\u0432\u043E \u0441\u044B\u0442\u043E\u0441\u0442\u0438.",rows:[["\u041D\u043E\u0440\u043C\u0430","1,6\u20132,2 \u0433 \u043D\u0430 \u043A\u0433 \u0432\u0435\u0441\u0430 \u0434\u043B\u044F \u0442\u0440\u0435\u043D\u0438\u0440\u0443\u044E\u0449\u0438\u0445\u0441\u044F; \u0442\u043E\u0447\u043D\u0430\u044F \u0446\u0435\u043B\u044C \u2014 \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435."],["\u042D\u043D\u0435\u0440\u0433\u0438\u044F","4 \u043A\u043A\u0430\u043B \u043D\u0430 1 \u0433 \u0431\u0435\u043B\u043A\u0430."]],sources:["\u041A\u0443\u0440\u0438\u0446\u0430 \u0438 \u0438\u043D\u0434\u0435\u0439\u043A\u0430","\u0420\u044B\u0431\u0430 \u0438 \u043C\u043E\u0440\u0435\u043F\u0440\u043E\u0434\u0443\u043A\u0442\u044B","\u042F\u0439\u0446\u0430","\u0422\u0432\u043E\u0440\u043E\u0433 \u0438 \u0433\u0440\u0435\u0447\u0435\u0441\u043A\u0438\u0439 \u0439\u043E\u0433\u0443\u0440\u0442","\u0411\u043E\u0431\u043E\u0432\u044B\u0435, \u0442\u043E\u0444\u0443, \u0441\u043E\u044F"],advice:"\u0420\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u044F\u0439 \u0431\u0435\u043B\u043E\u043A \u043F\u043E 25\u201340 \u0433 \u043D\u0430 \u043A\u0430\u0436\u0434\u044B\u0439 \u043F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438 \u2014 \u0442\u0430\u043A \u043E\u043D \u0443\u0441\u0432\u0430\u0438\u0432\u0430\u0435\u0442\u0441\u044F \u043B\u0443\u0447\u0448\u0435."},fat:{title:"\u0416\u0438\u0440\u044B",role:"\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u044D\u043D\u0435\u0440\u0433\u0438\u0438, \u0433\u043E\u0440\u043C\u043E\u043D\u043E\u0432 \u0438 \u0436\u0438\u0440\u043E\u0440\u0430\u0441\u0442\u0432\u043E\u0440\u0438\u043C\u044B\u0445 \u0432\u0438\u0442\u0430\u043C\u0438\u043D\u043E\u0432 A, D, E \u0438 K.",rows:[["\u041D\u043E\u0440\u043C\u0430","20\u201335% \u043A\u0430\u043B\u043E\u0440\u0438\u0439 \u0440\u0430\u0446\u0438\u043E\u043D\u0430; \u0446\u0435\u043B\u044C \u0432 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438 \u2014 \u0438\u0437 \u043F\u0440\u043E\u0444\u0438\u043B\u044F."],["\u0412\u041E\u0417","\u041D\u0430\u0441\u044B\u0449\u0435\u043D\u043D\u044B\u0435 \u0436\u0438\u0440\u044B \u2014 \u043C\u0435\u043D\u0435\u0435 10% \u044D\u043D\u0435\u0440\u0433\u0438\u0438, \u0442\u0440\u0430\u043D\u0441\u0436\u0438\u0440\u044B \u2014 \u043A\u0430\u043A \u043C\u043E\u0436\u043D\u043E \u043C\u0435\u043D\u044C\u0448\u0435."],["\u042D\u043D\u0435\u0440\u0433\u0438\u044F","9 \u043A\u043A\u0430\u043B \u043D\u0430 1 \u0433 \u0436\u0438\u0440\u0430."]],sources:["\u041E\u043B\u0438\u0432\u043A\u043E\u0432\u043E\u0435 \u043C\u0430\u0441\u043B\u043E","\u041E\u0440\u0435\u0445\u0438 \u0438 \u0441\u0435\u043C\u0435\u043D\u0430","\u0410\u0432\u043E\u043A\u0430\u0434\u043E","\u0416\u0438\u0440\u043D\u0430\u044F \u0440\u044B\u0431\u0430","\u042F\u0439\u0446\u0430"],advice:"\u0412\u044B\u0431\u0438\u0440\u0430\u0439 \u0440\u0430\u0441\u0442\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0436\u0438\u0440\u044B \u0438 \u0440\u044B\u0431\u0443, \u0430 \u0436\u0430\u0440\u0435\u043D\u043E\u0435 \u0438 \u043F\u0435\u0440\u0435\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u043D\u043E\u0435 \u043C\u044F\u0441\u043E \u0441\u043E\u043A\u0440\u0430\u0449\u0430\u0439."},carbs:{title:"\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B",role:"\u0413\u043B\u0430\u0432\u043D\u044B\u0439 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u044D\u043D\u0435\u0440\u0433\u0438\u0438 \u0434\u043B\u044F \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A, \u043C\u043E\u0437\u0433\u0430 \u0438 \u043F\u043E\u0432\u0441\u0435\u0434\u043D\u0435\u0432\u043D\u043E\u0439 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438.",rows:[["\u041D\u043E\u0440\u043C\u0430","45\u201360% \u043A\u0430\u043B\u043E\u0440\u0438\u0439 \u0440\u0430\u0446\u0438\u043E\u043D\u0430; \u0446\u0435\u043B\u044C \u0432 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438 \u2014 \u0438\u0437 \u043F\u0440\u043E\u0444\u0438\u043B\u044F."],["\u0412\u041E\u0417","\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0435 \u0441\u0430\u0445\u0430\u0440\u0430 \u2014 \u043C\u0435\u043D\u0435\u0435 10% \u044D\u043D\u0435\u0440\u0433\u0438\u0438, \u043B\u0443\u0447\u0448\u0435 \u043C\u0435\u043D\u0435\u0435 5%."],["\u042D\u043D\u0435\u0440\u0433\u0438\u044F","4 \u043A\u043A\u0430\u043B \u043D\u0430 1 \u0433 \u0443\u0433\u043B\u0435\u0432\u043E\u0434\u043E\u0432."]],sources:["\u041E\u0432\u0441\u044F\u043D\u043A\u0430, \u0433\u0440\u0435\u0447\u043A\u0430, \u0431\u0443\u043B\u0433\u0443\u0440","\u041A\u0430\u0440\u0442\u043E\u0444\u0435\u043B\u044C \u0438 \u0431\u0430\u0442\u0430\u0442","\u0411\u043E\u0431\u043E\u0432\u044B\u0435","\u041E\u0432\u043E\u0449\u0438 \u0438 \u0444\u0440\u0443\u043A\u0442\u044B","\u0425\u043B\u0435\u0431 \u0438\u0437 \u0446\u0435\u043B\u044C\u043D\u043E\u0439 \u043C\u0443\u043A\u0438"],advice:"\u0412\u044B\u0431\u0438\u0440\u0430\u0439 \u0441\u043B\u043E\u0436\u043D\u044B\u0435 \u0443\u0433\u043B\u0435\u0432\u043E\u0434\u044B \u0441 \u043A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u043E\u0439, \u0430 \u0441\u043B\u0430\u0434\u043A\u0438\u0435 \u043D\u0430\u043F\u0438\u0442\u043A\u0438 \u0438 \u0432\u044B\u043F\u0435\u0447\u043A\u0443 \u0441\u043E\u043A\u0440\u0430\u0449\u0430\u0439."},fiber:{title:"\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430",role:"\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u043F\u0438\u0449\u0435\u0432\u0430\u0440\u0435\u043D\u0438\u0435, \u0441\u044B\u0442\u043E\u0441\u0442\u044C \u0438 \u0431\u043E\u043B\u0435\u0435 \u043F\u043B\u0430\u0432\u043D\u044B\u0439 \u043F\u043E\u0434\u044A\u0451\u043C \u0441\u0430\u0445\u0430\u0440\u0430 \u0432 \u043A\u0440\u043E\u0432\u0438.",rows:[["\u041D\u043E\u0440\u043C\u0430","\u0412\u041E\u0417: \u043D\u0435 \u043C\u0435\u043D\u0435\u0435 25 \u0433 \u0432 \u0434\u0435\u043D\u044C. \u0412 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438 \u2014 14 \u0433 \u043D\u0430 1000 \u043A\u043A\u0430\u043B (\u043E\u0431\u044B\u0447\u043D\u043E 25\u201330 \u0433)."]],sources:["\u041E\u0432\u043E\u0449\u0438 \u0438 \u0437\u0435\u043B\u0435\u043D\u044C","\u0424\u0440\u0443\u043A\u0442\u044B \u0438 \u044F\u0433\u043E\u0434\u044B","\u0411\u043E\u0431\u043E\u0432\u044B\u0435","\u0426\u0435\u043B\u044C\u043D\u044B\u0435 \u0437\u043B\u0430\u043A\u0438","\u0421\u0435\u043C\u0435\u043D\u0430 \u0438 \u043E\u0440\u0435\u0445\u0438"],advice:"\u0423\u0432\u0435\u043B\u0438\u0447\u0438\u0432\u0430\u0439 \u043A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0443 \u043F\u043E\u0441\u0442\u0435\u043F\u0435\u043D\u043D\u043E \u0438 \u043F\u0435\u0439 \u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u0432\u043E\u0434\u044B \u2014 \u0442\u0430\u043A \u043F\u0438\u0449\u0435\u0432\u0430\u0440\u0435\u043D\u0438\u0435 \u0430\u0434\u0430\u043F\u0442\u0438\u0440\u0443\u0435\u0442\u0441\u044F \u043C\u044F\u0433\u0447\u0435."},sugar:{title:"\u0421\u0430\u0445\u0430\u0440",role:"\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0435 (\u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0435) \u0441\u0430\u0445\u0430\u0440\u0430 \u0431\u044B\u0441\u0442\u0440\u043E \u0434\u0430\u044E\u0442 \u043A\u0430\u043B\u043E\u0440\u0438\u0438, \u043D\u043E \u043F\u043E\u0447\u0442\u0438 \u043D\u0435 \u043D\u0430\u0441\u044B\u0449\u0430\u044E\u0442.",rows:[["\u0412\u041E\u0417","\u041C\u0435\u043D\u0435\u0435 10% \u044D\u043D\u0435\u0440\u0433\u0438\u0438 \u0432 \u0434\u0435\u043D\u044C, \u043B\u0443\u0447\u0448\u0435 \u043C\u0435\u043D\u0435\u0435 5%. \u0412 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438 \u043E\u0440\u0438\u0435\u043D\u0442\u0438\u0440 \u2014 \u043E\u043A\u043E\u043B\u043E 10%."],["\u042D\u043D\u0435\u0440\u0433\u0438\u044F","4 \u043A\u043A\u0430\u043B \u043D\u0430 1 \u0433 \u0441\u0430\u0445\u0430\u0440\u0430."]],sources:["\u0421\u043B\u0430\u0434\u043E\u0441\u0442\u0438 \u0438 \u0432\u044B\u043F\u0435\u0447\u043A\u0430","\u0413\u0430\u0437\u0438\u0440\u043E\u0432\u043A\u0430 \u0438 \u0441\u043E\u043A\u0438","\u041C\u0451\u0434 \u0438 \u0441\u0438\u0440\u043E\u043F\u044B","\u0421\u043E\u0443\u0441\u044B \u0438 \u043C\u0430\u0440\u0438\u043D\u0430\u0434\u044B","\u0421\u043B\u0430\u0434\u043A\u0438\u0439 \u0445\u043B\u0435\u0431"],advice:"\u0421\u0430\u0445\u0430\u0440 \u0438\u0437 \u0446\u0435\u043B\u044B\u0445 \u0444\u0440\u0443\u043A\u0442\u043E\u0432 \u0438 \u043C\u043E\u043B\u043E\u043A\u0430 \u043D\u0435 \u0441\u0447\u0438\u0442\u0430\u0435\u0442\u0441\u044F \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u043C. \u0421\u043B\u0435\u0434\u0438 \u0437\u0430 \u0441\u0430\u0445\u0430\u0440\u043E\u043C \u0432 \u043D\u0430\u043F\u0438\u0442\u043A\u0430\u0445 \u0438 \u0441\u043E\u0443\u0441\u0430\u0445."},sodium:{title:"\u041D\u0430\u0442\u0440\u0438\u0439",role:"\u041D\u0443\u0436\u0435\u043D \u0434\u043B\u044F \u0432\u043E\u0434\u043D\u043E\u0433\u043E \u0431\u0430\u043B\u0430\u043D\u0441\u0430 \u0438 \u0440\u0430\u0431\u043E\u0442\u044B \u043D\u0435\u0440\u0432\u043E\u0432, \u043D\u043E \u0438\u0437\u0431\u044B\u0442\u043E\u043A \u043F\u043E\u0432\u044B\u0448\u0430\u0435\u0442 \u0434\u0430\u0432\u043B\u0435\u043D\u0438\u0435.",rows:[["\u0412\u041E\u0417","\u041C\u0435\u043D\u0435\u0435 2 \u0433 \u043D\u0430\u0442\u0440\u0438\u044F \u0432 \u0434\u0435\u043D\u044C \u2014 \u044D\u0442\u043E \u043F\u0440\u0438\u043C\u0435\u0440\u043D\u043E 5 \u0433 \u0441\u043E\u043B\u0438 (\u043E\u0434\u043D\u0430 \u0447\u0430\u0439\u043D\u0430\u044F \u043B\u043E\u0436\u043A\u0430)."]],sources:["\u041A\u043E\u043B\u0431\u0430\u0441\u044B \u0438 \u0434\u0435\u043B\u0438\u043A\u0430\u0442\u0435\u0441\u044B","\u0424\u0430\u0441\u0442\u0444\u0443\u0434","\u0421\u044B\u0440\u044B","\u0421\u043E\u043B\u0451\u043D\u044B\u0435 \u0441\u043D\u0435\u043A\u0438","\u0421\u043E\u0443\u0441\u044B \u0438 \u043A\u043E\u043D\u0441\u0435\u0440\u0432\u044B","\u0425\u043B\u0435\u0431"],advice:"\u0423\u0431\u0438\u0440\u0430\u0439 \u0441\u043E\u043B\u043E\u043D\u043A\u0443 \u0441\u043E \u0441\u0442\u043E\u043B\u0430 \u0438 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u0439 \u0441\u043A\u0440\u044B\u0442\u044B\u0439 \u043D\u0430\u0442\u0440\u0438\u0439 \u0432 \u0433\u043E\u0442\u043E\u0432\u044B\u0445 \u043F\u0440\u043E\u0434\u0443\u043A\u0442\u0430\u0445, \u0441\u043E\u0443\u0441\u0430\u0445 \u0438 \u0445\u043B\u0435\u0431\u0435."}};var Ot=0,Ut=0,Gt=0,Vt=0,Qt={protein:'<path d="M4 9.5v5"/><path d="M7.5 7v10"/><path d="M16.5 7v10"/><path d="M20 9.5v5"/><path d="M7.5 12h9"/>',fat:'<path d="M12 3.4c2.9 3.7 4.9 6.3 4.9 9a4.9 4.9 0 0 1-9.8 0c0-2.7 2-5.3 4.9-9Z"/>',carbs:'<path d="M12 3.6c.7 4.3 1.9 5.5 6.1 6.2-4.2.7-5.4 1.9-6.1 6.2-.7-4.3-1.9-5.5-6.1-6.2 4.2-.7 5.4-1.9 6.1-6.2Z"/>'};function Lt(t,e=.2){if(!t.length)return"";if(t.length===1)return`M ${t[0].x} ${t[0].y}`;let a=(n,r,i)=>Math.min(i,Math.max(r,n)),s=`M ${t[0].x} ${t[0].y}`;for(let n=0;n<t.length-1;n++){let r=t[n-1]||t[n],i=t[n],l=t[n+1],u=t[n+2]||l,c=i.x+(l.x-r.x)*e,d=l.x-(u.x-i.x)*e,m=Math.min(i.y,l.y),h=Math.max(i.y,l.y),p=a(i.y+(l.y-r.y)*e,m,h),_=a(l.y-(u.y-i.y)*e,m,h);s+=` C ${c.toFixed(2)} ${p.toFixed(2)}, ${d.toFixed(2)} ${_.toFixed(2)}, ${l.x.toFixed(2)} ${l.y.toFixed(2)}`}return s}function Wt(t,e,a){let s=Number.isFinite(Number(e))?Number(e):0,n=Number.isFinite(Number(a))?Number(a):0;return n<=0?t:t==="protein"?s>=n?"protein-goal":"protein":t==="fat"?s>n?"danger":"fat":t}var jt={nutrientInfoTrigger(t,e,a=""){let s=Nt[t];return s?`<button type="button" class="${`nutrient-info-trigger${a?` ${a}`:""}`}" data-nutrient-info="${o(t)}"
                        aria-label="\u041F\u043E\u044F\u0441\u043D\u0435\u043D\u0438\u0435: ${o(s.title)}" aria-haspopup="dialog" aria-expanded="false">${o(e??s.title)}</button>`:""},progressRing(t,e,a=120,s=10,n="primary-600 dark:text-zinc-200",r="surface-300 dark:text-zinc-800",i=null){let l=(a-s)/2,u=2*Math.PI*l,c=Math.min(t/e,1),d=u-c*u;return`
            <div class="relative flex items-center justify-center" style="width: ${a}px; height: ${a}px;">
                <svg class="absolute" width="${a}" height="${a}"><circle stroke="currentColor" stroke-width="${s}" fill="transparent" r="${l}" cx="${a/2}" cy="${a/2}" class="text-${r}"/><circle stroke="currentColor" stroke-width="${s}" fill="transparent" r="${l}" cx="${a/2}" cy="${a/2}" class="text-${n}" stroke-dasharray="${u} ${u}" stroke-dashoffset="${d}"/></svg>
                <div class="absolute text-center"><p class="text-xl font-bold">${i||Math.round(c*100)+"%"}</p></div>
            </div>
        `},calorieDonut(t={},e={},a=116,s=11){let n=y=>Number.isFinite(Number(y))?Number(y):0,r=y=>Math.round(y).toLocaleString("ru-RU"),i=n(t.calories),l=n(e.target_calories),u=(a-s)/2,c=2*Math.PI*u,d=l>0?i/l:0,m=Math.max(0,Math.min(1,d)),h=c-m*c,p=l<=0?"text-surface-300 dark:text-zinc-700":d>=1?"text-rose-500 dark:text-rose-400":"text-amber-500 dark:text-amber-400",_=Math.round(l-i),b=l<=0?'<span class="text-[10px] font-semibold text-surface-400 dark:text-surface-500">\u0426\u0435\u043B\u044C \u043D\u0435 \u0437\u0430\u0434\u0430\u043D\u0430</span>':`<span class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${_<0?"bg-rose-500/15 text-rose-500 dark:text-rose-400":"bg-lime-500/15 text-lime-600 dark:text-lime-400"}">
                   ${_<0?`\u041F\u0435\u0440\u0435\u0431\u043E\u0440 ${r(-_)}`:`\u041E\u0441\u0442\u0430\u043B\u043E\u0441\u044C ${r(_)}`}
               </span>`;return`
            <div class="flex flex-col items-center shrink-0">
                <div class="relative flex items-center justify-center" style="width: ${a}px; height: ${a}px;">
                    <svg class="absolute inset-0 -rotate-90" width="${a}" height="${a}" aria-hidden="true">
                        <circle cx="${a/2}" cy="${a/2}" r="${u}" fill="transparent"
                                stroke="currentColor" stroke-width="${s}" class="text-surface-200 dark:text-white/10"/>
                        <circle cx="${a/2}" cy="${a/2}" r="${u}" fill="transparent"
                                stroke="currentColor" stroke-width="${s}" class="${p} transition-all duration-700 ease-out"
                                stroke-linecap="round"
                                stroke-dasharray="${c.toFixed(2)} ${c.toFixed(2)}"
                                stroke-dashoffset="${h.toFixed(2)}"/>
                    </svg>
                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                        <p class="text-lg font-bold leading-none text-surface-900 dark:text-zinc-100">${r(i)}</p>
                        <p class="text-[10px] text-surface-400 dark:text-surface-500 mt-0.5">\u0438\u0437 ${r(l)} \u043A\u043A\u0430\u043B</p>
                    </div>
                </div>
                <div class="mt-1.5">${b}</div>
            </div>
        `},mercedesComboRing(t={},e={},a=null,s=null,n=null,r=14){let i=typeof window<"u"&&Number.isFinite(window.innerWidth)?window.innerWidth:390,l=Number.isFinite(Number(s))&&Number(s)>0?Number(s):Math.round(Math.max(112,Math.min(160,i*.36)));s=l,n=Number.isFinite(Number(n))&&Number(n)>0?Number(n):Math.round(Math.max(14,Math.min(22,l*.143)));let u=x=>Number.isFinite(Number(x))?Number(x):0,c=x=>Math.round(x).toLocaleString("ru-RU"),d=x=>Math.max(0,Math.min(1,x)),m=u(t.calories),h=u(e.target_calories),p=[{key:"protein",label:"\u0411\u0435\u043B\u043A\u0438",icon:"protein",tone:"protein",position:"macro-label-protein",current:u(t.protein),target:u(e.target_protein)},{key:"fat",label:"\u0416\u0438\u0440\u044B",icon:"fat",tone:"fat",position:"macro-label-fat",current:u(t.fat),target:u(e.target_fat)},{key:"carbs",label:"\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B",icon:"carbs",tone:"carbs",position:"macro-label-carbs",current:u(t.carbs),target:u(e.target_carbs)}].map(x=>({...x,ratio:x.target>0?x.current/x.target:0,tone:Wt(x.key,x.current,x.target)})),_=h>0&&m>h,b=s/2,y=(s-n)/2,g=2*Math.PI*y,k=360/p.length,C=k-r,P=n/2/y*(180/Math.PI),z=Math.max(0,C-P*2),L=n*.6,q=165,N=[...new Set(p.map(x=>x.tone))],$=Object.fromEntries(N.map(x=>[x,`ring-${x}-${++Gt}`])),S=x=>{let I=x*Math.PI/180;return[b+y*Math.cos(I),b+y*Math.sin(I)]},j=(x,I)=>{if(I<=.05)return"";let[M,H]=S(x),[O,G]=S(x+I);return`M ${M.toFixed(2)} ${H.toFixed(2)} A ${y.toFixed(2)} ${y.toFixed(2)} 0 ${I>180?1:0} 1 ${O.toFixed(2)} ${G.toFixed(2)}`},f=(x,I,M,H=0)=>{let[O,G]=S(M),X=L/2;return`<svg x="${(O-X).toFixed(2)}" y="${(G-X).toFixed(2)}"
                             width="${L.toFixed(2)}" height="${L.toFixed(2)}" viewBox="0 0 24 24"
                             class="nutrition-ring__glyph nutrition-ring__glyph--${I}"
                             style="--nutr-delay: ${(H*.08).toFixed(2)}s"
                             fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
                             aria-hidden="true">${Qt[x.icon]}</svg>`},F=(x,I)=>{let H=q+I*k+r/2+P,O=d(x.ratio)*z,G=x.tone,X=j(H,z),ut=O/360*g>=n,V=$[G];return`
                <g>
                    ${X?`<path d="${X}" class="nutrition-ring__track" fill="none" stroke-width="${n}" stroke-linecap="round"/>`:""}
                    ${O>.05?`
                        <path d="${j(H,O)}" class="nutrition-ring__pill nutrition-ring__pill--${G}"
                              fill="none" stroke="url(#${V})" stroke-width="${n}" stroke-linecap="round"
                              pathLength="1" style="--nutr-pill-delay: ${(I*.08).toFixed(2)}s"/>
                    `:""}
                    ${ut?f(x,G,H+O,I):""}
                </g>
            `},Q=N.map(x=>`
            <linearGradient id="${$[x]}" class="nutrition-ring__gradient--${x}"
                            x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-opacity="0.95"></stop>
                <stop offset="100%" stop-opacity="1"></stop>
            </linearGradient>
        `).join(""),W=Math.max(5,Math.round(s*.05)),D=x=>S(q+x*k+r/2+C/2),E={protein:`top: ${D(0)[1].toFixed(2)}px;`,fat:`top: ${D(1)[1].toFixed(2)}px;`,carbs:`margin-left: ${(D(2)[0]-b).toFixed(2)}px;`},Z=a==null?"\u2014":(Number(a)/10).toFixed(1),R=x=>x.target>0?`${Math.round(d(x.ratio)*100)}%`:"\u2014",et=p.map(x=>{let I=x.tone;return`
                <div class="macro-label ${x.position}" style="${E[x.key]}" role="group"
                     aria-label="${o(x.label)} ${R(x)} \u043E\u0442 \u0446\u0435\u043B\u0438">
                    <span class="macro-label__value macro-label__value--${I}">${c(x.current)}<span class="macro-label__target">${x.target>0?`/ ${c(x.target)} \u0433`:" \u0433"}</span></span>
                    <span class="macro-label__name">
                        <span class="macro-label__dot macro-label__dot--${I}"></span>
                        ${this.nutrientInfoTrigger(x.key,x.label,"macro-label__name-text")}
                    </span>
                </div>
            `}).join("");return`
            <div class="nutrition-ring-container">
                <div class="relative flex items-center justify-center shrink-0 nutrition-ring-frame"
                     style="width: ${s}px; height: ${s}px; --ring-label-gap: ${W}px;">
                    <div class="nutrition-ring__aura" aria-hidden="true"></div>
                    <svg class="absolute inset-0" width="${s}" height="${s}" role="img"
                         aria-label="\u0411\u0435\u043B\u043A\u0438 ${R(p[0])}, \u0436\u0438\u0440\u044B ${R(p[1])}, \u0443\u0433\u043B\u0435\u0432\u043E\u0434\u044B ${R(p[2])}">
                        <defs>${Q}</defs>
                        ${p.map(F).join("")}
                    </svg>
                    <div class="nutrition-ring__center">
                        <span class="nutrition-ring__score ai-shimmer ai-shimmer--text"><svg class="nutrition-ring__spark" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/></svg>\u2726 \u0418\u0418 ${Z}<span class="opacity-60">/10</span></span>
                        <span class="nutrition-ring__calories tabular-nums ${_?"text-red-500 dark:text-red-400":"text-surface-900 dark:text-zinc-100"}">${c(m)}<span class="nutrition-ring__calories-target">/ ${c(h)} \u043A\u043A\u0430\u043B</span></span>
                    </div>
                    ${et}
                </div>
            </div>
        `},nutritionExtraMetrics(t={},e={}){let a=p=>Number.isFinite(Number(p))?Number(p):0,s=this.extraNutrientTargets(e),n=a(t.fiber),r=a(t.sugar),i=a(t.sodium),l=p=>Math.round(p).toLocaleString("ru-RU"),u=(p,_)=>{if(!_)return"";let b=p/_;return b>1?"low":b>=.85?"warn":""},c=(p,_)=>{if(!_)return"";let b=p/_;return b>1?"low":b<=.5?"good":"warn"},d=(p,_,b,y,g,k="")=>{let C=y>0?`<span class="nutrition-extras__target">/${l(y)} ${o(g)}</span>`:`<span class="nutrition-extras__target">${o(g)}</span>`;return`
                <span class="nutrition-extras__item">
                    <span class="nutrition-extras__label">
                        ${this.nutrientInfoTrigger(p,_,"nutrition-extras__label-text")}
                    </span>
                    <span class="nutrition-extras__value ${k?`nutrition-extras__value--${k}`:""}">${l(b)}${C}</span>
                </span>
            `},m=[],h=s.fiber&&n>=s.fiber?"good":"";return m.push(d("fiber","\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430",n,s.fiber,"\u0433",h)),m.push(d("sugar","\u0421\u0430\u0445\u0430\u0440",r,s.sugar,"\u0433",c(r,s.sugar))),m.push(d("sodium","\u041D\u0430\u0442\u0440\u0438\u0439",i,s.sodium,"\u043C\u0433",u(i,s.sodium))),`<div class="nutrition-extras" role="group" aria-label="\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430, \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0439 \u0441\u0430\u0445\u0430\u0440 \u0438 \u043D\u0430\u0442\u0440\u0438\u0439">${m.join("")}</div>`},sparkline(t,e=72,a="\u0414\u0438\u043D\u0430\u043C\u0438\u043A\u0430 \u0442\u043E\u043D\u043D\u0430\u0436\u0430 (\u043A\u0433)"){if(!t||t.length===0)return'<div class="text-xs text-surface-400 h-20 flex items-center justify-center">\u041D\u0435\u0442 \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A</div>';let s=t.map(f=>typeof f=="number"?{value:f,label:"",timestamp:null}:{value:f.value??f,label:f.label??"",timestamp:f.timestamp??f.date??null}),n=f=>Math.round(f).toLocaleString(),r=s.map(f=>Number(f.value)||0),i=Math.min(...r),l=Math.max(...r),u=l-i||1,c=r[r.length-1],d=r[0],m=c>d?"\u2191":c<d?"\u2193":"\u2192",h=c>d?"text-lime-600 dark:text-lime-400":c<d?"text-rose-500 dark:text-rose-400":"text-surface-500 dark:text-surface-400",p=r.length>1?r[r.length-2]:d,_=c-p,b=p!==0?Math.round(_/p*100):0,y=_!==0?`${_>0?"+":""}${n(_)} \u043A\u0433 (${b>0?"+":""}${b}%)`:"\u0431\u0435\u0437 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439",g=s[0].timestamp?new Date(s[0].timestamp).toLocaleDateString("ru-RU",{day:"numeric",month:"short"}):"",k=s[s.length-1].timestamp?new Date(s[s.length-1].timestamp).toLocaleDateString("ru-RU",{day:"numeric",month:"short"}):"",C=g&&k?`${g} \u2014 ${k}`:"",P=f=>85-(f-i)/u*60,z=s.map((f,F)=>({x:s.length>1?5+F/(s.length-1)*90:50,y:P(r[F])})),L=`sparkline-gradient-${++Ot}`,q=z[z.length-1],N=Lt(z),$=`${N} L ${q.x} 100 L ${z[0].x} 100 Z`,S=s.length===1?50:q.x,j=s.length===1?55:q.y;return`
            <div class="w-full text-surface-500 dark:text-zinc-200">
                <div class="pb-2 mb-2 border-b border-surface-200 dark:border-white/10">
                    <div class="text-xs text-surface-500 dark:text-surface-400 font-medium mb-1">${a}</div>
                    ${C?`<div class="text-[10px] text-surface-400 dark:text-surface-500 mb-1">${C} (${s.length} \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A)</div>`:""}
                    <div class="flex justify-between items-baseline flex-wrap gap-1">
                        <span class="text-[10px] text-surface-400 dark:text-surface-500 font-mono">${n(i)} \u043A\u0433</span>
                        <div class="flex items-center gap-1 flex-wrap">
                            <span class="text-xs text-surface-400 dark:text-surface-500">\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u044F\u044F:</span>
                            <span class="text-sm font-bold font-mono ${h}">${n(c)} ${m}</span>
                            <span class="text-[10px] text-surface-400 dark:text-surface-500">(${y})</span>
                        </div>
                        <span class="text-[10px] text-surface-400 dark:text-surface-500 font-mono">${n(l)} \u043A\u0433</span>
                    </div>
                </div>
                <div class="pt-2">
                    <div class="relative w-full">
                        <svg class="block w-full" width="100%" height="${e}" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <defs>
                                <linearGradient id="${L}" x1="0%" y1="100%" x2="0%" y2="0%">
                                    <stop offset="0%" stop-color="currentColor" stop-opacity="0.22"/>
                                    <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
                                </linearGradient>
                            </defs>
                            <g stroke="currentColor" stroke-opacity="0.10" stroke-width="0.5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke">
                                <line x1="0" y1="35" x2="100" y2="35"/>
                                <line x1="0" y1="65" x2="100" y2="65"/>
                            </g>
                            ${s.length===1?"":`
                                    <path d="${$}" fill="url(#${L})" stroke="none"/>
                                    <path d="${N}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
                                `}
                        </svg>
                        <div class="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-surface-50 dark:border-zinc-900 bg-surface-500 dark:bg-zinc-200 shadow-[0_0_4px_rgba(113,113,122,0.55)] dark:shadow-[0_0_8px_rgba(228,228,231,0.45)]" style="left: ${S}%; top: ${j}%;"></div>
                    </div>
                </div>
            </div>
        `},tonnageLineChart(t=[],{valueKey:e="tonnage_kg",height:a=128,emptyText:s="\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434"}={}){let n=(t||[]).filter(f=>f&&f[e]!==void 0&&f[e]!==null);if(n.length===0)return`<div class="text-xs text-surface-400 h-20 flex items-center justify-center">${o(s)}</div>`;let r=n.map(f=>Number(f[e])||0),i=Math.max(...r),l=Math.min(0,...r),u=i-l||1,c=r.reduce((f,F)=>f+F,0),d=100/n.length,m=10,h=90,p=r.map((f,F)=>({x:d*(F+.5),y:h-(f-l)/u*(h-m)})),_=`tonnage-area-${++Ut}`,b=Lt(p),y=p[0],g=p[p.length-1],k=`${b} L ${g.x.toFixed(2)} ${h} L ${y.x.toFixed(2)} ${h} Z`,C=n.length>14?5:6,P=Math.max(1,Math.ceil(n.length/C)),z=n.length-1,L=n.map((f,F)=>({x:p[F].x,y:p[F].y,label:String(f.label??f.key??""),value:r[F]})),q=L.map((f,F)=>`
            <div class="absolute inset-y-0 cursor-pointer" data-tonnage-hit="${F}"
                 style="left: ${(F*d).toFixed(2)}%; width: ${d.toFixed(2)}%;"></div>
        `).join(""),N=[];for(let f=0;f<z;f+=P){let F=p[f].x,Q=F<9?"translateX(0)":F>91?"translateX(-100%)":"translateX(-50%)";N.push(`
                <span class="absolute top-0 whitespace-nowrap text-[9.5px] leading-none tabular-nums text-surface-400 dark:text-surface-500 sm:text-[10px]"
                      style="left: ${F.toFixed(2)}%; transform: ${Q};">${o(String(n[f].label??""))}</span>
            `)}let $=L[z],S=`\u0417\u0430 \u043F\u0435\u0440\u0438\u043E\u0434: ${Math.round(c).toLocaleString("ru-RU")} \u043A\u0433`,j=`
            <div class="absolute left-0 top-0 bottom-0 w-16 flex flex-col justify-between pr-2 pointer-events-none">
                <span class="text-[9.5px] tabular-nums text-surface-400 dark:text-surface-500 text-right sm:text-[10px]">${i>0?Math.round(i).toLocaleString("ru-RU"):"0"} \u043A\u0433</span>
                <span class="text-[9.5px] tabular-nums text-surface-400 dark:text-surface-500 text-right sm:text-[10px]">${i>0?Math.round(i/2).toLocaleString("ru-RU"):"0"} \u043A\u0433</span>
                <span class="text-[9.5px] tabular-nums text-surface-400 dark:text-surface-500 text-right sm:text-[10px]">0 \u043A\u0433</span>
            </div>
        `;return`
            <div class="w-full select-none text-primary-600 dark:text-zinc-100" data-role="tonnage-chart" data-points='${o(JSON.stringify(L))}'>
                <div class="relative w-full touch-pan-y" style="height: ${a}px">
                    <div class="absolute left-0 top-0 bottom-0 w-16">${j}</div>
                    <svg class="block w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        <defs>
                            <linearGradient id="${_}" x1="0%" y1="100%" x2="0%" y2="0%">
                                <stop offset="0%" stop-color="currentColor" stop-opacity="0.26"/>
                                <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
                            </linearGradient>
                        </defs>
                        <g stroke="currentColor" stroke-opacity="0.10" stroke-width="0.5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke">
                            <line x1="0" y1="36" x2="100" y2="36"/>
                            <line x1="0" y1="63" x2="100" y2="63"/>
                        </g>
                        ${n.length>1?`
                            <path d="${k}" fill="url(#${_})" stroke="none"/>
                            <path d="${b}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
                        `:""}
                    </svg>

                    <div data-tonnage-guide class="pointer-events-none absolute inset-y-0 w-px bg-current transition-opacity duration-150"
                         style="left: ${g.x.toFixed(2)}%;"></div>
                    <div data-tonnage-marker class="pointer-events-none absolute w-2.5 h-2.5 rounded-full -translate-x-1/2 -translate-y-1/2 border-2 border-surface-50 dark:border-zinc-900 bg-primary-600 dark:bg-zinc-100 shadow-[0_0_6px_rgba(163,230,53,0.5)] transition-opacity duration-150"
                         style="left: ${g.x.toFixed(2)}%; top: ${g.y.toFixed(2)}%;"></div>

                    <div data-tonnage-surface class="absolute inset-0">${q}</div>
                </div>

                <div class="relative mt-1.5 h-3.5">${N.join("")}</div>

                <div class="mt-2 flex items-center justify-between gap-2 pl-16 text-[10.5px] text-surface-400 dark:text-surface-500 sm:text-[11px]">
                    <span data-tonnage-readout class="font-mono truncate" aria-live="polite">${o(S)}</span>
                    <span class="font-mono flex-shrink-0">${n.length>1?`\u041C\u0430\u043A\u0441: ${Math.round(i).toLocaleString("ru-RU")} \u043A\u0433`:""}</span>
                </div>
            </div>
        `},exerciseTrendChart(t=[],{unit:e="\u043A\u0433",currentSessionId:a=null,height:s=104}={}){let n=(Array.isArray(t)?t:[]).map(M=>({value:Number(M?.value),session_id:M?.session_id??null,timestamp:M?.timestamp??null})).filter(M=>Number.isFinite(M.value));if(n.length<2)return'<div class="history-trend-empty">\u041F\u043E\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u0434\u0430\u043D\u043D\u044B\u0445 \u0434\u043B\u044F \u0433\u0440\u0430\u0444\u0438\u043A\u0430 \u2014 \u044D\u0442\u043E \u043F\u0435\u0440\u0432\u0430\u044F \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0430 \u0441 \u0442\u0430\u043A\u0438\u043C \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442\u043E\u043C.</div>';let r=n.map(M=>M.value),i=Math.min(...r),l=Math.max(...r),u=l-i,c=u>0?u*.18:Math.max(1,Math.abs(l)*.08),d=Math.max(0,i-c),h=l+c-d||1,p=320,_=Math.max(72,Number(s)||104),b=34,y=10,g=12,k=22,C=p-b-y,P=_-g-k,z=M=>b+M/(n.length-1)*C,L=M=>g+(1-(M-d)/h)*P,q=n.map((M,H)=>({...M,x:z(H),y:L(M.value)})),N=q.map((M,H)=>`${H===0?"M":"L"} ${M.x.toFixed(2)} ${M.y.toFixed(2)}`).join(" "),$=(_-k).toFixed(2),S=`${N} L ${q[q.length-1].x.toFixed(2)} ${$} L ${q[0].x.toFixed(2)} ${$} Z`,j=n.findIndex(M=>a!=null&&M.session_id!=null&&String(M.session_id)===String(a));j<0&&(j=n.length-1);let f=M=>{let H=Math.round(M*10)/10;return Math.abs(H-Math.round(H))<.05?Math.round(H).toLocaleString("ru-RU"):H.toFixed(1).replace(".",",")},F=M=>{if(!M)return"";let H=new Date(M);return Number.isNaN(H.getTime())?"":H.toLocaleDateString("ru-RU",{day:"numeric",month:"short"}).replace(".","")},Q=u>0?[{value:l,y:L(l)},{value:(l+i)/2,y:L((l+i)/2)},{value:i,y:L(i)}]:[{value:l,y:L(l)}],W=F(n[0].timestamp),D=F(n[n.length-1].timestamp),E=[0];n.length>=5&&E.push(Math.round((n.length-1)/2)),E.push(n.length-1);let Z=[...new Set(E)].map(M=>{let H=q[M],O=F(H.timestamp);if(!O)return"";let G=M===0?"start":M===n.length-1?"end":"middle";return`<text class="history-trend-label" x="${H.x.toFixed(2)}" y="${(_-5).toFixed(2)}" text-anchor="${G}">${o(O)}</text>`}).join(""),R=`exercise-trend-area-${++Vt}`,et=q[j],x=f(n[j].value),I=`\u0414\u0438\u043D\u0430\u043C\u0438\u043A\u0430: ${f(n[0].value)} \u2014 ${f(n[n.length-1].value)} ${e}, \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A: ${n.length}`;return`
            <div class="history-trend-chart">
                <svg class="history-trend-chart__svg" viewBox="0 0 ${p} ${_}" role="img" aria-label="${o(I)}">
                    <defs>
                        <linearGradient id="${R}" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" class="history-trend-area-stop" stop-opacity="0.28"/>
                            <stop offset="100%" class="history-trend-area-stop" stop-opacity="0"/>
                        </linearGradient>
                    </defs>
                    ${Q.map(M=>`
                        <line class="history-trend-grid" x1="${b}" x2="${p-y}" y1="${M.y.toFixed(2)}" y2="${M.y.toFixed(2)}"/>
                        <text class="history-trend-axis" x="${b-6}" y="${(M.y+3).toFixed(2)}" text-anchor="end">${o(f(M.value))}</text>
                    `).join("")}
                    <line class="history-trend-current-line" x1="${et.x.toFixed(2)}" x2="${et.x.toFixed(2)}" y1="${g}" y2="${(_-k).toFixed(2)}"/>
                    <path class="history-trend-area" d="${S}" fill="url(#${R})"/>
                    <path class="history-trend-line" d="${N}"/>
                    ${q.map((M,H)=>H===j?`<circle class="history-trend-dot-halo" cx="${M.x.toFixed(2)}" cy="${M.y.toFixed(2)}" r="7"/>
                           <circle class="history-trend-dot history-trend-dot--current" cx="${M.x.toFixed(2)}" cy="${M.y.toFixed(2)}" r="3.6"/>`:`<circle class="history-trend-dot" cx="${M.x.toFixed(2)}" cy="${M.y.toFixed(2)}" r="2.2"/>`).join("")}
                    ${Z}
                </svg>
                <span class="sr-only">\u0422\u0435\u043A\u0443\u0449\u0435\u0435 \u0437\u043D\u0430\u0447\u0435\u043D\u0438\u0435: ${o(x)} ${o(e)}</span>
            </div>
        `}};var Ft=/(\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(\s?(?:ккал|мг|кг|мл|г)(?![а-яё])|\s?%)?/gi,Bt=[{metric:"protein",re:/бел[ок]/i},{metric:"fat",re:/жир/i},{metric:"carbs",re:/углевод/i},{metric:"fiber",re:/клетчат/i},{metric:"sugar",re:/сахар/i},{metric:"sodium",re:/натри/i}];function Zt(t){let e=String(t).replace(/[ \u00A0\u202F]/g,"").replace(",","."),a=Number(e);return Number.isFinite(a)?a:NaN}function Yt(t,e){if(!e||typeof e!="object")return 0;let a=i=>Number.isFinite(Number(i))?Number(i):0,s=a(e.target_calories),n={calories:e.target_calories,protein:e.target_protein??e.target_protein_g,fat:e.target_fat??e.target_fat_g,carbs:e.target_carbs??e.target_carbs_g,fiber:e.target_fiber_g??e.target_fiber,sugar:e.target_sugar_g??e.target_sugar,sodium:e.target_sodium_mg??e.target_sodium},r=a(n[t]);return r>0||(t==="sugar"&&s>0?r=Math.round(s*.1/4):t==="fiber"&&s>0?r=Math.max(Math.round(s/1e3*14),25):t==="sodium"&&(r=2e3)),r}function Kt(t,e,a){if(!Number.isFinite(e)||!Number.isFinite(a)||a<=0)return"neutral";let s=e/a;switch(t){case"protein":return s>=.95?"good":s<.7?"bad":"neutral";case"fiber":return s>=.85?"good":s<.5?"bad":"neutral";case"calories":return s>1.001||s<.7?"bad":"neutral";case"fat":case"carbs":case"sugar":case"sodium":return s>1.001?"bad":"neutral";default:return"neutral"}}function Xt(t){let e=t.split(/[.!?]/).pop().replace(/\s+/g," ").trimEnd();return/(?:^|\s)на$|(?:^|\s)(?:на|около|примерно)$/i.test(e)}function At(t){let e=t.split(/[.!?]/).pop().replace(/\s+/g," ").trimEnd();return[/\/$/,/(?:^|\s)из(?:\s+[а-яё]+){0,3}$/i,/(?:^|\s)вместо(?:\s+[а-яё]+){0,2}$/i,/(?:^|\s)норм[а-я]*$/i,/(?:^|\s)норм[а-я]*(?:\s*[-—–:,]\s*|\s+в\s+)$/i,/(?:^|\s)лимит[а-я]*$/i,/(?:^|\s)цел[иь]$/i,/(?:^|\s)цели\s+в$/i].some(s=>s.test(e.slice(-40)))}function Jt(t){let e=t.slice(-70),a=null;for(let s of Bt){let n=new RegExp(s.re.source,"gi"),r=[...e.matchAll(n)];if(!r.length)continue;let i=r[r.length-1],l=i.index+i[0].length,u=e.length-l;(!a||u<a.distance)&&(a={metric:s.metric,distance:u})}return a}function te(t){let e=t.slice(0,30).split(/[,.;:!?]/)[0],a=null;for(let s of Bt){let r=new RegExp(s.re.source,"i").exec(e);if(!r)continue;let i=r.index;(!a||i<a.distance)&&(a={metric:s.metric,distance:i})}return a}function ee(t,e,a){let s=t.split(/[.!?]/).pop(),n=Jt(s);if(a)return n?.metric||null;let r=te(e);return n&&r?n.distance<=r.distance?n.metric:r.metric:n?.metric||r?.metric||null}function Tt(t,{totals:e,targets:a}={}){let s=String(t??"");if(!s)return[];let n=[],r=0,i=new RegExp(Ft.source,Ft.flags);for(let l of s.matchAll(i)){let u=l.index??0,c=String(l[2]||"").trim().toLowerCase(),d=Zt(l[1]);if(!c||!Number.isFinite(d))continue;let m=s.slice(0,u),h=s.slice(u+l[0].length),p=null;if(c==="\u043A\u043A\u0430\u043B"?p="calories":c==="\u043C\u0433"?p="sodium":c==="\u0433"&&(p=ee(m,h,At(m))),!p)continue;u>r&&n.push({type:"text",text:s.slice(r,u)});let _=At(m),b=Yt(p,a),y=_?"target":Xt(m)?"neutral":Kt(p,d,b);n.push({type:"number",text:l[0],tone:y,metric:p,value:d}),r=u+l[0].length}return r<s.length&&n.push({type:"text",text:s.slice(r)}),n}var St={breakfast:{label:"\u0417\u0430\u0432\u0442\u0440\u0430\u043A",icon:"sunrise",iconPath:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 4v4"/>'},lunch:{label:"\u041E\u0431\u0435\u0434",icon:"utensils",iconPath:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 2v20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 2v20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 2v20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 10h20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 14h20"/>'},dinner:{label:"\u0423\u0436\u0438\u043D",icon:"moon",iconPath:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 8a2 2 0 0 0 0-4 2 2 0 0 0-4 0 2 2 0 0 0 4 0Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 8h20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 16V12a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4"/>'},snack:{label:"\u041F\u0435\u0440\u0435\u043A\u0443\u0441",icon:"cookie",iconPath:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v.01"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12v.01"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 12v.01"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 16v.01"/>'}},ae={edit:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 20h4l10.5-10.5a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.5 6.5l4 4"/>',trash:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 4h4"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 7l1 13h10l1-13"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 11v6"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 11v6"/>',retry:'<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.25 9v3.046a2.25 2.25 0 1 1-1.5 0V9h1.5z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18.75 9c0 4.877-3.82 8.867-8.75 9.646A9 9 0 0 1 4.5 7.318a8.96 8.96 0 0 1 14.25 1.69z"/>'},se={kind:{label:"\u0414\u043E\u0431\u0440\u044B\u0439 \u043D\u0443\u0442\u0440\u0438\u0446\u0438\u043E\u043B\u043E\u0433"},strict:{label:"\u0421\u0442\u0440\u043E\u0433\u0438\u0439 \u0442\u0440\u0435\u043D\u0435\u0440"},sarcastic:{label:"\u0421\u0430\u0440\u043A\u0430\u0441\u0442\u0438\u0447\u043D\u044B\u0439 \u043D\u0443\u0442\u0440\u0438\u0446\u0438\u043E\u043B\u043E\u0433"},jarvis:{label:"J.A.R.V.I.S."},mentor:{label:"\u041D\u0430\u0441\u0442\u0430\u0432\u043D\u0438\u043A"},motivator:{label:"\u041C\u043E\u0442\u0438\u0432\u0430\u0442\u043E\u0440"},scientist:{label:"\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A"},custom:{label:"\u0412\u0430\u0448 \u0441\u0442\u0438\u043B\u044C"}},Pt={mealTypeLabel(t){return St[t]?.label||"\u041F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438"},mealTypeIcon(t,e="w-4 h-4"){let a=St[t]?.iconPath||St.lunch.iconPath;return`<svg class="${e}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${a}</svg>`},mealActionIcon(t,e="w-3.5 h-3.5"){let a=ae[t];return a?`<svg class="${e}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${a}</svg>`:""},mealQualityMeta(t){let e=Number(t);return!Number.isFinite(e)||e<=0?{tone:"none",label:""}:e>=8?{tone:"good",label:"\u0425\u043E\u0440\u043E\u0448\u0438\u0439 \u0432\u044B\u0431\u043E\u0440"}:e>=6?{tone:"ok",label:"\u041D\u043E\u0440\u043C\u0430\u043B\u044C\u043D\u044B\u0439 \u0432\u044B\u0431\u043E\u0440"}:e>=4?{tone:"warn",label:"\u0421\u043F\u043E\u0440\u043D\u044B\u0439 \u0432\u044B\u0431\u043E\u0440"}:{tone:"low",label:"\u041D\u0435 \u043B\u0443\u0447\u0448\u0438\u0439 \u0432\u044B\u0431\u043E\u0440"}},qualityBadge(t){let e=K.qualityScoreFromAI(t),s=`meal-card-quality meal-card-quality--${this.mealQualityMeta(e).tone} inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums font-medium`;return e===null?`<span class="${s}" aria-label="\u0418\u0418-\u043A\u0430\u0447\u0435\u0441\u0442\u0432\u043E \u043D\u0435 \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u0430\u043D\u043E">\u2726 \u0418\u0418 \u2014<span class="opacity-60">/10</span></span>`:`<span class="${s}" aria-label="\u0418\u0418-\u043A\u0430\u0447\u0435\u0441\u0442\u0432\u043E ${e} \u0438\u0437 10">\u2726 \u0418\u0418 ${e}<span class="opacity-60">/10</span></span>`},extraNutrientTargets(t={}){let e=Number(t.target_calories)||0,a=i=>{let l=Number(i);return Number.isFinite(l)&&l>0?l:null},s=a(t.target_fiber_g??t.target_fiber),n=a(t.target_sugar_g??t.target_sugar),r=a(t.target_sodium_mg??t.target_sodium);return{fiber:s??(e>0?Math.max(Math.round(e/1e3*14),25):0),sugar:n??(e>0?Math.round(e*.1/4):0),sodium:r??2e3}},mealGoalStatus(t,e){if(!t||!e)return null;let a=e.targets||{},s=e.after||{},n=g=>Number.isFinite(Number(g))?Number(g):0,r=g=>String(Math.round(n(g))),i=n(a.target_calories),l=n(a.target_protein),u=n(a.target_fat),c=n(a.target_carbs);if(!i&&!l&&!u&&!c)return null;let d=[],m=(g,k,C,P)=>{!k||!Number.isFinite(P)||d.push({label:g,limit:k,unit:C,value:P,ratio:P/k})},h=this.extraNutrientTargets(a);m("\u041A\u0430\u043B\u043E\u0440\u0438\u0438",i,"\u043A\u043A\u0430\u043B",n(s.calories)),m("\u0416\u0438\u0440\u044B",u,"\u0433",n(s.fat)),m("\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B",c,"\u0433",n(s.carbs)),h.sugar&&m("\u0421\u0430\u0445\u0430\u0440",h.sugar,"\u0433",n(s.sugar)),m("\u041D\u0430\u0442\u0440\u0438\u0439",h.sodium,"\u043C\u0433",n(s.sodium));let p=g=>g.slice().sort((k,C)=>C.ratio-k.ratio)[0],_=d.filter(g=>g.ratio>1).sort((g,k)=>k.ratio-g.ratio);if(_.length)return{tone:"low",label:"\u0412\u044B\u0448\u0435 \u043D\u043E\u0440\u043C\u044B",detail:_.map(k=>k.label.toLowerCase()).join(" \xB7 ")};let b=p(d.filter(g=>g.label!=="\u041A\u0430\u043B\u043E\u0440\u0438\u0438"&&g.ratio>=.85));if(b)return{tone:"warn",label:"\u041F\u043E\u0447\u0442\u0438 \u043B\u0438\u043C\u0438\u0442",detail:`${b.label.toLowerCase()} ${r(b.value)} \u0438\u0437 ${r(b.limit)} ${b.unit} \xB7 \u043E\u0441\u0442\u0430\u043B\u043E\u0441\u044C ${r(Math.max(0,b.limit-b.value))} ${b.unit}`};let y=[];return i&&y.push(`${r(Math.max(0,i-n(s.calories)))} \u043A\u043A\u0430\u043B`),l&&y.push(`${r(Math.max(0,l-n(s.protein)))} \u0433 \u0431\u0435\u043B\u043A\u0430`),{tone:"good",label:"\u0412 \u0440\u0430\u043C\u043A\u0430\u0445 \u0446\u0435\u043B\u0438",detail:y.length?`\u043E\u0441\u0442\u0430\u043B\u043E\u0441\u044C ${y.join(" \xB7 ")}`:"\u0434\u043D\u0435\u0432\u043D\u044B\u0435 \u043B\u0438\u043C\u0438\u0442\u044B \u043D\u0435 \u043F\u0440\u0435\u0432\u044B\u0448\u0435\u043D\u044B"}},mealAdviceIcon(t){let e={good:'<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',warn:'<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',low:'<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',neutral:'<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2Z"/>'};return`<svg class="meal-card-verdict__advice-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${e[t]||e.neutral}</svg>`},mealGoalRow(t){return t?`
            <div class="meal-card-goal meal-card-goal--${t.tone}">
                ${this.mealAdviceIcon(t.tone)}
                <span class="meal-card-goal__label">${o(t.label)}</span>
                <span class="meal-card-goal__detail">${o(t.detail)}</span>
            </div>
        `:""},mealExtraNutrients(t,e){if(!t)return"";let a=this.extraNutrientTargets(e?.targets||{}),s=c=>{if(c==null||c==="")return null;let d=Number(c);return Number.isFinite(d)?d:null},n=(c,d)=>{let m=d==="\u043C\u0433"?Math.round(c):Math.round(c*10)/10;return`${Number.isInteger(m)?String(m):m.toFixed(1).replace(".",",")} ${d}`},r=[],i=s(t.fiber_g);if(i!==null){let c="",d="";if(a.fiber>0){let m=i/a.fiber;m<.2?(c="\u043C\u0430\u043B\u043E",d="low"):m<.85?(c="\u043C\u0430\u043B\u043E",d="warn"):(c="\u043D\u043E\u0440\u043C\u0430",d="good")}r.push({label:"\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430",value:i,unit:"\u0433",target:a.fiber>0?a.fiber:null,status:c,tone:d,title:"\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430 \u0432 \u044D\u0442\u043E\u043C \u0431\u043B\u044E\u0434\u0435. \u041D\u043E\u0440\u043C\u0430 \u0437\u0430 \u0434\u0435\u043D\u044C: 14 \u0433 \u043D\u0430 1000 \u043A\u043A\u0430\u043B"})}let l=s(t.sugar_g);if(l!==null){let c="",d="";if(a.sugar>0){let m=l/a.sugar;m>1?(c="\u043F\u0435\u0440\u0435\u0431\u043E\u0440",d="low"):m>=.35?(c="\u043C\u043D\u043E\u0433\u043E",d="warn"):(c="\u043D\u0435\u043C\u043D\u043E\u0433\u043E",d="")}r.push({label:"\u0421\u0430\u0445\u0430\u0440",value:l,unit:"\u0433",target:a.sugar>0?a.sugar:null,status:c,tone:d,title:"\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0439 (\u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0439) \u0441\u0430\u0445\u0430\u0440 \u0432 \u044D\u0442\u043E\u043C \u0431\u043B\u044E\u0434\u0435"})}let u=s(t.sodium_mg);if(u!==null){let c="",d="";if(a.sodium>0){let m=u/a.sodium;m>1?(c="\u043F\u0435\u0440\u0435\u0431\u043E\u0440",d="low"):m>=.25?(c="\u043C\u043D\u043E\u0433\u043E",d="warn"):(c="\u043D\u0435\u043C\u043D\u043E\u0433\u043E",d="")}r.push({label:"\u041D\u0430\u0442\u0440\u0438\u0439",value:u,unit:"\u043C\u0433",target:a.sodium>0?a.sodium:null,status:c,tone:d,title:"\u041D\u0430\u0442\u0440\u0438\u0439 \u0432 \u044D\u0442\u043E\u043C \u0431\u043B\u044E\u0434\u0435. \u0412\u0435\u0440\u0445\u043D\u044F\u044F \u0433\u0440\u0430\u043D\u0438\u0446\u0430 \u0437\u0430 \u0434\u0435\u043D\u044C"})}return r.length?`
            <div class="meal-card-nutrients">
                <p class="meal-card-nutrients__title">\u041F\u0438\u0449\u0435\u0432\u0430\u044F \u0446\u0435\u043D\u043D\u043E\u0441\u0442\u044C</p>
                <div class="meal-card-nutrients__grid">
                    ${r.map(c=>`
                        <div class="meal-card-nutrient ${c.tone?`meal-card-nutrient--${c.tone}`:""}"${c.title?` title="${o(c.title)}"`:""}>
                            <div class="meal-card-nutrient__head">
                                <span class="meal-card-nutrient__label">${o(c.label)}</span>
                                ${c.status?`<span class="meal-card-nutrient__status">${o(c.status)}</span>`:""}
                            </div>
                            <span class="meal-card-nutrient__value">${o(n(c.value,c.unit))}${c.target?`<span class="meal-card-nutrient__target"> / ${o(n(c.target,c.unit))}</span>`:""}</span>
                        </div>
                    `).join("")}
                </div>
            </div>
        `:""},qualityMetrics(t,{limit:e=3}={}){if(!t)return"";let a=[];try{a=JSON.parse(t)}catch{return`<p class="meal-card-ai__text text-white/70">${o(t)}</p>`}if(!Array.isArray(a)||a.length===0)return"";let s=10;return`
            <div class="meal-card-metrics">
                ${a.slice(0,e).map(r=>{let i=Math.max(0,Math.min(s,Number(r.score)||0)),l=i/s>=.8?"good":i/s>=.6?"mid":"low",u=Number.isInteger(i)?String(i):i.toFixed(1);return`
                        <span class="meal-card-metric meal-card-metric--${l}" title="${o(r.label||"\u041C\u0435\u0442\u0440\u0438\u043A\u0430")}: ${u} \u0438\u0437 10">
                            <span class="meal-card-metric__name">${o(r.label||"\u041C\u0435\u0442\u0440\u0438\u043A\u0430")}</span>
                            <span class="meal-card-metric__score">${u}<span class="meal-card-metric__out">/10</span></span>
                        </span>
                    `}).join("")}
            </div>
        `},personaBadge(t){let e=String(t??"").trim().toLowerCase(),a=se[e];return a?`<span class="meal-card-persona" role="note" title="\u0421\u0442\u0438\u043B\u044C \u043D\u0443\u0442\u0440\u0438\u0446\u0438\u043E\u043B\u043E\u0433\u0430: ${o(a.label)}"><span class="meal-card-persona__dot" aria-hidden="true"></span><span class="truncate">${o(a.label)}</span></span>`:""},mealMacroRing(t,{size:e=44,stroke:a=4}={}){let s=g=>Number.isFinite(Number(g))?Number(g):0,n=Math.round(s(t?.protein_g??t?.protein)),r=Math.round(s(t?.fat_g??t?.fat)),i=Math.round(s(t?.carbs_g??t?.carbs)),l=Math.round(s(t?.calories)),u=e/2,c=(e-a)/2,d=2*Math.PI*c,m=[{tone:"protein",value:n*4},{tone:"fat",value:r*9},{tone:"carbs",value:i*4}],h=m.reduce((g,k)=>g+k.value,0),p=h<=0,_=0,b=p?"":m.map(g=>{let k=g.value/h,C=k*d,P=_*360+172;return _+=k,C<=.05?"":`<circle class="meal-macro-ring__arc meal-macro-ring__arc--${g.tone}"
                            cx="${u}" cy="${u}" r="${c}" fill="none" stroke-width="${a}"
                            stroke-linecap="round" stroke-dasharray="${C.toFixed(2)} ${d.toFixed(2)}"
                            transform="rotate(${P.toFixed(2)} ${u} ${u})"/>`}).join(""),y=p?"\u2014":l.toLocaleString("ru-RU");return`
            <span class="meal-macro-ring${p?" meal-macro-ring--empty":""}" style="width: ${e}px; height: ${e}px;">
                <svg viewBox="0 0 ${e} ${e}" width="${e}" height="${e}" aria-hidden="true">
                    <circle class="meal-macro-ring__track" cx="${u}" cy="${u}" r="${c}" fill="none" stroke-width="${a}"/>
                    ${b}
                </svg>
                <span class="meal-macro-ring__center">
                    <span class="meal-macro-ring__center-value">${o(y)}</span>
                </span>
            </span>
        `},mealMacroCluster(t,{size:e=44}={}){let a=d=>Number.isFinite(Number(d))?Number(d):0,s=Math.round(a(t?.protein_g??t?.protein)),n=Math.round(a(t?.fat_g??t?.fat)),r=Math.round(a(t?.carbs_g??t?.carbs)),l=s+n+r<=0,c=[{tone:"protein",letter:"\u0411",value:s},{tone:"fat",letter:"\u0416",value:n},{tone:"carbs",letter:"\u0423",value:r}].map(d=>`
            <span class="meal-macro-label meal-macro-label--${d.tone}">
                <span class="meal-macro-label__dot meal-macro-label__dot--${d.tone}" aria-hidden="true"></span><span class="meal-macro-label__text">${o(`${d.letter} ${l?"\u2014":`${d.value}\u0433`}`)}</span>
            </span>`).join("");return`
            <span class="meal-macro-cluster" role="img"
                  aria-label="\u0411\u0435\u043B\u043A\u0438 ${l?"\u2014":s}, \u0436\u0438\u0440\u044B ${l?"\u2014":n}, \u0443\u0433\u043B\u0435\u0432\u043E\u0434\u044B ${l?"\u2014":r}, \u0433\u0440\u0430\u043C\u043C\u044B">
                ${this.mealMacroRing(t,{size:e})}
                <span class="meal-macro-cluster__legend">${c}</span>
            </span>
        `},dailySummaryProse(t,e={}){let a=Tt(t,e);return a.length?a.map(s=>s.type==="number"?`<span class="daily-summary__num daily-summary__num--${s.tone}">${o(s.text)}</span>`:o(s.text)).join(""):""},dailySummaryMetrics(t,e){if(!t||!e)return[];let a=d=>Number.isFinite(Number(d))?Number(d):0,s=d=>Math.round(a(d)).toLocaleString("ru-RU"),n=a(e.target_calories),r=a(e.target_protein??e.target_protein_g),i=a(e.target_fat??e.target_fat_g),l=a(e.target_carbs??e.target_carbs_g);if(!n&&!r&&!i&&!l)return[];let u=this.extraNutrientTargets(e);return[{key:"calories",label:"\u041A\u043A\u0430\u043B",value:a(t.calories),target:n,unit:"",kind:"limit"},{key:"protein",label:"\u0411\u0435\u043B\u043A\u0438",value:a(t.protein_g),target:r,unit:"\u0433",kind:"protein"},{key:"fat",label:"\u0416\u0438\u0440\u044B",value:a(t.fat_g),target:i,unit:"\u0433",kind:"limit"},{key:"carbs",label:"\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B",value:a(t.carbs_g),target:l,unit:"\u0433",kind:"limit"},{key:"fiber",label:"\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430",value:a(t.fiber_g),target:a(u.fiber),unit:"\u0433",kind:"fiber"},{key:"sugar",label:"\u0421\u0430\u0445\u0430\u0440",value:a(t.sugar_g),target:a(u.sugar),unit:"\u0433",kind:"limit"},{key:"sodium",label:"\u041D\u0430\u0442\u0440\u0438\u0439",value:a(t.sodium_mg),target:a(u.sodium),unit:"\u043C\u0433",kind:"limit"}].filter(d=>d.target>0).map(d=>{let m=d.value/d.target,h=Math.round((m-1)*100),p="0%";h>0?p=`+${h}%`:h<0&&(p=`\u2212${Math.abs(h)}%`);let _="neutral",b=!1,y=!1;d.kind==="protein"?m>1.001?(_="good",b=!0):(b=m>=.85,_=m<.7?"warn":"neutral"):d.kind==="fiber"?m>=1?(_="good",b=!0):(b=m>=.85,_=m<.5?"warn":"neutral"):m>1.001?(_=m>=1.25?"bad":"warn",y=!0):d.key==="calories"&&m<.7?_="warn":b=!0;let g=Math.max(d.value,d.target*1.1)||1,k=Math.max(0,Math.min(100,d.value/g*100)),C=Math.max(0,Math.min(100,d.target/g*100)),P=`${s(d.value)}${d.unit&&d.key!=="sodium"?` ${d.unit}`:""}`,z=`\u0438\u0437 ${s(d.target)}${d.unit?` ${d.unit}`:""}`;return{...d,ratio:m,inNorm:b,countsAsOver:y,deltaText:p,tone:_,fillPct:k,normPct:C,valueText:P,targetText:z}})},dailySummaryStatus(t=[]){let e=Array.isArray(t)?t:[],a=e.length;if(!a)return null;let s=e.filter(i=>i.countsAsOver).length,n=e.filter(i=>!i.inNorm).length,r=a%10===1&&a%100!==11?"\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u044F":"\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u0435\u0439";return s>0?{tone:"low",label:"\u0412\u044B\u0448\u0435 \u043D\u043E\u0440\u043C\u044B",meta:`${s} \u0438\u0437 ${a} ${r}`}:n>0?{tone:"warn",label:"\u041D\u0435\u0434\u043E\u0431\u043E\u0440",meta:`${n} \u0438\u0437 ${a} ${r}`}:{tone:"good",label:"\u0412 \u0440\u0430\u043C\u043A\u0430\u0445 \u0446\u0435\u043B\u0438",meta:a>1?`\u0432\u0441\u0435 ${a} \u0432 \u043D\u043E\u0440\u043C\u0435`:"\u0432 \u043D\u043E\u0440\u043C\u0435"}},dailySummaryStatusIcon(t){return`<svg class="daily-summary__status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${t==="good"?'<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>':'<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>'}</svg>`},dailySummaryMetricRow(t){let e=t.countsAsOver?Math.max(0,t.fillPct-t.normPct):0,a=e>.05?`<span class="daily-summary__metric-over" style="left: ${t.normPct.toFixed(1)}%; width: ${e.toFixed(1)}%"></span>`:"";return`
            <div class="${`daily-summary__metric daily-summary__metric--${t.key}${t.countsAsOver?" daily-summary__metric--over":""}`}">
                <span class="daily-summary__metric-label">${o(t.label)}</span>
                <span class="daily-summary__metric-bar" aria-hidden="true">
                    <span class="daily-summary__metric-fill" style="width: ${t.fillPct.toFixed(1)}%"></span>
                    ${a}
                    <span class="daily-summary__metric-norm" style="left: ${t.normPct.toFixed(1)}%"></span>
                </span>
                <span class="daily-summary__metric-value"><b>${o(t.valueText)}</b> <span>${o(t.targetText)}</span></span>
                <span class="daily-summary__metric-delta daily-summary__metric-delta--${t.tone}">${o(t.deltaText)}</span>
            </div>`},dailySummaryMore(t=[]){let e=Array.isArray(t)?t:[];return e.length?`
            <details class="daily-summary__more">
                <summary class="daily-summary__more-btn">
                    <span class="daily-summary__more-main">
                        <svg class="daily-summary__more-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/></svg>
                        <span class="daily-summary__more-label daily-summary__more-more">\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u0435\u0435</span>
                        <span class="daily-summary__more-label daily-summary__more-less">\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C</span>
                    </span>
                    <svg class="daily-summary__more-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </summary>
                <div class="daily-summary__metrics">${e.map(s=>this.dailySummaryMetricRow(s)).join("")}</div>
            </details>`:""},dailySummaryCard(t={},{dateLabel:e="",allowGenerate:a=!1,generateLabel:s="\u0421\u0444\u043E\u0440\u043C\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0438\u0442\u043E\u0433 \u0434\u043D\u044F",targets:n=null,retry:r=!1}={}){let i=t?.available===!0,l=typeof t.summary_text=="string"?t.summary_text.trim():"",u=Number(t.overall_score),d=Number.isFinite(u)&&u>0?u.toFixed(1):null,m=typeof t.next_step=="string"?t.next_step.trim():"",h=i?this.dailySummaryMetrics(t.totals,n):[],p=i?this.dailySummaryStatus(h):null,_=`
            <div class="daily-summary__head flex items-center justify-between gap-2 min-w-0">
                <span class="daily-summary__title min-w-0 truncate">
                    \u0418\u0442\u043E\u0433 \u0434\u043D\u044F
                </span>
                ${e?`<span class="daily-summary__date min-w-0 truncate">\xB7 ${o(e)}</span>`:""}
                ${i&&d?`<span class="daily-summary__score ai-shimmer ai-shimmer--text inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">\u0418\u0418</span> ${d}<span class="opacity-60">/10</span></span>`:""}
                ${i?`<button type="button" data-action="regenerate-daily-summary" class="daily-summary__refresh btn-press"
                              aria-label="\u041F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u0430\u0442\u044C \u0438\u0442\u043E\u0433 \u0434\u043D\u044F" title="\u041F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u0430\u0442\u044C \u0438\u0442\u043E\u0433 \u0434\u043D\u044F">
                          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-2.64-6.36M21 3v6h-6"/></svg>
                      </button>`:""}
            </div>
        `;if(!i||!l){let g=typeof t.reason=="string"&&t.reason.trim()?t.reason.trim():"\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445 \u0437\u0430 \u0434\u0435\u043D\u044C",C=t?.generating===!0||t?.reason==="generating"||t?.reason==="\u0424\u043E\u0440\u043C\u0438\u0440\u0443\u0435\u043C \u0438\u0442\u043E\u0433 \u0434\u043D\u044F..."?"":a?`<button type="button" data-action="generate-daily-summary" class="daily-summary__generate btn-press">
                              <svg class="daily-summary__generate-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14"/></svg>
                              <span>${o(s)}</span>
                          </button>`:r?`<button type="button" data-action="load-daily-summary" class="daily-summary__generate btn-press">
                              <svg class="daily-summary__generate-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-2.64-6.36M21 3v6h-6"/></svg>
                              <span>\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C</span>
                          </button>`:"";return`
                <section class="daily-summary daily-summary--empty glass rounded-3xl" aria-label="\u0418\u0442\u043E\u0433 \u0434\u043D\u044F">
                    ${_}
                    <p class="daily-summary__empty">${o(g)}</p>
                    ${C}
                </section>
            `}let b=p?`
                <div class="daily-summary__status daily-summary__status--${p.tone}">
                    ${this.dailySummaryStatusIcon(p.tone)}
                    <span class="daily-summary__status-label">${o(p.label)}</span>
                    ${p.meta?`<span class="daily-summary__status-meta">\xB7 ${o(p.meta)}</span>`:""}
                </div>`:"",y=m?`
                <div class="daily-summary__next daily-summary__next--${p?.tone||"neutral"}">
                    ${this.mealAdviceIcon("neutral")}
                    <div class="daily-summary__next-body">
                        <span class="daily-summary__next-label">\u0421\u043E\u0432\u0435\u0442 \u043D\u0430 \u0437\u0430\u0432\u0442\u0440\u0430</span>
                        <p class="daily-summary__next-text">${o(m)}</p>
                    </div>
                </div>`:"";return`
            <section class="daily-summary glass rounded-3xl" aria-label="\u0418\u0442\u043E\u0433 \u0434\u043D\u044F">
                ${_}
                <div class="daily-summary__content">
                    ${b}
                    <p class="daily-summary__summary">${this.dailySummaryProse(l,{totals:t.totals,targets:n})}</p>
                    ${y}
                    ${this.dailySummaryMore(h)}
                </div>
            </section>
        `},aiWorkoutCard(t={},{allowAnalyze:e=!1,analyzeLabel:a="\u0420\u0430\u0437\u043E\u0431\u0440\u0430\u0442\u044C \u0441 \u0418\u0418",reanalyzeLabel:s="\u041F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u0430\u0442\u044C \u0440\u0430\u0437\u0431\u043E\u0440",busy:n=!1,title:r="\u0420\u0430\u0437\u0431\u043E\u0440 \u043E\u0442 \u0418\u0418-\u0442\u0440\u0435\u043D\u0435\u0440\u0430"}={}){let i=t?.available===!0,l=typeof t.ai_summary=="string"?t.ai_summary.trim():"",u=Number(t.overall_score),d=Number.isFinite(u)&&u>0?u.toFixed(1).replace(".",","):null,m=t?.limit||null,h=m&&m.allowed===!1&&typeof m.message=="string"&&m.message.trim()?`<p class="ai-workout__quota">${o(m.message.trim())}</p>`:"",p=`
            <div class="ai-workout__head">
                <span class="ai-workout__title">
                    <svg class="ai-workout__icon ai-shimmer" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/></svg>
                    ${o(r)}
                </span>
                <span class="ai-workout__meta">
                    ${t?.analyzed_at?`<span class="ai-workout__date">${o(K.formatDate(t.analyzed_at))}</span>`:""}
                    ${i&&d?`<span class="ai-workout__score ai-shimmer ai-shimmer--text"><span class="ai-workout__score-prefix">\u0418\u0418</span><span class="ai-workout__score-value">${d}</span><span class="ai-workout__score-max">/10</span></span>`:""}
                </span>
            </div>
        `,_=e?`<button type="button" data-action="analyze-workout-ai" class="ai-workout__analyze ai-shimmer btn-press${i?" ai-workout__analyze--secondary":""}"${n?" disabled":""}>
                  <svg class="ai-workout__analyze-icon${n?" animate-spin":""}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14"/></svg>
                  <span>${o(n?"\u0420\u0430\u0437\u0431\u0438\u0440\u0430\u0435\u043C...":i?s:a)}</span>
              </button>`:"";if(!i||!l){let w=typeof t?.reason=="string"&&t.reason.trim()?t.reason.trim():"\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0430 \u0435\u0449\u0451 \u043D\u0435 \u0440\u0430\u0437\u043E\u0431\u0440\u0430\u043D\u0430";return`
                <section class="ai-workout ai-workout--empty glass rounded-3xl" aria-label="${o(r)}">
                    ${p}
                    <p class="ai-workout__empty">${o(w)}</p>
                    ${h}
                    ${_}
                </section>
            `}let b=w=>typeof w=="string"?w.trim():"",y=w=>Array.isArray(w)?w.filter(Boolean):[],g=(()=>{let w=String(l||"").trim();if(!w)return[];let B=w.split(/\n{2,}/).map(J=>J.replace(/\s+/g," ").trim()).filter(Boolean);if(B.length>1)return B;let U=w.replace(/\s+/g," ").trim(),at=U.split(/(?<=[.!?…])\s+(?=[А-ЯЁA-Z«"0-9])/u);return at.length<=2?[U]:[at[0],at.slice(1).join(" ")]})(),k=w=>o(String(w??"").replace(/(\d+)\.(\d+)(?=\s?(?:кг|мин|сек|%|повтор|подход|раз))/gi,"$1,$2")),C=w=>{let B=o(w);return B=B.replace(/\b(\d+)\.(\d+)(?=\s?(?:кг|мин|сек|%|повтор|подход))/gi,"$1,$2"),B.replace(/(\d+(?:[.,]\d+)?(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s?(?:кг|мин|сек|%|повтор[а-яё]*|подход[а-яё]*|тренировк[а-яё]*))/gi,'<strong class="ai-workout__metric">$1</strong>')},P=g.length?`<div class="ai-workout__verdict">${g.map((w,B)=>`
                    <p class="${B===0?"ai-workout__lead":"ai-workout__para"}">${C(w)}</p>
                `).join("")}</div>`:"",z=w=>w?`<h4 class="ai-workout__section-label">${o(w)}</h4>`:"",L=(w,B)=>`
            <ul class="ai-workout__points ai-workout__points--${B}">
                ${w.map(U=>`
                    <li class="ai-workout__point">
                        <span class="ai-workout__point-marker" aria-hidden="true">${B==="bad"?'<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" d="M12 8v5m0 3.5h.01"/></svg>':B==="neutral"?'<svg fill="currentColor" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/></svg>':'<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>'}</span>
                        <span class="ai-workout__point-text">${k(U)}</span>
                    </li>
                `).join("")}
            </ul>
        `,q=(w,B,U)=>B.length?`<section class="ai-workout__section ai-workout__section--${U}">${z(w)}${L(B,U)}</section>`:"",N=y(t.positives),$=y(t.mistakes),S=y(t.highlights),j=b(t.comparison_analysis),f=b(t.recovery_advice),F=b(t.intensity_conclusions),Q=b(t.balance_analysis),W=w=>{let B=Number(w);return Number.isFinite(B)?Math.abs(B-Math.round(B))<.05?String(Math.round(B)):String(Math.round(B*10)/10).replace(".",","):"\u2014"},D=(w,B)=>w!=null&&B!=null?`${W(w)}\u2013${W(B)}`:"\u2014",E=w=>w==="within_target"?"is-within":w==="below_target"?"is-below":w==="above_target"?"is-above":"",Z=(w,B,U)=>{let at=Number(w)||0,J=Number(B)||0,rt=Number(U)||0;return at<J?"is-below":rt>0&&at>rt?"is-above":"is-within"},R=t.load_balance&&Array.isArray(t.load_balance.groups)&&t.load_balance.groups.length?t.load_balance:null,et=R?(()=>{let w=[];if(R.goal_label&&w.push(`\u0426\u0435\u043B\u044C: ${o(R.goal_label)}`),R.confidence){let T={high:"\u0432\u044B\u0441\u043E\u043A\u0430\u044F",medium:"\u0441\u0440\u0435\u0434\u043D\u044F\u044F",low:"\u043D\u0438\u0437\u043A\u0430\u044F"}[R.confidence]||R.confidence;w.push(`\u0414\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u043D\u043E\u0441\u0442\u044C: ${o(T)}`)}R.program_name&&w.push(`\u041F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u0430: ${o(R.program_name)}`);let B=({label:T,actual:pt,min:it,max:tt,statusClass:_t,unit:yt=""})=>{let wt=Number(pt)||0,dt=Number(tt)||0,v=dt>0?Math.max(4,Math.min(100,Math.round(wt/dt*100))):4;return`
                    <div class="ai-load-row ${_t}">
                        <span class="ai-load-row__group">${o(T)}</span>
                        <span class="ai-load-row__bar" aria-hidden="true"><span style="width: ${v}%"></span></span>
                        <span class="ai-load-row__value">
                            <strong>${W(pt)}</strong>
                            <span class="ai-load-row__target">/ ${D(it,tt)}${o(yt)}</span>
                        </span>
                    </div>
                `},U=R.groups.map(T=>B({label:T.muscle_group,actual:T.week_sets,min:T.week_target_min,max:T.week_target_max,statusClass:E(T.week_status)||Z(T.week_sets,T.week_target_min,T.week_target_max)})).join(""),at=R.groups.map(T=>B({label:T.muscle_group,actual:T.month_sets,min:T.month_target_min,max:T.month_target_max,statusClass:E(T.month_status)||Z(T.month_sets,T.month_target_min,T.month_target_max)})).join(""),J="",rt="";if(R.cardio&&R.cardio.minutes_7d!=null){let T=R.cardio,pt=Number(T.target_min)||0,it=Number(T.target_max)||0;J=B({label:"\u041A\u0430\u0440\u0434\u0438\u043E",actual:T.minutes_7d,min:T.target_min,max:T.target_max,statusClass:E(T.status)||Z(T.minutes_7d,pt,it),unit:" \u043C\u0438\u043D"});let tt=pt*4,_t=it*4;rt=B({label:"\u041A\u0430\u0440\u0434\u0438\u043E",actual:T.minutes_28d,min:tt,max:_t,statusClass:Z(T.minutes_28d,tt,_t),unit:" \u043C\u0438\u043D"})}return`
                <section class="ai-workout__section ai-load" aria-label="\u041D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u043C\u044B\u0448\u0435\u0447\u043D\u044B\u043C \u0433\u0440\u0443\u043F\u043F\u0430\u043C">
                    <div class="ai-load__head">
                        <div class="min-w-0">
                            ${z("\u041D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u043C\u044B\u0448\u0446\u0430\u043C")}
                            ${w.length?`<p class="ai-load__meta">${w.join(" \xB7 ")}</p>`:""}
                        </div>
                        <div class="ai-load__switch" role="tablist" aria-label="\u041F\u0435\u0440\u0438\u043E\u0434 \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438">
                            <button type="button" role="tab" data-ai-load-period="week" class="is-active" aria-selected="true">7 \u0434\u043D\u0435\u0439</button>
                            <button type="button" role="tab" data-ai-load-period="month" aria-selected="false">28 \u0434\u043D\u0435\u0439</button>
                        </div>
                    </div>
                    <div class="ai-load__panel" data-ai-load-panel="week" role="tabpanel">
                        ${U}
                        ${J}
                    </div>
                    <div class="ai-load__panel" data-ai-load-panel="month" role="tabpanel" hidden>
                        ${at}
                        ${rt}
                    </div>
                    <div class="ai-load__foot">
                        <span class="ai-load__legend">
                            <i class="is-within"></i>\u0432 \u043D\u043E\u0440\u043C\u0435
                            <i class="is-below"></i>\u043D\u0438\u0436\u0435
                            <i class="is-above"></i>\u0432\u044B\u0448\u0435
                        </span>
                        <span class="ai-load__hint">\u0421\u0442\u0438\u043C\u0443\u043B-\u043F\u043E\u0434\u0445\u043E\u0434\u044B: \u0446\u0435\u043B\u0435\u0432\u0430\u044F \u043C\u044B\u0448\u0446\u0430 1, \u0441\u0438\u043D\u0435\u0440\u0433\u0438\u0441\u0442 0,5</span>
                    </div>
                </section>
            `})():"",x=N.length?q("\u041F\u043E\u043B\u0443\u0447\u0438\u043B\u043E\u0441\u044C",N,"good"):S.length?q("\u0413\u043B\u0430\u0432\u043D\u043E\u0435",S,"neutral"):"",I=q("\u0427\u0442\u043E \u0443\u043B\u0443\u0447\u0448\u0438\u0442\u044C",$,"bad"),M=[["\u0421\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u0435",j,"blue"],["\u0422\u0435\u043C\u043F \u0438 \u0438\u043D\u0442\u0435\u043D\u0441\u0438\u0432\u043D\u043E\u0441\u0442\u044C",F,"amber"],["\u0411\u0430\u043B\u0430\u043D\u0441 \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438",Q,"violet"],["\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435",f,"lime"]].filter(([,w])=>w),H=M.length?`
            <section class="ai-workout__section ai-insights">
                ${z("\u0427\u0442\u043E \u0432\u0430\u0436\u043D\u043E \u0437\u043D\u0430\u0442\u044C")}
                <ul class="ai-insights__list">
                    ${M.map(([w,B,U])=>`
                        <li class="ai-insights__item ai-insights__item--${U}">
                            <span class="ai-insights__label">${o(w)}</span>
                            <p class="ai-insights__text">${k(B)}</p>
                        </li>
                    `).join("")}
                </ul>
            </section>
        `:"",O=(Array.isArray(t.recommendations)?t.recommendations:[]).filter(w=>w&&w.title&&w.text),G=O.length?`
            <section class="ai-workout__advice">
                <h4 class="ai-workout__section-label ai-workout__section-label--accent">\u0421\u043E\u0432\u0435\u0442 \u0442\u0440\u0435\u043D\u0435\u0440\u0430</h4>
                <ul class="ai-workout__advice-list">
                    ${O.map(w=>`
                        <li class="ai-workout__advice-item">
                            <span class="ai-workout__advice-icon" aria-hidden="true">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                            </span>
                            <span class="ai-workout__advice-body">
                                <strong class="ai-workout__advice-title">${k(w.title)}</strong>
                                <span class="ai-workout__advice-text">${k(w.text)}</span>
                            </span>
                        </li>
                    `).join("")}
                </ul>
            </section>
        `:"",X=y(t.next_workout_focus),ut=X.length?`
            <section class="ai-workout__section ai-workout__focus-wrap">
                ${z("\u0424\u043E\u043A\u0443\u0441 \u043D\u0430 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0439 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0435")}
                <ul class="ai-workout__focus-list">
                    ${X.map(w=>`
                        <li class="ai-workout__focus-item">
                            <span class="ai-workout__focus-check" aria-hidden="true">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                            </span>
                            <span>${k(w)}</span>
                        </li>
                    `).join("")}
                </ul>
            </section>
        `:"",V=G||ut,lt=[et,H,G?ut:""].filter(Boolean),ct=lt.length?`
            <details class="ai-workout__details">
                <summary class="ai-workout__details-summary">
                    <span class="ai-workout__details-icon" aria-hidden="true">
                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 19V5m0 10l5-4 4 3 7-6"/><path stroke-linecap="round" stroke-width="2" d="M4 19h16"/></svg>
                    </span>
                    <span class="ai-workout__details-copy">
                        <span class="ai-workout__details-title">\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u0430\u044F \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430</span>
                        <span class="ai-workout__details-hint">\u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u043C\u044B\u0448\u0446\u0430\u043C, \u0441\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u0435, \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435</span>
                    </span>
                    <span class="ai-workout__details-chevron" aria-hidden="true">
                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M6 9l6 6 6-6"/></svg>
                    </span>
                </summary>
                <div class="ai-workout__details-body">${lt.join("")}</div>
            </details>
        `:"",ht=x||I,gt=ht||V?`
            <div class="ai-workout__body ai-workout__body--main">
                ${ht?`<div class="ai-workout__feedback">${x}${I}</div>`:""}
                ${V}
            </div>
        `:"";return`
            <section class="ai-workout glass rounded-3xl" aria-label="${o(r)}">
                ${p}
                ${P}
                ${gt}
                ${ct}
                ${_}
            </section>
        `},bindAiWorkoutCard(t){let e=t?.classList?.contains("ai-workout")?t:t?.querySelector?.(".ai-workout");!e||e._aiWorkoutBound||(e._aiWorkoutBound=!0,e.querySelectorAll("[data-ai-load-period]").forEach(a=>{a.addEventListener("click",s=>{s.stopPropagation();let n=a.dataset.aiLoadPeriod==="month"?"month":"week";e.querySelectorAll("[data-ai-load-period]").forEach(r=>{let i=r.dataset.aiLoadPeriod===n;r.classList.toggle("is-active",i),r.setAttribute("aria-selected",i?"true":"false")}),e.querySelectorAll("[data-ai-load-panel]").forEach(r=>{r.hidden=r.dataset.aiLoadPanel!==n})})}))},aiWorkoutPlanBadge(t={}){if(!t)return"";let e=[t.sets?`${t.sets}\xD7${t.reps??"\u2014"}`:null,Number(t.weight_kg)>0?`${t.weight_kg} \u043A\u0433`:null].filter(Boolean).join(" \xB7 "),a=typeof t.focus=="string"?t.focus.trim():"",s=typeof t.motivation=="string"?t.motivation.trim():"";return!e&&!a&&!s?"":`
            <div class="ai-plan">
                ${e?`<span class="ai-plan__targets">${o(e)}</span>`:""}
                ${a?`<span class="ai-plan__focus">${o(a)}</span>`:""}
                ${s?`<span class="ai-plan__motivation">${o(s)}</span>`:""}
            </div>
        `},aiWorkoutPlanTip(t={}){let e=typeof t?.focus=="string"?t.focus.trim():"",a=typeof t?.motivation=="string"?t.motivation.trim():"";return!e&&!a?"":`<div class="ai-tip" data-ai-tip>${e?`<div class="ai-tip__focus">${o(e)}</div>`:""}${a?`<div class="ai-tip__motivation">${o(a)}</div>`:""}</div>`},failedSyncItem(t){let e=getFriendlyEndpointLabel(t.endpoint),a=t.error||"\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430",s=t.createdAt?new Date(t.createdAt).toLocaleString("ru-RU"):"\u2014",n=t.retryCount??0,r=t.id??"";return`
            <div class="failed-sync-item glass rounded-lg p-3 mb-2 nut-card-outline--danger" data-sync-item-id="${r}">
                <div class="flex items-start justify-between gap-2">
                    <div class="flex-1 min-w-0">
                        <p class="text-sm font-medium text-surface-900 dark:text-zinc-100">${o(e)}</p>
                        <p class="nut-status--failed inline-block rounded px-1.5 py-0.5 text-xs truncate mt-0.5">${o(a)}</p>
                        <p class="text-[10px] text-surface-500 mt-1">\u041F\u043E\u043F\u044B\u0442\u043E\u043A: ${n} \u2022 \u0412 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441: ${o(s)}</p>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button type="button" data-action="retry-failed-sync-item" data-sync-item-id="${r}"
                                class="btn-press glass-badge p-2 text-surface-600 dark:text-surface-300 hover:bg-lime-500/10 hover:text-lime-600 dark:hover:text-lime-400"
                                aria-label="\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044E" title="\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C">
                            ${this.mealActionIcon("retry","w-4 h-4")}
                        </button>
                        <button type="button" data-action="delete-failed-sync-item" data-sync-item-id="${r}"
                                class="btn-press glass-badge p-2 text-surface-600 dark:text-surface-300 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                                aria-label="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0438\u0437 \u043E\u0447\u0435\u0440\u0435\u0434\u0438" title="\u0423\u0434\u0430\u043B\u0438\u0442\u044C">
                            ${this.mealActionIcon("trash","w-4 h-4")}
                        </button>
                    </div>
                </div>
            </div>
        `},nutritionDashboardCard({title:t="\u041F\u0438\u0442\u0430\u043D\u0438\u0435",tabs:e="",body:a="",tone:s="neutral"}={}){return`
            <div class="nutrition-dashboard glass rounded-3xl p-3.5 shadow-xl${typeof s=="string"&&s!=="neutral"?` nutrition-dashboard--${s}`:""}" data-nutrition-tone="${o(s)}" role="region" aria-label="\u041F\u0430\u043D\u0435\u043B\u044C \u043F\u0438\u0442\u0430\u043D\u0438\u044F">
                <div class="flex items-center justify-between gap-2 mb-1.5">
                    <h3 class="text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider truncate">${o(t)}</h3>
                    ${e}
                </div>
                ${a}
            </div>
        `},periodTabs(t=[]){return`<div class="period-tabs" role="group" aria-label="\u041F\u0435\u0440\u0438\u043E\u0434">${t.map(a=>{let s=a.active,n=`period-tab ${a.icon?"period-tab--icon":""}`,r=a.icon?'<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8h13l-3-3M20 16H7l3 3"/></svg>':"";return`
                <button type="button" data-action="set-period" data-period="${o(a.value)}"
                        aria-pressed="${s}" aria-label="${o(a.ariaLabel||a.label||"")}"
                        class="${n}">${r}${a.label?`<span>${o(a.label)}</span>`:""}</button>
            `}).join("")}</div>`},addMealActionCard(){return`
            <button type="button" data-action="open-add-meal-modal" aria-label="\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438"
                    class="meal-add-pill btn-press w-full cursor-pointer">
                <span class="whitespace-nowrap">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438</span>
                <svg class="meal-add-pill__icon w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 8.4C11.2 7.3 9.8 6.9 8.6 7.4C6.4 8.2 4.9 10.2 4.9 12.6C4.9 16.4 7.4 19.7 10.2 20.3C11 20.5 11.8 20.2 12 19.6C12.2 20.2 13 20.5 13.8 20.3C16.6 19.7 19.1 16.4 19.1 12.6C19.1 10.2 17.6 8.2 15.4 7.4C14.2 6.9 12.8 7.3 12 8.4Z"/>
                    <path d="M12 8.4C12 7.3 12.1 6.3 12.3 5.5"/>
                    <path d="M12.4 5.7C12.9 4.1 14.6 3.2 16.3 3.6C15.9 5.2 14.5 6.3 12.9 6.2Z"/>
                </svg>
            </button>
        `},mealCarouselEmptyState(){return`
            <div class="meal-empty-slot flex flex-col items-center justify-center p-6 text-center
                        rounded-3xl bg-white/80 dark:bg-zinc-900/60 nut-card-outline">
                <span class="w-14 h-14 rounded-full glass flex items-center justify-center mb-3 shrink-0">
                    <svg class="w-7 h-7 text-surface-400 dark:text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6l4 2M4 12a8 8 0 1116 0 8 8 0 01-16 0z"/></svg>
                </span>
                <span class="text-base font-bold text-surface-900 dark:text-zinc-100">\u041D\u0435\u0442 \u043F\u0440\u0438\u0451\u043C\u043E\u0432 \u043F\u0438\u0449\u0438</span>
                <span class="text-xs text-surface-500 dark:text-surface-400 mt-1">\u041D\u0430\u0436\u043C\u0438\u0442\u0435 \u043A\u043D\u043E\u043F\u043A\u0443 \xAB\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438\xBB, \u0447\u0442\u043E\u0431\u044B \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u0435\u0440\u0432\u043E\u0435 \u0431\u043B\u044E\u0434\u043E</span>
            </div>
        `},mealPhotoUrl(t){if(t.blob)try{return URL.createObjectURL(t.blob)}catch(i){console.warn("[Components] Failed to create object URL for meal blob:",i)}let e=t.image_url||t.photo_url;if(e)return e;let a=t.photo_thumbnail_path||t.photo_path;if(!a)return null;let s=String(a).replace(/\\/g,"/"),n=s.lastIndexOf("/uploads/"),r=n>=0?s.slice(n+9):s.replace(/^\/+/,"");return!r||r.includes("..")?null:`/uploads/${r}`},macroTile(t,e,a,{unit:s="\u0433",pending:n=!1}={}){return`
            <div class="meal-card-macro meal-card-macro--${a}">
                ${n?'<span class="meal-skeleton__line w-[70%]"></span>':`<span class="meal-card-macro__value">${o(String(e))}<span class="meal-card-macro__unit">${o(s)}</span></span>`}
                <span class="meal-card-macro__label">${o(t)}</span>
            </div>
        `},mealBreakdown(t,{limit:e=3}={}){let a=(i,l)=>`
            <span class="composition-label composition-label--collapsed">${o(i)}</span>
            <span class="composition-label composition-label--expanded">${o(l)}</span>
        `,s=Array.isArray(t?.ingredients)?t.ingredients.filter(i=>i&&(i.name||i.amount)):[];if(s.length>0){let i=s.reduce((c,d)=>c+(Number(d.amount)||0),0),l=Math.min(e,s.length),u=Math.max(0,s.length-l);return{portion:i>0?Math.round(i):null,body:`
                    <div class="meal-card-rows" data-composition data-expanded="false">
                        ${s.map((c,d)=>`
                            <div class="meal-card-row ${d>=l?"meal-card-row--overflow":""}">
                                <span class="meal-card-row__name">${o(c.name||"\u0418\u043D\u0433\u0440\u0435\u0434\u0438\u0435\u043D\u0442")}</span>
                                <span class="meal-card-row__value">${o(String(Math.round(Number(c.amount)||0)))} \u0433</span>
                            </div>
                        `).join("")}
                        ${u>0?`
                            <button type="button" class="meal-card-row meal-card-row--toggle" data-composition-toggle
                                    aria-expanded="false" aria-label="\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0432\u0435\u0441\u044C \u0441\u043E\u0441\u0442\u0430\u0432">
                                <span class="meal-card-row__name meal-card-row__more">${a(`\u0415\u0449\u0451 ${u}`,"\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C")}</span>
                                <span class="meal-card-row__value">${a("\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C","\u0441\u0432\u0435\u0440\u043D\u0443\u0442\u044C")}</span>
                            </button>
                        `:""}
                    </div>
                `}}let n=Array.isArray(t?.tags)?t.tags.filter(Boolean).map(String):[];if(n.length>0){let i=Math.min(e+1,n.length),l=Math.max(0,n.length-i);return{portion:null,body:`
                    <div class="meal-card-tags" data-composition data-expanded="false">
                        ${n.map((u,c)=>`
                            <span class="meal-card-tag ${c>=i?"meal-card-tag--overflow":""}">${o(u)}</span>
                        `).join("")}
                        ${l>0?`
                            <button type="button" class="meal-card-tag meal-card-tag--more meal-card-tag--toggle" data-composition-toggle
                                    aria-expanded="false" aria-label="\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0432\u0435\u0441\u044C \u0441\u043E\u0441\u0442\u0430\u0432">${a(`+${l}`,"\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C")}</button>
                        `:""}
                    </div>
                `}}let r=typeof t.notes=="string"?t.notes.trim():"";return r?{portion:null,body:`<p class="meal-card-note">${o(r)}</p>`}:{portion:null,body:'<p class="meal-card-note meal-card-note--empty">\u0414\u0435\u0442\u0430\u043B\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B</p>'}},mealSkeleton(t=2){let e=["w-[85%]","w-[60%]"];return`
            <div class="meal-skeleton" aria-hidden="true">
                ${Array.from({length:t},(a,s)=>`
                    <span class="meal-skeleton__line ${e[s]||"w-[70%]"}"></span>
                `).join("")}
            </div>
        `},mealCardAnalyzingSkeleton(){let t=e=>`
            <div class="meal-card-pill meal-card-pill--pending">
                <span class="meal-skeleton__line w-[60%]"></span>
                <span class="meal-card-pill__label">${o(e)}</span>
            </div>
        `;return`
            <article class="meal-card-slot snap-center shrink-0" data-meal-skeleton="true" role="status">
                <div class="meal-card meal-card--analyzing">
                    <div class="meal-card-hero meal-card-hero--tall meal-card-hero__fallback">
                        <div class="meal-card-hero__bottom flex flex-col items-center gap-2 text-center">
                            <div class="w-7 h-7 rounded-full border-2 border-white/25 border-t-transparent animate-spin"></div>
                            <h3 class="meal-card-hero__name">\u0410\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u043C \u0431\u043B\u044E\u0434\u043E</h3>
                            <p class="meal-card-hero__note">\u041D\u0435\u0439\u0440\u043E\u0441\u0435\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u0442 \u0441\u043E\u0441\u0442\u0430\u0432 \u0438 \u041A\u0411\u0416\u0423...</p>
                        </div>
                    </div>
                    <div class="meal-card-pills">
                        ${t("\u041A\u043A\u0430\u043B")}${t("\u0411\u0435\u043B\u043A\u0438")}${t("\u0416\u0438\u0440\u044B")}${t("\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B")}
                    </div>
                    ${this.mealSkeleton(2)}
                </div>
            </article>
        `},mealCardPhoto(t,{showDate:e=!1,goalContexts:a=null}={}){let s=a?.get(String(t.id))||null,n=t.status,r=n==="pending"||n==="processing"||t.sync_status===Mt.SYNC_STATUS.PENDING,i=n==="failed"||t.sync_status===Mt.SYNC_STATUS.FAILED,l=t.created_at?new Date(t.created_at).getTime():t.eaten_at?new Date(t.eaten_at).getTime():Date.now(),u=t.updated_at?new Date(t.updated_at).getTime():l,c=(n==="pending"||n==="processing")&&Date.now()-Math.max(l,u)>180*1e3,d=i||c,m=t.eaten_at?new Date(t.eaten_at):t.created_at?new Date(t.created_at):null,h=t.dish_name||(r?"":"\u0411\u043B\u044E\u0434\u043E"),p=m?K.formatTime(m):"",b=[e&&m?K.formatDayMonth(m):"",p].filter(Boolean).map(o).join(" \xB7 "),y=Math.round(t.calories||0),g=Math.round(t.protein_g||t.protein||0),k=Math.round(t.fat_g||t.fat||0),C=Math.round(t.carbs_g||t.carbs||0),P=J=>Math.round(J).toLocaleString("ru-RU"),z=K.computeQualityScore({calories:y,protein:t.protein_g??t.protein,fat:t.fat_g??t.fat,carbs:t.carbs_g??t.carbs}),L=t.quality_score!==void 0&&t.quality_score!==null,q=K.qualityScoreFromAI(L?t.quality_score:z===null?null:z/10),N=this.mealPhotoUrl(t),$=N?String(N).replace(/'/g,"%27").replace(/"/g,"%22"):null,S=t.id??"",j=o(h),f=typeof t.ai_summary=="string"?t.ai_summary.trim():"",F=typeof t.ai_description=="string"?t.ai_description.trim():"",Q=typeof t.ai_recommendation=="string"?t.ai_recommendation.trim():"",W=r?null:this.mealBreakdown(t),D=$?`style="background-image: url('${$}');"`:'class="meal-card-hero__fallback"',E=r?`
                <div class="flex flex-col items-center justify-center gap-2">
                    <div class="w-7 h-7 rounded-full border-2 border-white/20 border-t-lime-400 animate-spin"></div>
                    <span class="text-xs font-semibold text-white bg-black/50 px-3 py-1 rounded-full backdrop-blur-sm">\u0410\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u043C...</span>
                </div>
            `:d?`
                <div class="flex flex-col items-center justify-center gap-2">
                    <div class="w-6 h-6 rounded-full border-2 border-red-500/30 bg-red-500/10 flex items-center justify-center shrink-0">
                        <svg class="w-3.5 h-3.5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg>
                    </div>
                    <span class="text-xs font-semibold text-white bg-black/50 px-3 py-1 rounded-full backdrop-blur-sm">${c?"\u0410\u043D\u0430\u043B\u0438\u0437 \u0437\u0430\u0432\u0438\u0441":"\u041E\u0448\u0438\u0431\u043A\u0430 \u0430\u043D\u0430\u043B\u0438\u0437\u0430"}</span>
                </div>
            `:`
                <h3 class="meal-card-hero__name">${j}</h3>
                ${W?.portion?`<p class="meal-card-hero__note">${o(String(W.portion))} \u0433</p>`:""}
            `,Z=(J,rt,T)=>`
            <div class="meal-card-pill ${T?"meal-card-pill--pending":""}">
                ${T?'<span class="meal-skeleton__line w-[60%]"></span>':`<span class="meal-card-pill__value">${o(String(rt))}</span>`}
                <span class="meal-card-pill__label">${o(J)}</span>
            </div>
        `,R=`
            <div class="meal-card-pills">
                ${Z("\u041A\u043A\u0430\u043B",P(y),r)}
                ${Z("\u0411\u0435\u043B\u043A\u0438",P(g),r)}
                ${Z("\u0416\u0438\u0440\u044B",P(k),r)}
                ${Z("\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B",P(C),r)}
            </div>
        `,et=W?`
                <div class="meal-card-section">
                    <p class="meal-card-section__label">\u0421\u043E\u0441\u0442\u0430\u0432</p>
                    ${W.body}
                </div>
            `:"",x=typeof t.ai_insight=="string"?t.ai_insight.trim():"",I=!!(f||F||Q),M=f?`<p class="meal-card-verdict__lead">${o(f)}</p>`:"",H=this.mealGoalStatus(t,s),O=this.mealGoalRow(H),G=H?.tone||"neutral",X=Q?`
                <div class="meal-card-verdict__advice meal-card-verdict__advice--${G}">
                    ${this.mealAdviceIcon("neutral")}
                    <p class="meal-card-verdict__advice-text">${o(Q)}</p>
                </div>
            `:"",ut=this.mealExtraNutrients(t,s),V=this.qualityMetrics(t.quality_reason),ft=V?`
                <div class="meal-card-details__scores">
                    <p class="meal-card-details__scores-label">\u041E\u0446\u0435\u043D\u043A\u0438 \u043F\u043E \u043A\u0440\u0438\u0442\u0435\u0440\u0438\u044F\u043C \xB7 0\u201310</p>
                    ${V}
                </div>
            `:"",lt=F?`
                <div class="meal-card-details meal-card-description-section" data-meal-description-section>
                    <button type="button" class="meal-card-details__toggle" data-description-toggle aria-expanded="false">
                        <span>\u0421\u043E\u0441\u0442\u0430\u0432 \u0438 \u0434\u0435\u0442\u0430\u043B\u0438</span>
                        <svg class="meal-card-details__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                    </button>
                    <p class="meal-card-ai__text meal-card-description" data-meal-description data-expanded="false">${o(F)}</p>
                    ${ft}
                </div>
            `:"",ct=!I&&x?`<p class="meal-card-ai__text">${o(x)}</p>`:"",ht=[M,O,X,ut,lt,ct].filter(Boolean).join(""),gt=r?'<div class="flex items-center gap-2"><div class="w-4 h-4 rounded-full border-2 border-white/20 border-t-lime-400 animate-spin"></div><span class="text-xs text-surface-500 dark:text-surface-400">\u0410\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u043C...</span></div>':d?`<p class="meal-card-ai__text">${o(t.quality_reason||t.error_message||"\u0410\u043D\u0430\u043B\u0438\u0437 \u043D\u0435 \u0443\u0434\u0430\u043B\u0441\u044F. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C.")}</p>`:ht||V,w=this.personaBadge(t.ai_persona),U=gt?`
                <div class="meal-card-verdict-group">
                    <div class="meal-card-verdict">
                        <div class="meal-card-verdict__header">
                            ${r||d?'<span class="meal-card-verdict__title">\u0410\u043D\u0430\u043B\u0438\u0437</span>':w||'<span class="meal-card-verdict__title">\u0420\u0430\u0437\u0431\u043E\u0440 \u0431\u043B\u044E\u0434\u0430</span>'}
                            ${this.qualityBadge(q)}
                        </div>
                        <div class="meal-card-verdict__body">
                            ${gt}
                        </div>
                    </div>
                </div>
            `:"",at=S?`
                <div class="meal-card-hero__actions">
                    ${d?`<button type="button" data-action="retry-analysis" data-meal-id="${S}" class="glass-badge meal-card-hero__action meal-card-hero__action--retry" aria-label="\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437" title="\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437">${this.mealActionIcon("retry")}</button>`:""}
                    <button type="button" data-action="edit-meal" data-meal-id="${S}" class="glass-badge meal-card-hero__action" aria-label="\u0420\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0431\u043B\u044E\u0434\u043E" title="\u0420\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C">${this.mealActionIcon("edit")}</button>
                    <button type="button" data-action="delete-meal" data-meal-id="${S}" class="glass-badge meal-card-hero__action meal-card-hero__action--danger" aria-label="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0431\u043B\u044E\u0434\u043E" title="\u0423\u0434\u0430\u043B\u0438\u0442\u044C">${this.mealActionIcon("trash")}</button>
                </div>
            `:"";return`
            <article class="meal-card-slot snap-center shrink-0" data-meal-id="${S}">
                <div class="meal-card ${d?"meal-card--alert":""}" data-meal-id="${S}">
                    <div class="meal-card-hero meal-card-hero--tall">
                        <div ${D} class="meal-card-hero__image"></div>
                        <div class="meal-card-scrim meal-card-scrim--heavy"></div>

                        <div class="meal-card-hero__top">
                            <div class="glass-badge inline-flex items-center rounded-full px-2.5 py-1 min-w-0">
                                <span class="text-[11px] font-semibold text-white truncate">${b}</span>
                            </div>
                            ${at}
                        </div>

                        <div class="meal-card-hero__bottom">${E}</div>
                    </div>

                    ${R}
                    ${et}
                    ${U}
                </div>
            </article>
        `}};function bt(t){let e=Number(t);return Number.isFinite(e)&&e>0?e:0}function zt(t,e,a){return bt(t)*4+bt(e)*9+bt(a)*4}function ke(t,e,a,s){let n=bt(t),r=bt(e),i=bt(a),l=zt(n,r,i),u=Number(s);if(l<=0||!Number.isFinite(u)||u<0)return null;let c=u/l,d=m=>Math.round(m*10)/10;return{protein:d(n*c),fat:d(r*c),carbs:d(i*c)}}var Ht={confirmModal({title:t="\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435",message:e="",confirmText:a="\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C",confirmClass:s="bg-primary-600 hover:bg-primary-700 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 shadow-md",cancelText:n="\u041E\u0442\u043C\u0435\u043D\u0430",cancelClass:r="bg-surface-100 dark:bg-white/5 text-surface-700 dark:text-surface-200 hover:bg-surface-200 dark:hover:bg-white/10 border border-surface-200 dark:border-white/10",instantClose:i=!1}={}){return new Promise(l=>{let u=document.getElementById("modals")||document.body,c=document.createElement("div");c.className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto opacity-0 transition-opacity duration-200",c.innerHTML=`
                <div class="glass-strong rounded-2xl p-6 max-w-sm w-full mx-4 transform transition-all duration-200 scale-95 opacity-0 flex flex-col">
                    <h3 class="text-lg font-bold text-surface-900 dark:text-surface-50 mb-2">${o(t)}</h3>
                    <p class="text-sm text-surface-600 dark:text-surface-300 mb-6 leading-relaxed">${o(e)}</p>
                    <div class="flex flex-col-reverse sm:flex-row gap-3">
                        <button type="button" data-modal-cancel class="flex-1 py-3 px-4 rounded-xl text-sm font-semibold transition-colors ${r}">${o(n)}</button>
                        <button type="button" data-modal-confirm class="flex-1 py-3 px-4 rounded-xl text-sm font-semibold transition-colors ${s}">${o(a)}</button>
                    </div>
                </div>
            `;let d=c.firstElementChild,m=c.querySelector("[data-modal-confirm]"),h=c.querySelector("[data-modal-cancel]"),p=!1,_=y=>{p||(p=!0,document.removeEventListener("keydown",b),i?c.remove():(c.classList.remove("opacity-100"),d.classList.remove("scale-100","opacity-100"),d.classList.add("scale-95","opacity-0"),setTimeout(()=>c.remove(),200)),l(y))};function b(y){y.key==="Escape"&&_(!1)}m.addEventListener("click",()=>_(!0)),h.addEventListener("click",()=>_(!1)),c.addEventListener("click",y=>{y.target===c&&_(!1)}),document.addEventListener("keydown",b),u.appendChild(c),requestAnimationFrame(()=>{c.classList.add("opacity-100"),d.classList.remove("scale-95","opacity-0"),d.classList.add("scale-100","opacity-100")}),h.focus()})},periodSheet({today:t,start:e,end:a,isRange:s}){let n=[{value:"today",label:"\u0421\u0435\u0433\u043E\u0434\u043D\u044F"},{value:"week",label:"\u0422\u0435\u043A\u0443\u0449\u0430\u044F \u043D\u0435\u0434\u0435\u043B\u044F"},{value:"30",label:"\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 30 \u0434\u043D\u0435\u0439"}],r="w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm focus:border-lime-500 focus:outline-none",i="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5";return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-period-sheet"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="period-sheet-title">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-1">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">\u041F\u0418\u0422\u0410\u041D\u0418\u0415</div>
                                <h3 id="period-sheet-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">${s?"\u0412\u044B\u0431\u043E\u0440 \u043F\u0435\u0440\u0438\u043E\u0434\u0430":"\u0412\u044B\u0431\u043E\u0440 \u0434\u0430\u0442\u044B"}</h3>
                            </div>
                            <button type="button" data-action="close-period-sheet" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-50 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        ${s?`
                            <div>
                                <div class="${i} mb-0">\u041F\u0435\u0440\u0438\u043E\u0434 (\u0434\u0430\u0442\u044B)</div>
                                <div class="period-sheet__date-grid grid grid-cols-2 gap-3 mt-1.5">
                                    <input type="date" id="period-start" data-period-field="start" aria-label="\u0414\u0430\u0442\u0430 \u043D\u0430\u0447\u0430\u043B\u0430" value="${o(e)}" max="${o(t)}" class="${r} period-sheet__date-input text-center">
                                    <input type="date" id="period-end" data-period-field="end" aria-label="\u0414\u0430\u0442\u0430 \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F" value="${o(a)}" min="${o(e)}" max="${o(t)}" class="${r} period-sheet__date-input text-center">
                                </div>
                            </div>

                            <div>
                                <div class="${i}">\u0411\u044B\u0441\u0442\u0440\u044B\u0439 \u0432\u044B\u0431\u043E\u0440</div>
                                <div class="flex flex-wrap gap-1.5" role="group" aria-label="\u0413\u043E\u0442\u043E\u0432\u044B\u0435 \u0434\u0438\u0430\u043F\u0430\u0437\u043E\u043D\u044B">
                                    ${n.map(l=>`
                                        <button type="button" data-action="period-preset" data-range="${l.value}"
                                                class="flex-auto px-2 py-2.5 rounded-xl bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 transition-all hover:border-lime-500/50 whitespace-nowrap">
                                            ${o(l.label)}
                                        </button>
                                    `).join("")}
                                </div>
                            </div>
                            `:`
                            <div>
                                <label for="period-single" class="${i}">\u0414\u0430\u0442\u0430</label>
                                <input type="date" id="period-single" data-period-field="start" value="${o(e)}" max="${o(t)}" class="${r} period-sheet__date-input">
                            </div>
                            <p class="text-[11px] text-zinc-500">\u041E\u0442\u0447\u0451\u0442 \u0437\u0430 \u043E\u0434\u0438\u043D \u0434\u0435\u043D\u044C. \u0414\u043B\u044F \u0434\u0438\u0430\u043F\u0430\u0437\u043E\u043D\u0430 \u043F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0438\u0442\u0435\u0441\u044C \u043D\u0430 \xAB7 \u0434\u043D\u0435\u0439\xBB, \xAB\u041C\u0435\u0441\u044F\u0446\xBB \u0438\u043B\u0438 \u21C6.</p>
                            `}

                        <div class="flex gap-2 pt-1">
                            <button type="button" data-action="reset-period-sheet" class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">\u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C</button>
                            <button type="button" data-action="apply-period-sheet" class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C</button>
                        </div>
                    </div>
                </div>
            </div>
        `},newMealModal({selectedDate:t="",todayISO:e=""}={}){return`
            <div class="drum-sheet new-meal-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 new-meal__backdrop" data-action="close-new-meal-modal"></div>
                <div class="drum-sheet-panel new-meal-panel absolute bottom-0 left-0 right-0 flex flex-col" role="dialog" aria-modal="true" aria-labelledby="new-meal-title">
                    <div class="new-meal__body">
                        <div class="new-meal__handle" aria-hidden="true"></div>

                        <div class="new-meal__head">
                            <div class="min-w-0">
                                <div class="new-meal__eyebrow">\u0414\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043F\u0438\u0442\u0430\u043D\u0438\u044F</div>
                                <h3 id="new-meal-title" class="new-meal__title">\u041D\u043E\u0432\u044B\u0439 \u043F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438</h3>
                            </div>
                            <button type="button" data-action="close-new-meal-modal" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="new-meal__close sheet-close-btn">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        <!-- Photo preview, revealed only once a file is picked -->
                        <div id="new-meal-preview-container" class="new-meal__preview hidden">
                            <img id="new-meal-img" src="" alt="\u041F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0431\u043B\u044E\u0434\u0430">
                            <button type="button" id="new-meal-remove-img" data-action="remove-new-meal-img" class="new-meal__preview-remove" aria-label="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0444\u043E\u0442\u043E">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
                            </button>
                        </div>

                        <!-- Photo source buttons, hidden while a preview is shown -->
                        <div id="new-meal-source-btns" class="new-meal__sources">
                            <button type="button" data-action="new-meal-camera" class="new-meal__source">
                                <span class="new-meal__source-icon" aria-hidden="true">
                                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0118.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 13a3 3 0 100-6 3 3 0 010 6z"/></svg>
                                </span>
                                <span class="new-meal__source-text">
                                    <span class="new-meal__source-title">\u041A\u0430\u043C\u0435\u0440\u0430</span>
                                    <span class="new-meal__source-sub">\u0421\u0434\u0435\u043B\u0430\u0442\u044C \u0444\u043E\u0442\u043E</span>
                                </span>
                            </button>
                            <button type="button" data-action="new-meal-gallery" class="new-meal__source">
                                <span class="new-meal__source-icon" aria-hidden="true">
                                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                                </span>
                                <span class="new-meal__source-text">
                                    <span class="new-meal__source-title">\u0413\u0430\u043B\u0435\u0440\u0435\u044F</span>
                                    <span class="new-meal__source-sub">\u0412\u044B\u0431\u0440\u0430\u0442\u044C \u0438\u0437 \u0444\u043E\u0442\u043E</span>
                                </span>
                            </button>
                        </div>

                        <input type="file" id="new-meal-photo-input" accept="image/*" class="hidden" capture="environment">

                        <div>
                            <div id="new-meal-type-label" class="new-meal__label">\u0422\u0438\u043F \u043F\u0440\u0438\u0451\u043C\u0430 \u043F\u0438\u0449\u0438</div>
                            <div class="new-meal__chips" role="group" aria-labelledby="new-meal-type-label">
                                ${[{value:"breakfast",label:"\u0417\u0430\u0432\u0442\u0440\u0430\u043A"},{value:"lunch",label:"\u041E\u0431\u0435\u0434"},{value:"dinner",label:"\u0423\u0436\u0438\u043D"},{value:"snack",label:"\u041F\u0435\u0440\u0435\u043A\u0443\u0441"}].map(s=>`
                                    <button type="button" data-action="set-new-meal-type" data-type="${s.value}" aria-pressed="false"
                                            class="new-meal-type-chip">
                                        ${s.label}
                                    </button>
                                `).join("")}
                            </div>
                        </div>

                        <div>
                            <label for="new-meal-date" class="new-meal__label">\u0414\u0430\u0442\u0430 \u043F\u0440\u0438\u0451\u043C\u0430 \u043F\u0438\u0449\u0438</label>
                            <div class="new-meal__date-wrap">
                                <span class="new-meal__date-icon" aria-hidden="true">
                                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path stroke-linecap="round" d="M8 3.5v3M16 3.5v3M3.5 10h17"/></svg>
                                </span>
                                <input type="date" id="new-meal-date" value="${o(t||e)}" max="${o(e)}"
                                       class="new-meal__input new-meal__date"/>
                            </div>
                            <p class="new-meal__hint">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043C\u043E\u0436\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u0441 \u0444\u043E\u0442\u043E \u2014 \u0442\u0430\u043A \u0418\u0418 \u043F\u043E\u0441\u0447\u0438\u0442\u0430\u0435\u0442 \u041A\u0411\u0416\u0423.</p>
                        </div>

                        <div>
                            <label for="new-meal-notes" class="new-meal__label">\u041A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439 \u043A \u0431\u043B\u044E\u0434\u0443 <span class="new-meal__optional">\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E</span></label>
                            <textarea id="new-meal-notes" placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440: \u0422\u0432\u043E\u0440\u043E\u0433 1%, \u0431\u0435\u0437 \u0441\u0430\u0445\u0430\u0440\u0430" rows="2" class="new-meal__input new-meal__textarea"></textarea>
                        </div>

                        <button type="button" id="new-meal-submit" data-action="submit-new-meal" class="new-meal__submit btn-press" disabled>
                            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                            <span>\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C</span>
                        </button>
                    </div>
                </div>
            </div>
`},editMealModal(t={}){let e=i=>o(i??""),a=i=>i==null||i===""?"":o(String(i)),s=Array.isArray(t.tags)?t.tags.filter(Boolean).join(", "):"",n=Math.round(zt(t.protein_g,t.fat_g,t.carbs_g)).toLocaleString("ru-RU"),r=(i,l,u,c,d="")=>`
            <div class="edit-meal__field ${d}">
                <label for="${i}" class="edit-meal__label">${l}</label>
                <div class="edit-meal__unit-field">
                    <input type="number" inputmode="decimal" min="0" step="any" id="${i}"
                           placeholder="0" value="${a(u)}"
                           class="edit-meal__input edit-meal__input--unit">
                    <span class="edit-meal__unit">${c}</span>
                </div>
            </div>
        `;return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 edit-meal__backdrop" data-action="close-edit-meal-modal"></div>
                <div class="drum-sheet-panel edit-meal-panel absolute bottom-0 left-0 right-0 flex flex-col"
                     role="dialog" aria-modal="true" aria-labelledby="edit-meal-title">
                    <div class="edit-meal__body">
                        <div class="edit-meal__handle" aria-hidden="true"></div>

                        <div class="edit-meal__head">
                            <div class="min-w-0">
                                <div class="edit-meal__eyebrow">\u041F\u0438\u0442\u0430\u043D\u0438\u0435</div>
                                <h3 id="edit-meal-title" class="edit-meal__title">\u0420\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0431\u043B\u044E\u0434\u043E</h3>
                            </div>
                            <button type="button" data-action="close-edit-meal-modal" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C"
                                    class="edit-meal__close sheet-close-btn">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        <div class="edit-meal__field">
                            <label for="edit-meal-dish-name" class="edit-meal__label">\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0431\u043B\u044E\u0434\u0430</label>
                            <input type="text" id="edit-meal-dish-name" placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440: \u0421\u0430\u043B\u0430\u0442 \u0441 \u043A\u0443\u0440\u0438\u0446\u0435\u0439"
                                   value="${e(t.dish_name)}" class="edit-meal__input">
                        </div>

                        <div class="edit-meal__metrics">
                            ${r("edit-meal-calories","\u041A\u0430\u043B\u043E\u0440\u0438\u0438",t.calories,"\u043A\u043A\u0430\u043B","edit-meal__metric--kcal")}
                            ${r("edit-meal-protein","\u0411\u0435\u043B\u043A\u0438",t.protein_g,"\u0433")}
                            ${r("edit-meal-fat","\u0416\u0438\u0440\u044B",t.fat_g,"\u0433")}
                            ${r("edit-meal-carbs","\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B",t.carbs_g,"\u0433")}
                        </div>

                        <div class="edit-meal__energy" data-edit-meal-energy-row>
                            <span class="edit-meal__energy-label">\u042D\u043D\u0435\u0440\u0433\u0438\u044F \u043F\u043E \u0411\u0416\u0423</span>
                            <span class="edit-meal__energy-value" data-edit-meal-energy>${n} \u043A\u043A\u0430\u043B</span>
                        </div>
                        <p class="edit-meal__hint">\u041A\u0430\u043B\u043E\u0440\u0438\u0438 \u0438 \u0411\u0416\u0423 \u0441\u0432\u044F\u0437\u0430\u043D\u044B: 4 \xD7 \u0431\u0435\u043B\u043A\u0438 + 9 \xD7 \u0436\u0438\u0440\u044B + 4 \xD7 \u0443\u0433\u043B\u0435\u0432\u043E\u0434\u044B. \u041C\u0435\u043D\u044F\u0435\u0448\u044C \u0411\u0416\u0423 \u2014 \u043F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u043A\u0430\u043B\u043E\u0440\u0438\u0438, \u043C\u0435\u043D\u044F\u0435\u0448\u044C \u043A\u0430\u043B\u043E\u0440\u0438\u0438 \u2014 \u0411\u0416\u0423 \u043C\u0430\u0441\u0448\u0442\u0430\u0431\u0438\u0440\u0443\u044E\u0442\u0441\u044F \u043F\u0440\u043E\u043F\u043E\u0440\u0446\u0438\u043E\u043D\u0430\u043B\u044C\u043D\u043E.</p>

                        <div class="edit-meal__field">
                            <label for="edit-meal-tags" class="edit-meal__label">\u0422\u0435\u0433\u0438 <span class="edit-meal__optional">\u0447\u0435\u0440\u0435\u0437 \u0437\u0430\u043F\u044F\u0442\u0443\u044E</span></label>
                            <input type="text" id="edit-meal-tags" placeholder="\u043D\u0430\u043F\u0440\u0438\u043C\u0435\u0440: \u0437\u0430\u0432\u0442\u0440\u0430\u043A, \u0431\u0435\u043B\u043A\u043E\u0432\u044B\u0439"
                                   value="${o(s)}" class="edit-meal__input">
                        </div>

                        <div class="edit-meal__field">
                            <label for="edit-meal-notes" class="edit-meal__label">\u041A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439 <span class="edit-meal__optional">\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E</span></label>
                            <textarea id="edit-meal-notes" rows="2" placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440: \u0431\u0435\u0437 \u0441\u0430\u0445\u0430\u0440\u0430"
                                      class="edit-meal__input edit-meal__textarea">${e(t.notes)}</textarea>
                        </div>

                        <button type="button" id="edit-meal-submit" data-action="submit-edit-meal"
                                class="edit-meal__submit btn-press">
                            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                            <span>\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</span>
                        </button>
                    </div>
                </div>
            </div>
        `},anthropometricsModal(t={}){let e=[{value:"male",label:"\u041C\u0443\u0436\u0441\u043A\u043E\u0439"},{value:"female",label:"\u0416\u0435\u043D\u0441\u043A\u0438\u0439"}],a=[{value:"sedentary",label:"\u041C\u0438\u043D\u0438\u043C\u0430\u043B\u044C\u043D\u0430\u044F (\u0441\u0438\u0434\u044F\u0447\u0438\u0439 \u043E\u0431\u0440\u0430\u0437)"},{value:"light",label:"\u041D\u0438\u0437\u043A\u0430\u044F (1-2 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438)"},{value:"moderate",label:"\u0421\u0440\u0435\u0434\u043D\u044F\u044F (3-4 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438)"},{value:"active",label:"\u0412\u044B\u0441\u043E\u043A\u0430\u044F (5-6 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A)"},{value:"athlete",label:"\u041E\u0447\u0435\u043D\u044C \u0432\u044B\u0441\u043E\u043A\u0430\u044F (7+)"}],s=[{value:"lose",label:"\u0421\u043D\u0438\u0437\u0438\u0442\u044C"},{value:"maintain",label:"\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0442\u044C"},{value:"gain",label:"\u041D\u0430\u0431\u0440\u0430\u0442\u044C"}],n=e.some($=>$.value===t.gender)?t.gender:"male",r=a.some($=>$.value===t.activity_level)?t.activity_level:"moderate",i=s.some($=>$.value===t.goal)?t.goal:"maintain",l=t.targets_manual?"manual":"formula",u=e.map(({value:$,label:S})=>`
            <button type="button" data-action="set-anthro-gender" data-value="${$}" aria-pressed="${$===n}"
                    class="anthro-seg">
                ${S}
            </button>
        `).join(""),c=s.map(({value:$,label:S})=>`
            <button type="button" data-action="set-anthro-goal" data-value="${$}" aria-pressed="${$===i}"
                    class="anthro-seg">
                ${S}
            </button>
        `).join(""),d=a.map(({value:$,label:S})=>`
            <option value="${$}" ${$===r?"selected":""}>${S}</option>
        `).join(""),m=[{value:"formula",label:"\u041F\u043E \u0444\u043E\u0440\u043C\u0443\u043B\u0435",hint:"\u041C\u0438\u0444\u0444\u043B\u0438\u043D\u0430 \u2014 \u0421\u0430\u043D \u0416\u0435\u043E\u0440\u0430"},{value:"manual",label:"\u0421\u0432\u043E\u044F \u043D\u043E\u0440\u043C\u0430",hint:"\u0412\u0432\u0435\u0441\u0442\u0438 \u041A\u0411\u0416\u0423 \u0441\u0430\u043C\u043E\u043C\u0443"}].map(({value:$,label:S,hint:j})=>`
            <button type="button" data-action="set-anthro-mode" data-mode="${$}" aria-pressed="${$===l}"
                    class="anthro-mode-btn">
                <span class="anthro-mode-btn__label">${S}</span>
                <span class="anthro-mode-btn__hint">${j}</span>
            </button>
        `).join(""),h="w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm focus:border-lime-500 focus:outline-none",p="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5",_=$=>{let S={manual_calories:t.target_calories,manual_protein:t.target_protein_g,manual_fat:t.target_fat_g,manual_carbs:t.target_carbs_g};return o(S[$]??"")},b=($,S,j,f,F,{min:Q=0,max:W=1e3,step:D=1}={})=>`
            <div>
                <label for="${$}" class="${p}">${j}</label>
                <div class="anthro-unit">
                    <input type="number" inputmode="decimal" id="${$}" data-field="${S}" min="${Q}" max="${W}" step="${D}"
                           placeholder="${F}" value="${_(S)}" class="${h}">
                    <span class="anthro-unit__suffix">${f}</span>
                </div>
            </div>
        `,y=$=>{if($==null||$==="")return null;let S=Number($);return Number.isFinite(S)&&S>0?S:null},g=K.referenceNutrientTargets(t.target_calories||null),k=($,S)=>{let j=y($);return j!==null?{value:String(j),auto:!1}:{value:S==null?"":String(S),auto:!0}},C=k(t.target_fiber_g,g.fiber_g),P=k(t.target_sugar_g,g.sugar_g),z=k(t.target_sodium_mg,g.sodium_mg),L=($,S)=>$==null?"\u2014":`${Math.round(Number($)*10)/10} ${S}`,q=`\u0410\u0432\u0442\u043E: \u043A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430 ${L(g.fiber_g,"\u0433")} \xB7 \u0441\u0430\u0445\u0430\u0440 ${L(g.sugar_g,"\u0433")} \xB7 \u043D\u0430\u0442\u0440\u0438\u0439 ${L(g.sodium_mg,"\u043C\u0433")}. \u041E\u0447\u0438\u0441\u0442\u0438\u0442\u0435 \u043F\u043E\u043B\u0435, \u0447\u0442\u043E\u0431\u044B \u0441\u0447\u0438\u0442\u0430\u043B\u043E\u0441\u044C \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438.`,N=($,S,j,f,{min:F,max:Q,step:W,auto:D},E)=>`
            <div>
                <label for="${$}" class="${p}">${j}</label>
                <div class="anthro-unit">
                    <input type="number" inputmode="decimal" id="${$}" data-reference-field="${S}"
                           min="${F}" max="${Q}" step="${W}"
                           placeholder="${o(D==null?"\u0430\u0432\u0442\u043E":String(D))}"
                           value="${o(E.value)}"${E.auto?' data-auto="1"':""}
                           class="${h}">
                    <span class="anthro-unit__suffix">${f}</span>
                </div>
            </div>
        `;return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-anthropometrics-modal"></div>
                <div class="drum-sheet-panel anthro-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col" role="dialog" aria-modal="true" aria-labelledby="anthro-title">
                    <div class="anthro-sheet-body flex flex-col gap-3.5 px-4 pt-0 pb-1">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">\u0410\u041D\u0422\u0420\u041E\u041F\u041E\u041C\u0415\u0422\u0420\u0418\u041A\u0410</div>
                                <h3 id="anthro-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100">\u0426\u0435\u043B\u0435\u0432\u0430\u044F \u043D\u043E\u0440\u043C\u0430 \u041A\u0411\u0416\u0423</h3>
                            </div>
                            <button type="button" data-action="close-anthropometrics-modal" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="anthro-close">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        <div class="anthro-mode" role="group" aria-label="\u0421\u043F\u043E\u0441\u043E\u0431 \u0440\u0430\u0441\u0447\u0451\u0442\u0430 \u043D\u043E\u0440\u043C\u044B">
                            ${m}
                        </div>

                        <div id="anthro-formula-fields" class="flex flex-col gap-3">
                            <section class="anthro-group">
                                <div class="anthro-group__head">
                                    <span class="anthro-group__label">\u041F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0442\u0435\u043B\u0430</span>
                                </div>
                                <div class="anthro-segmented anthro-segmented--2" role="group" aria-label="\u041F\u043E\u043B">
                                    ${u}
                                </div>
                                <div class="grid grid-cols-2 gap-2.5 mt-2.5">
                                    <div>
                                        <label for="anthro-age" class="${p}">\u0412\u043E\u0437\u0440\u0430\u0441\u0442</label>
                                        <input type="number" inputmode="numeric" id="anthro-age" data-field="age" min="18" max="100" placeholder="30"
                                               value="${o(t.age??"")}" class="${h}">
                                    </div>
                                    <div>
                                        <label for="anthro-height" class="${p}">\u0420\u043E\u0441\u0442, \u0441\u043C</label>
                                        <input type="number" inputmode="decimal" id="anthro-height" data-field="height" min="100" max="250" step="0.5" placeholder="175"
                                               value="${o(t.height_cm??"")}" class="${h}">
                                    </div>
                                </div>
                                <div class="grid grid-cols-2 gap-2.5 mt-2.5">
                                    <div>
                                        <label for="anthro-weight" class="${p}">\u0412\u0435\u0441, \u043A\u0433</label>
                                        <input type="number" inputmode="decimal" id="anthro-weight" data-field="weight" min="30" max="300" step="0.1" placeholder="70"
                                               value="${o(t.weight_kg??"")}" class="${h}">
                                    </div>
                                    <div>
                                        <label for="anthro-target-weight" class="${p}">\u0426\u0435\u043B\u0435\u0432\u043E\u0439 \u0432\u0435\u0441, \u043A\u0433</label>
                                        <input type="number" inputmode="decimal" id="anthro-target-weight" data-field="target_weight" min="30" max="300" step="0.1" placeholder="\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E"
                                               value="${o(t.target_weight_kg??"")}" class="${h}">
                                    </div>
                                </div>
                            </section>

                            <section class="anthro-group">
                                <div class="anthro-group__head">
                                    <span class="anthro-group__label">\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u0438 \u0446\u0435\u043B\u044C</span>
                                </div>
                                <div>
                                    <label for="anthro-activity" class="${p}">\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C</label>
                                    <select id="anthro-activity" data-field="activity" class="${h}">
                                        ${d}
                                    </select>
                                </div>
                                <div class="mt-2.5">
                                    <div class="${p}">\u0426\u0435\u043B\u044C</div>
                                    <div class="anthro-segmented anthro-segmented--3" role="group" aria-label="\u0426\u0435\u043B\u044C">
                                        ${c}
                                    </div>
                                </div>
                            </section>
                        </div>

                        <div id="anthro-manual-fields" class="hidden flex flex-col gap-3">
                            <div class="anthro-notice" role="note">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 9v4m0 4h.01M10.3 3.9L2.7 17a2 2 0 001.7 3h15.2a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>
                                <div>
                                    <div class="font-semibold">\u041D\u043E\u0440\u043C\u0443 \u0437\u0430\u0434\u0430\u0451\u0442\u0435 \u0432\u044B</div>
                                    <div class="mt-0.5">\u041F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0438 \u043D\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u0442 \u044D\u0442\u0438 \u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F \u0438 \u043D\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u0437\u0430 \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442. \u042D\u0442\u043E \u0432\u0430\u0448 \u0432\u044B\u0431\u043E\u0440 \u2014 \u043F\u0440\u0438 \u0441\u043E\u043C\u043D\u0435\u043D\u0438\u044F\u0445 \u0441\u0432\u0435\u0440\u044C\u0442\u0435\u0441\u044C \u0441 \u0432\u0440\u0430\u0447\u043E\u043C \u0438\u043B\u0438 \u043D\u0443\u0442\u0440\u0438\u0446\u0438\u043E\u043B\u043E\u0433\u043E\u043C.</div>
                                </div>
                            </div>

                            <section class="anthro-group">
                                <div class="anthro-group__head">
                                    <span class="anthro-group__label">\u0421\u0432\u043E\u044F \u043D\u043E\u0440\u043C\u0430 \u0432 \u0434\u0435\u043D\u044C</span>
                                </div>
                                ${b("anthro-target-calories","manual_calories","\u041A\u0430\u043B\u043E\u0440\u0438\u0438","\u043A\u043A\u0430\u043B","2400",{min:500,max:1e4,step:10})}
                                <div class="grid grid-cols-3 gap-2 mt-2.5">
                                    ${b("anthro-target-protein","manual_protein","\u0411\u0435\u043B\u043A\u0438","\u0433","150",{step:.1})}
                                    ${b("anthro-target-fat","manual_fat","\u0416\u0438\u0440\u044B","\u0433","80",{step:.1})}
                                    ${b("anthro-target-carbs","manual_carbs","\u0423\u0433\u043B\u0435\u0432\u043E\u0434\u044B","\u0433","250",{max:1500,step:.1})}
                                </div>
                                <div class="anthro-extra-grid">
                                    ${N("anthro-target-fiber","fiber","\u041A\u043B\u0435\u0442\u0447\u0430\u0442\u043A\u0430","\u0433",{min:1,max:200,step:.1,auto:g.fiber_g},C)}
                                    ${N("anthro-target-sugar","sugar","\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0439 \u0441\u0430\u0445\u0430\u0440","\u0433",{min:1,max:300,step:.1,auto:g.sugar_g},P)}
                                    <div class="anthro-extra-grid__wide">
                                        ${N("anthro-target-sodium","sodium","\u041D\u0430\u0442\u0440\u0438\u0439","\u043C\u0433",{min:1,max:1e4,step:10,auto:g.sodium_mg},z)}
                                    </div>
                                </div>
                                <p id="anthro-extra-hint" class="anthro-extra-hint">${o(q)}</p>
                            </section>
                            <p class="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                                \u041F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0430: 1 \u0433 \u0431\u0435\u043B\u043A\u0430 \u0438 \u0443\u0433\u043B\u0435\u0432\u043E\u0434\u043E\u0432 \u2014 \u043E\u043A\u043E\u043B\u043E 4 \u043A\u043A\u0430\u043B, 1 \u0433 \u0436\u0438\u0440\u0430 \u2014 9 \u043A\u043A\u0430\u043B. \u0421\u0443\u043C\u043C\u0430 \u0411\u0416\u0423 \u043C\u043E\u0436\u0435\u0442 \u043E\u0442\u043B\u0438\u0447\u0430\u0442\u044C\u0441\u044F \u043E\u0442 \u0443\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0445 \u043A\u0430\u043B\u043E\u0440\u0438\u0439. \u0421\u0430\u0445\u0430\u0440 \u0437\u0434\u0435\u0441\u044C \u2014 \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0439 (\u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0439), \u0430 \u043D\u0435 \u043F\u0440\u0438\u0440\u043E\u0434\u043D\u044B\u0439 \u0438\u0437 \u0444\u0440\u0443\u043A\u0442\u043E\u0432 \u0438 \u043C\u043E\u043B\u043E\u043A\u0430.
                            </p>
                        </div>

                        <div id="anthro-preview" class="anthro-preview rounded-xl p-3"></div>

                        <div class="anthro-submit-bar">
                            <button type="button" id="anthro-submit" data-action="save-anthropometrics"
                                    class="anthro-submit" disabled>
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                                <span id="anthro-submit-label">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0438 \u043F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u0430\u0442\u044C</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `}};var ne=7;function mt(t){if(!t)return"";let e=String(t).slice(0,10),a=new Date(`${e}T00:00:00`);return Number.isNaN(a.getTime())?e:K.formatDayMonth(a)}function qt(t,{period:e="7",customStart:a="",customEnd:s=""}={}){let n=t?.period?.start||a,r=t?.period?.end||s;if(n&&r){let i=mt(n),l=mt(r);return i===l?i:`${i} \u2014 ${l}`}return e==="custom"?"\u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434":`${e} \u0434\u043D.`}function re(t){let e=t?.current_week;if(!e||!((e.nutrition_days||0)>0||(e.workouts||0)>0||(e.weight_points||0)>0))return"";let s=t?.next_report_at?mt(t.next_report_at):"",n=[`\u043F\u0438\u0442\u0430\u043D\u0438\u0435 ${e.nutrition_days||0}/${e.required_nutrition_days||5}`,`\u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438 ${e.workouts||0}/${e.required_workouts||2}`,`\u0432\u0435\u0441 ${e.weight_points||0}/${e.required_weight_points||2}`],r=s?` \u041E\u0442\u0447\u0451\u0442 \u0437\u0430 \u043D\u0435\u0451 \u043E\u0442\u043A\u0440\u043E\u0435\u0442\u0441\u044F ${o(s)}${s.endsWith(".")?"":"."}`:"";return`<p class="ai-synergy__current-week text-[11px] leading-relaxed text-surface-500 dark:text-surface-400">\u042D\u0442\u0430 \u043D\u0435\u0434\u0435\u043B\u044F: ${n.join(" \xB7 ")}.${r}</p>`}function Rt(t=[],{hideExcluded:e=!0}={}){let a=(t||[]).filter(s=>!e||s.required>0);return a.length?a.map(s=>{let n=Number(s.required)||0,r=Number(s.current)||0,i=s.valid!==!1,l=n>0?Math.max(0,Math.min(100,Math.round(r/n*100))):i?100:0,u=i?l:Math.min(l,99),c=n>0?Math.min(r,n):r,d=String(s.reason||"").trim(),m=`${c}/${n}${s.unit?` ${s.unit}`:""}`,h=!i&&d?`${m} \u2014 ${d}`:m,p=!i&&d?`<p class="ai-synergy__readiness-reason">${o(d)}</p>`:"";return`
            <div class="ai-synergy__readiness-item" data-synergy-block="${o(s.key||"")}">
                <div class="ai-synergy__readiness-row${i?"":" ai-synergy__readiness-row--invalid"}">
                    <span class="ai-synergy__readiness-label">${o(s.label||"")}</span>
                    <div class="ai-synergy__bar${i?"":" ai-synergy__bar--invalid"}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${u}" aria-valuetext="${o(h)}" aria-label="${o(s.label||"")}">
                        <div class="ai-synergy__bar-fill" style="width:${u}%"></div>
                    </div>
                    <span class="ai-synergy__readiness-count tabular-nums">${c}/${n}${s.unit?` ${o(s.unit)}`:""}</span>
                </div>
                ${p}
            </div>`}).join(""):""}function ie(t){if(!t)return"\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C";let a=String(t.label||"").trim().toLowerCase();if(!a)return"\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C";let s=Number(t.required)||0,n=Number(t.current)||0,r=s-n;if(!(r>0))return`\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C: ${a}`;let i="";return t.key==="nutrition"||a.startsWith("\u043F\u0438\u0442\u0430\u043D\u0438")?i=r===1?"\u0434\u043D\u044F":"\u0434\u043D\u0435\u0439":t.key==="training"||a.startsWith("\u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432")?i=r===1?"\u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438":"\u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A":(t.key==="weight"||a.startsWith("\u0432\u0435\u0441"))&&(i=r===1?"\u0432\u0437\u0432\u0435\u0448\u0438\u0432\u0430\u043D\u0438\u044F":"\u0432\u0437\u0432\u0435\u0448\u0438\u0432\u0430\u043D\u0438\u0439"),i?`\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C: ${a} \u2014 \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442 ${r} ${i}`:`\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C: ${a} \u2014 \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442 ${r}`}function oe(t){if(t==null||!Number.isFinite(Number(t)))return"";let e=Math.round(Number(t)),a=e>=75?"high":e>=50?"medium":"low",s=a==="low"?`\u041D\u0438\u0437\u043A\u0430\u044F \u0443\u0432\u0435\u0440\u0435\u043D\u043D\u043E\u0441\u0442\u044C ${e}%`:`\u0423\u0432\u0435\u0440\u0435\u043D\u043D\u043E\u0441\u0442\u044C ${e}%`;return`<span class="ai-synergy__confidence ai-synergy__confidence--${a}">${o(s)}</span>`}function le(t){switch(t){case"add_meal":return"synergy-add-meal";case"add_workout":return"synergy-add-workout";case"add_weight":return"synergy-open-weight";case"unlogged_workouts":return"synergy-checkin-unlogged-workouts";case"unlogged_meals":return"synergy-checkin-unlogged-meals";case"start_pause":return"synergy-show-pause-form";case"start_diary":return"synergy-start-diary";default:return"synergy-open-checklist"}}var It={aiSynergyPeriodNote(t="7"){return String(t)==="7"?"\u041E\u0442\u0447\u0451\u0442 \u0437\u0430 \u043A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u043D\u0443\u044E \u043D\u0435\u0434\u0435\u043B\u044E (\u043F\u043D\u2013\u0432\u0441). \u041D\u043E\u0432\u044B\u0439 \u043E\u0442\u0447\u0451\u0442 \u043E\u0442\u043A\u0440\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u043F\u043E \u043F\u043E\u043D\u0435\u0434\u0435\u043B\u044C\u043D\u0438\u043A\u0430\u043C.":"\u041E\u0442\u0447\u0451\u0442 \u0437\u0430 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0440\u0430\u0437 \u0432 7 \u0434\u043D\u0435\u0439"},aiSynergyFilters({period:t="7",customStart:e="",customEnd:a="",todayISO:s="",note:n=""}={}){let r=[{value:"7",label:"\u041D\u0435\u0434\u0435\u043B\u044F"},{value:"14",label:"14 \u0434\u043D\u0435\u0439"},{value:"30",label:"30 \u0434\u043D\u0435\u0439"},{value:"custom",label:"\u041A\u0430\u0441\u0442\u043E\u043C\u043D\u044B\u0439"}],i=t==="custom",l=r.map(h=>{let p=h.value===t;return`<button type="button" data-action="ai-synergy-period" data-period="${o(h.value)}"
                    aria-pressed="${p}"
                    class="ai-synergy__chip select-none px-3 py-1.5 rounded-full text-xs font-medium transition-colors btn-press
                           ${p?"is-active text-surface-900 dark:text-zinc-100":"glass text-surface-500 dark:text-surface-400 border border-surface-200 dark:border-white/10 hover:bg-surface-100 dark:hover:bg-zinc-800"}">
                    ${h.label}
                </button>`}).join(""),u="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none",c="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5",d=i?`<div class="ai-synergy__custom mt-2.5 grid grid-cols-2 gap-2.5">
                   <div class="min-w-0">
                       <label class="${c}">\u0421 \u043D\u0430\u0447\u0430\u043B\u0430</label>
                       <input type="date" data-ai-synergy-date="start" aria-label="\u0414\u0430\u0442\u0430 \u043D\u0430\u0447\u0430\u043B\u0430" value="${o(e)}" max="${o(s)}"
                              class="${u}"/>
                   </div>
                   <div class="min-w-0">
                       <label class="${c}">\u041F\u043E</label>
                       <input type="date" data-ai-synergy-date="end" aria-label="\u0414\u0430\u0442\u0430 \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F" value="${o(a)}" max="${o(s)}"
                              class="${u}"/>
                   </div>
               </div>
               <p class="ai-synergy__range-error text-[11px] font-medium text-red-500 mt-1.5" data-ai-synergy-range-error hidden>\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C\u0441\u043A\u0438\u0439 \u0434\u0438\u0430\u043F\u0430\u0437\u043E\u043D \u043D\u0435 \u043C\u043E\u0436\u0435\u0442 \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 90 \u0434\u043D\u0435\u0439</p>`:"",m=n?`<p class="ai-synergy__note text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400 mt-2.5">${o(n)}</p>`:"";return`
            <div class="ai-synergy__filters" data-ai-synergy-filters>
                <div class="ai-synergy__periods flex items-center gap-1.5 flex-wrap">
                    ${l}
                </div>
                ${d}
                ${m}
            </div>
        `},aiSynergyWidget({isPremium:t=!1,isRunning:e=!1,hasResult:a=!1,result:s=null,readiness:n=null,readinessLoading:r=!1,period:i="7",customStart:l="",customEnd:u=""}={}){let c=n?.status,d=n?.report_state||"none",m=n?.report_level||"none",h=m==="preliminary",p=!!n?.upgrade_available,_=n?.next_report_at||"",b=n?qt(n,{period:i,customStart:l,customEnd:u}):"",y=b?`<p class="ai-synergy__period text-[10px] text-surface-400 dark:text-surface-500">${o(b)}</p>`:"",g=re(n),k="",C=a&&s?s.verdict?.overall_score:null,P=Number(C);if(C!=null&&Number.isFinite(P)&&P>0)k=`<span class="daily-summary__score ai-shimmer ai-shimmer--text inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">\u0418\u0418</span> ${P.toFixed(1)}<span class="opacity-60">/10</span></span>`;else if(n){let N=c==="locked"?`${n.readiness}% \u0433\u043E\u0442\u043E\u0432\u043E`:c==="ready"?h?"\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439":`${n.confidence??0}% \u0443\u0432\u0435\u0440\u0435\u043D\u043D\u043E\u0441\u0442\u044C`:c==="paused"?"\u041F\u0430\u0443\u0437\u0430":"\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445";k=`<span class="ai-synergy__badge ai-synergy__badge--purple">${o(N)}</span>`}let z="",L="",q="";if(!t)z=`<div class="ai-synergy__gate rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                    <p class="text-xs font-semibold text-amber-600 dark:text-amber-400">\u0422\u043E\u043B\u044C\u043A\u043E \u0434\u043B\u044F \u043F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u043E\u0432 Premium</p>
                    <p class="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">\u0413\u043B\u0443\u0431\u043E\u043A\u0430\u044F \u0441\u0432\u044F\u0437\u044C \u043F\u0438\u0442\u0430\u043D\u0438\u044F \u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u043F\u043E \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0435 Premium.</p>
                </div>`;else if(e)z=`<div class="ai-synergy__running flex items-center justify-center gap-2 py-3 text-surface-500 dark:text-zinc-400">
                 <svg class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                 <span class="text-sm">\u0410\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u043C \u0441\u0432\u044F\u0437\u044C \u043F\u0438\u0442\u0430\u043D\u0438\u044F \u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A\u2026</span>
             </div>`;else if(r&&!n)q="ai-synergy__readiness--loading",z='<div class="ai-synergy__readiness-placeholder"><div class="ai-synergy__bar"><div class="ai-synergy__bar-fill" style="width:35%"></div></div><p class="text-xs text-surface-500 dark:text-surface-400">\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u043C \u0434\u0430\u043D\u043D\u044B\u0435 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434\u2026</p></div>';else if(n)if(c==="paused")z=`<div class="ai-synergy__readiness">
                    ${y}
                    <p class="text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${o(n.hint||"\u041F\u0430\u0443\u0437\u0430 \u0430\u043A\u0442\u0438\u0432\u043D\u0430")}</p>
                    ${g}
                </div>`,L=`
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-resume-pause" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F</button>
                        ${d!=="none"?'<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043F\u0440\u043E\u0448\u043B\u044B\u0439 \u043E\u0442\u0447\u0451\u0442</button>':""}
                    </div>`;else if(c==="insufficient_activity")z=`<div class="ai-synergy__readiness">
                    ${y}
                    <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434</p>
                    <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">\u041D\u0443\u0436\u043D\u044B \u0434\u043D\u0438 \u0441 3+ \u043F\u0440\u0438\u0451\u043C\u0430\u043C\u0438 \u043F\u0438\u0449\u0438 \u0441 \u0444\u043E\u0442\u043E, 2 \u0432\u0437\u0432\u0435\u0448\u0438\u0432\u0430\u043D\u0438\u044F \u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438. \u041D\u0430\u0447\u043D\u0438 \u0441 \u043E\u0434\u043D\u043E\u0433\u043E \u0434\u043D\u044F.</p>
                    ${g}
                </div>`,L=`
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-open-checklist" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">\u041D\u0430\u0447\u0430\u0442\u044C \u0432\u0435\u0441\u0442\u0438 \u0434\u043D\u0435\u0432\u043D\u0438\u043A</button>
                        ${d!=="none"?'<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043F\u0440\u043E\u0448\u043B\u044B\u0439 \u043E\u0442\u0447\u0451\u0442</button>':""}
                    </div>`;else if(c==="ready")if(d==="stale")z=`<div class="ai-synergy__readiness">
                        ${y}
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">${h?"\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442 \u0437\u0430 \u043F\u0440\u043E\u0448\u043B\u0443\u044E \u043D\u0435\u0434\u0435\u043B\u044E":"\u041E\u0442\u0447\u0451\u0442 \u0437\u0430 \u043F\u0440\u043E\u0448\u043B\u0443\u044E \u043D\u0435\u0434\u0435\u043B\u044E"}</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">${h?"\u0414\u0430\u043D\u043D\u044B\u0445 \u043D\u0435\u043C\u043D\u043E\u0433\u043E, \u043D\u043E \u043E\u0442\u0447\u0451\u0442 \u0443\u0436\u0435 \u043C\u043E\u0436\u043D\u043E \u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C.":"\u0414\u0430\u043D\u043D\u044B\u0445 \u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u2014 \u043C\u043E\u0436\u043D\u043E \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437."}</p>
                        ${g}
                    </div>`,L=`
                        <div class="flex flex-col gap-2">
                            <button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">${h?"\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437":a?"\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u043E\u0442\u0447\u0451\u0442":"\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437"}</button>
                            ${a?'<button type="button" data-action="open-ai-synergy-modal" class="text-xs text-surface-500 dark:text-surface-400 underline">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043F\u0440\u043E\u0448\u043B\u044B\u0439 \u043E\u0442\u0447\u0451\u0442</button>':""}
                        </div>`;else if(a&&s){let N=s.verdict?.headline||"",$=s.analyzed_at||"",S=$?K.formatDate($):"",j=(s.report_level||m)==="preliminary",f=_?mt(_):"";z=`<div class="ai-synergy__readiness">
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${o(N||"\u0414\u0430\u043D\u043D\u044B\u0445 \u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E")}</p>
                        <p class="text-[10px] text-surface-400 dark:text-surface-500 mt-1">
                            ${j?"\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442":"\u041F\u043E\u043B\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442"}${S?` \xB7 \u0430\u043D\u0430\u043B\u0438\u0437: ${o(S)}`:""}
                        </p>
                        ${p?'<p class="text-[11px] text-surface-500 dark:text-surface-400">\u0414\u0430\u043D\u043D\u044B\u0445 \u0441\u0442\u0430\u043B\u043E \u0431\u043E\u043B\u044C\u0448\u0435 \u2014 \u043C\u043E\u0436\u043D\u043E \u043F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u0430\u0442\u044C \u0434\u043E \u043F\u043E\u043B\u043D\u043E\u0433\u043E.</p>':""}
                        ${!p&&f&&!n.report_available?`<p class="text-[11px] text-surface-500 dark:text-surface-400">\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u043E\u0442\u0447\u0451\u0442 \u2014 ${o(f)}</p>`:""}
                    </div>`,L=`
                        <div class="flex flex-col gap-2">
                            <button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043E\u0442\u0447\u0451\u0442</button>
                            ${p?'<button type="button" data-action="reanalyze-ai-synergy" class="text-xs text-surface-500 dark:text-surface-400 underline">\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0434\u043E \u043F\u043E\u043B\u043D\u043E\u0433\u043E \u043E\u0442\u0447\u0451\u0442\u0430</button>':""}
                        </div>`}else d==="fresh"?(z=`<div class="ai-synergy__readiness">
                        ${y}
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">\u041E\u0442\u0447\u0451\u0442 \u0433\u043E\u0442\u043E\u0432</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">${h?"\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u0437\u0430 \u043D\u0435\u0434\u0435\u043B\u044E \u0443\u0436\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D.":"\u041F\u043E\u043B\u043D\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u0437\u0430 \u043D\u0435\u0434\u0435\u043B\u044E \u0443\u0436\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D."}</p>
                    </div>`,L='<button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043E\u0442\u0447\u0451\u0442</button>'):(z=`<div class="ai-synergy__readiness">
                        ${y}
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">${h?"\u041C\u043E\u0436\u043D\u043E \u0441\u0434\u0435\u043B\u0430\u0442\u044C \u043F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442":"\u0414\u0430\u043D\u043D\u044B\u0445 \u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E"}</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">${h?"\u0414\u043D\u0435\u0439 \u0441 \u043F\u0438\u0442\u0430\u043D\u0438\u0435\u043C \u043D\u0435\u043C\u043D\u043E\u0433\u043E \u2014 \u0432\u044B\u0432\u043E\u0434\u044B \u0431\u0443\u0434\u0443\u0442 \u043E\u0441\u0442\u043E\u0440\u043E\u0436\u043D\u0435\u0435.":"\u041C\u043E\u0436\u043D\u043E \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0442\u044C \u043F\u043E\u043B\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437 \u0437\u0430 \u043D\u0435\u0434\u0435\u043B\u044E."}</p>
                    </div>`,L=`<button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">${h?"\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437":"\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437"}</button>`);else{let N=Rt(n.blocks||[]),$=(n.blocks||[]).find(f=>!f.valid&&f.required>0),S=ie($),j=n.hint||"";z=`<div class="ai-synergy__readiness">
                    ${y}
                    ${N||`<p class="text-sm text-surface-600 dark:text-zinc-300">${o(j)}</p>`}
                    ${N&&j?`<p class="ai-synergy__hint text-[11px] text-surface-500 dark:text-surface-400 mt-2">${o(j)}</p>`:""}
                    ${g}
                </div>`,L=`
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-open-checklist" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press flex items-center justify-center gap-2">
                            <span>${o(S)}</span>
                            <span class="ai-synergy__period-tag opacity-70">${o(i==="custom"?"\u043A\u0430\u0441\u0442\u043E\u043C":`${i} \u0434\u043D.`)}</span>
                        </button>
                        ${d!=="none"?'<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043F\u0440\u043E\u0448\u043B\u044B\u0439 \u043E\u0442\u0447\u0451\u0442</button>':""}
                    </div>`}else if(a&&s){let N=s.verdict?.headline||"";z=`<p class="ai-synergy__verdict text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${o(N||"\u0412\u0435\u0440\u0434\u0438\u043A\u0442 \u0433\u043E\u0442\u043E\u0432")}</p>`,L='<button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043E\u0442\u0447\u0451\u0442</button>'}else L='<button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437</button>';return`
            <section class="ai-synergy-widget glass rounded-2xl p-3.5" aria-label="\u0418\u0418-\u0421\u0438\u043D\u0435\u0440\u0433\u0438\u044F">
                <div class="ai-synergy__head flex items-center justify-between gap-2 min-w-0">
                    <h3 class="ai-synergy__title text-sm font-semibold text-surface-900 dark:text-zinc-100 truncate">\u0418\u0418-\u0421\u0438\u043D\u0435\u0440\u0433\u0438\u044F</h3>
                    ${k}
                </div>

                <div class="ai-synergy__body ${q}" data-ai-synergy-body>
                    ${z}
                </div>

                ${L?`<div class="ai-synergy__footer">${L}</div>`:""}
            </section>
        `},aiSynergyReadinessSheet(t,{period:e="7",customStart:a="",customEnd:s="",todayISO:n=""}={}){if(!t)return"";let r=Rt(t.blocks||[],{hideExcluded:!0}),i=t.hint||"",l=t.checklist||[],u=String(t?.period?.end||"").slice(0,10),c=l.map(g=>{let k=le(g.action),C=u&&(g.action==="add_workout"||g.action==="add_weight")?` data-date="${o(u)}"`:"";return`<button type="button" data-action="${k}"${C} class="ai-synergy__checklist-item">${o(g.label||"")}</button>`}).join(""),d=t.status==="paused",m=qt(t,{period:e,customStart:a,customEnd:s}),h=Array.isArray(t.missing_nutrition_days)?t.missing_nutrition_days:[],p=h.length?`<div class="ai-synergy__missing">
                   <span class="ai-synergy__missing-label">\u041D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442 \u0434\u043D\u0435\u0439 \u0441 \u043F\u0438\u0442\u0430\u043D\u0438\u0435\u043C</span>
                   <div class="ai-synergy__missing-list">
                       ${h.map(g=>`<button type="button" data-action="synergy-add-meal" data-date="${o(String(g).slice(0,10))}" class="ai-synergy__missing-day">${o(mt(g))}</button>`).join("")}
                   </div>
                   <p class="ai-synergy__missing-note">\u0412 \u0434\u0435\u043D\u044C \u043D\u0443\u0436\u043D\u043E 3+ \u043F\u0440\u0438\u0451\u043C\u0430 \u043F\u0438\u0449\u0438, \u043A\u0430\u0436\u0434\u044B\u0439 \u0434\u043E\u0431\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0441 \u0444\u043E\u0442\u043E: \u0432\u044B\u0431\u0435\u0440\u0438 \u043F\u0440\u043E\u043F\u0443\u0449\u0435\u043D\u043D\u044B\u0439 \u0434\u0435\u043D\u044C \u0438 \u043F\u0440\u0438\u043A\u0440\u0435\u043F\u0438 \u0444\u043E\u0442\u043E.</p>
               </div>`:"",_="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none",b="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5",y=this.aiSynergyFilters({period:e,customStart:a,customEnd:s,todayISO:n,note:this.aiSynergyPeriodNote(e)});return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto ai-synergy__checklist-overlay" role="dialog" aria-modal="true" aria-labelledby="ai-synergy-checklist-title">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="synergy-close-checklist"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe ai-synergy__checklist-panel">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">\u0418\u0418-\u0421\u0418\u041D\u0415\u0420\u0413\u0418\u042F</div>
                                <h3 id="ai-synergy-checklist-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">\u0414\u0430\u043D\u043D\u044B\u0435 \u0434\u043B\u044F \u043E\u0442\u0447\u0451\u0442\u0430</h3>
                            </div>
                            <button type="button" data-action="synergy-close-checklist" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-50 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        ${m?`<p class="ai-synergy__period text-[10px] text-zinc-500 dark:text-zinc-400">${o(m)}</p>`:""}
                        ${r?`<div class="ai-synergy__readiness">${r}</div>`:""}
                        ${p}
                        ${i?`<p class="ai-synergy__hint text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">${o(i)}</p>`:""}
                        ${c?`<div class="ai-synergy__checklist">${c}</div>`:""}
                        <div class="ai-synergy__pause-form hidden" data-synergy-pause-form>
                            <div class="flex gap-1.5 flex-wrap">
                                ${[["pause","\u041F\u0430\u0443\u0437\u0430"],["sick","\u0411\u043E\u043B\u0435\u0437\u043D\u044C"],["injury","\u0422\u0440\u0430\u0432\u043C\u0430"]].map(([g,k],C)=>`
                                    <button type="button" data-action="synergy-set-pause-kind" data-pause-kind="${g}" aria-pressed="${C===0}"
                                            class="ai-synergy__chip ${C===0?"is-active":""} px-3 py-1.5 rounded-full text-xs">${k}</button>`).join("")}
                            </div>
                            <div class="grid grid-cols-2 gap-2.5 mt-3">
                                <div class="min-w-0">
                                    <label class="${b}">\u0421</label>
                                    <input type="date" data-pause-start value="${o(n)}" max="${o(n)}" class="${_}"/>
                                </div>
                                <div class="min-w-0">
                                    <label class="${b}">\u041F\u043E</label>
                                    <input type="date" data-pause-end value="${o(n)}" class="${_}"/>
                                </div>
                            </div>
                            <label class="flex items-center gap-2 mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                                <input type="checkbox" data-pause-indefinite/> \u0411\u0435\u0441\u0441\u0440\u043E\u0447\u043D\u043E
                            </label>
                            <button type="button" data-action="synergy-set-pause" class="mt-3 w-full py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">\u041D\u0430\u0447\u0430\u0442\u044C \u043F\u0430\u0443\u0437\u0443</button>
                        </div>
                        ${d?'<button type="button" data-action="synergy-resume-pause" class="w-full py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F</button>':""}
                        ${t.report_state&&t.report_state!=="none"?'<button type="button" data-action="synergy-past-report" class="w-full py-3 rounded-2xl glass text-sm font-semibold">\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C \u043F\u0440\u043E\u0448\u043B\u044B\u0439 \u043E\u0442\u0447\u0451\u0442</button>':""}
                        <div class="pt-3.5 border-t border-zinc-200 dark:border-white/10">${y}</div>
                    </div>
                </div>
            </div>
        `},weightTile({due:t=!1,reason:e="\u0412\u0435\u0441 \u0441\u0435\u0433\u043E\u0434\u043D\u044F",lastWeight:a=null,draftWeight:s=null,direction:n=null}={}){if(!t)return"";let r=Number(s??a),i=Number.isFinite(r)&&r>0?r.toFixed(1):"0.0",l=[["down","\u041D\u0438\u0436\u0435"],["same","\u0422\u0430\u043A \u0436\u0435"],["up","\u0412\u044B\u0448\u0435"]];return`
            <section class="ai-synergy__weight-tile glass rounded-2xl p-3.5" aria-label="\u0412\u0435\u0441">
                <h3 class="ai-synergy__title text-sm font-semibold text-surface-900 dark:text-zinc-100">${o(e)}</h3>
                <div class="ai-synergy__weight-value-row">
                    <button type="button" data-action="synergy-open-weight" class="ai-synergy__weight-value tabular-nums" aria-label="\u0412\u0432\u0435\u0441\u0442\u0438 \u0442\u043E\u0447\u043D\u044B\u0439 \u0432\u0435\u0441">${o(i)} \u043A\u0433</button>
                    <button type="button" data-action="synergy-weight-step" data-delta="-0.1" class="ai-synergy__weight-step" aria-label="\u041C\u0438\u043D\u0443\u0441 0,1 \u043A\u0433">\u2212</button>
                    <button type="button" data-action="synergy-weight-step" data-delta="0.1" class="ai-synergy__weight-step" aria-label="\u041F\u043B\u044E\u0441 0,1 \u043A\u0433">+</button>
                </div>
                <div class="ai-synergy__weight-directions">
                    <span class="text-[11px] text-surface-500 dark:text-surface-400">\u0421\u0442\u0440\u0435\u043B\u043A\u0430:</span>
                    ${l.map(([u,c])=>`
                        <button type="button" data-action="synergy-weight-direction" data-direction="${u}"
                                aria-pressed="${n===u}"
                                class="ai-synergy__chip ${n===u?"is-active":""} px-2.5 py-1 rounded-full text-[11px]">${c}</button>`).join("")}
                </div>
                <div class="ai-synergy__weight-footer">
                    <button type="button" data-action="synergy-weight-dismiss" class="text-[11px] text-surface-500 dark:text-surface-400 underline">\u041C\u043D\u0435 \u043B\u0435\u043D\u044C</button>
                    <div class="flex items-center gap-2">
                        <button type="button" data-action="synergy-weight-later" class="text-[11px] text-surface-500 dark:text-surface-400 underline">\u041F\u043E\u0437\u0436\u0435</button>
                        <button type="button" data-action="synergy-weight-save" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-xs font-semibold">\u0413\u043E\u0442\u043E\u0432\u043E</button>
                    </div>
                </div>
            </section>
        `},synergyWeightSheet({value:t="",measuredOn:e="",todayISO:a=""}={}){let s=t===""||t==null?"":String(t),n=a||e;return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto" role="dialog" aria-modal="true" aria-labelledby="synergy-weight-sheet-title">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="synergy-close-weight-sheet"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                        <div class="flex items-start justify-between gap-3">
                            <h3 id="synergy-weight-sheet-title" class="text-base font-bold">\u0412\u0435\u0441</h3>
                            <button type="button" data-action="synergy-close-weight-sheet" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 flex items-center justify-center">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        <div class="ai-synergy__weight-sheet">
                            <label class="block text-xs text-zinc-500 dark:text-zinc-400 font-semibold mb-1">\u0412\u0435\u0441, \u043A\u0433</label>
                            <input type="number" inputmode="decimal" step="0.1" min="30" max="300" data-synergy-weight-input value="${o(s)}" class="w-full px-3 py-2 rounded-xl glass-input text-sm"/>
                            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">\u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u0434\u0438\u0430\u043F\u0430\u0437\u043E\u043D: 30\u2013300 \u043A\u0433</p>
                            <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mt-3 mb-1.5">\u0414\u0430\u0442\u0430</label>
                            <input type="date" data-synergy-weight-date value="${o(e)}" max="${o(n)}" class="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none"/>
                            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">\u041C\u043E\u0436\u043D\u043E \u0443\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u0440\u043E\u0448\u0435\u0434\u0448\u0443\u044E \u0434\u0430\u0442\u0443, \u0447\u0442\u043E\u0431\u044B \u0434\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043F\u0435\u0440\u0438\u043E\u0434.</p>
                        </div>
                        <div class="flex gap-2 pt-1">
                            <button type="button" data-action="synergy-close-weight-sheet" class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">\u041E\u0442\u043C\u0435\u043D\u0430</button>
                            <button type="button" data-action="synergy-weight-sheet-save" class="flex-1 py-3 rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white font-semibold text-sm">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</button>
                        </div>
                    </div>
                </div>
            </div>
        `},synergyWorkoutSheet({date:t="",todayISO:e="",name:a="",kind:s="strength",durationMin:n=45,exercises:r=[]}={}){let i=s==="cardio"?"cardio":"strength",l=e||t,u=Number.isFinite(Number(n))&&Number(n)>0?Math.round(Number(n)):45,c=Array.isArray(r)&&r.length?r:[{name:"",sets:2,reps:10},{name:"",sets:2,reps:10},{name:"",sets:2,reps:10}],d=c.map(h=>`
            <div class="ai-synergy__exercise-row" data-synergy-exercise-row>
                <input type="text" data-synergy-exercise-name value="${o(h?.name||"")}"
                       placeholder="\u0423\u043F\u0440\u0430\u0436\u043D\u0435\u043D\u0438\u0435" maxlength="255"
                       class="ai-synergy__workout-input ai-synergy__exercise-name"/>
                <input type="number" inputmode="numeric" min="1" max="20" step="1"
                       data-synergy-exercise-sets value="${o(String(h?.sets??2))}"
                       aria-label="\u041F\u043E\u0434\u0445\u043E\u0434\u044B" class="ai-synergy__workout-input"/>
                <input type="number" inputmode="numeric" min="1" max="500" step="1"
                       data-synergy-exercise-reps value="${o(String(h?.reps??10))}"
                       aria-label="\u041F\u043E\u0432\u0442\u043E\u0440\u0435\u043D\u0438\u044F" class="ai-synergy__workout-input"/>
            </div>`).join(""),m=(h,p)=>{let _=h===i;return`<button type="button" data-synergy-workout-kind="${h}"
                            aria-pressed="${_}"
                            class="ai-synergy__chip ${_?"is-active":""} px-3 py-1.5 rounded-full text-xs">${p}</button>`};return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto" role="dialog" aria-modal="true" aria-labelledby="synergy-workout-sheet-title">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="synergy-close-workout-sheet"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe ai-synergy__workout-panel">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">\u0418\u0418-\u0421\u0418\u041D\u0415\u0420\u0413\u0418\u042F</div>
                                <h3 id="synergy-workout-sheet-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0443</h3>
                            </div>
                            <button type="button" data-action="synergy-close-workout-sheet" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 flex items-center justify-center flex-shrink-0">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        <div class="ai-synergy__workout-sheet">
                            <div class="grid grid-cols-2 gap-2.5">
                                <div class="min-w-0">
                                    <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">\u0414\u0430\u0442\u0430</label>
                                    <input type="date" data-synergy-workout-date value="${o(t)}" max="${o(l)}"
                                           class="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none"/>
                                </div>
                                <div class="min-w-0">
                                    <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">\u0414\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C, \u043C\u0438\u043D</label>
                                    <input type="number" inputmode="numeric" min="10" max="1440" step="1"
                                           data-synergy-workout-duration value="${o(String(u))}"
                                           class="ai-synergy__workout-input w-full px-3 py-2.5 rounded-xl"/>
                                </div>
                            </div>
                            <div>
                                <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">\u0422\u0438\u043F</label>
                                <div class="flex gap-1.5 flex-wrap" role="group" aria-label="\u0422\u0438\u043F \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438">
                                    ${m("strength","\u0421\u0438\u043B\u043E\u0432\u0430\u044F")}
                                    ${m("cardio","\u041A\u0430\u0440\u0434\u0438\u043E")}
                                </div>
                            </div>
                            <div>
                                <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435</label>
                                <input type="text" data-synergy-workout-name value="${o(a)}"
                                       placeholder="${i==="cardio"?"\u041A\u0430\u0440\u0434\u0438\u043E":"\u0421\u0438\u043B\u043E\u0432\u0430\u044F \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0430"}"
                                       maxlength="255" class="ai-synergy__workout-input w-full px-3 py-2.5 rounded-xl"/>
                            </div>
                            <div data-workout-strength-fields ${i==="strength"?"":"hidden"}>
                                <div class="ai-synergy__exercise-head">
                                    <span>\u0423\u043F\u0440\u0430\u0436\u043D\u0435\u043D\u0438\u0435</span><span>\u041F\u043E\u0434\u0445\u043E\u0434\u044B</span><span>\u041F\u043E\u0432\u0442\u043E\u0440\u044B</span>
                                </div>
                                <div class="ai-synergy__exercise-list">
                                    ${d}
                                </div>
                            </div>
                            <div data-workout-cardio-fields ${i==="cardio"?"":"hidden"}>
                                <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">\u0423\u043F\u0440\u0430\u0436\u043D\u0435\u043D\u0438\u0435</label>
                                <input type="text" data-synergy-cardio-name value="${o(c[0]?.name||"")}"
                                       placeholder="\u0411\u0435\u0433, \u0432\u0435\u043B\u043E\u0442\u0440\u0435\u043D\u0430\u0436\u0451\u0440\u2026" maxlength="255"
                                       class="ai-synergy__workout-input w-full px-3 py-2.5 rounded-xl"/>
                            </div>
                            <p class="ai-synergy__workout-hint">\u0414\u043B\u044F \u0437\u0430\u0447\u0451\u0442\u0430: \u043E\u0442 10 \u043C\u0438\u043D\u0443\u0442. \u0421\u0438\u043B\u043E\u0432\u0430\u044F \u2014 \u043C\u0438\u043D\u0438\u043C\u0443\u043C 3 \u0443\u043F\u0440\u0430\u0436\u043D\u0435\u043D\u0438\u044F \u0438 6 \u0440\u0430\u0431\u043E\u0447\u0438\u0445 \u043F\u043E\u0434\u0445\u043E\u0434\u043E\u0432 (\u0440\u0430\u0437\u043C\u0438\u043D\u043A\u0430 \u043D\u0435 \u0441\u0447\u0438\u0442\u0430\u0435\u0442\u0441\u044F). \u041A\u0430\u0440\u0434\u0438\u043E \u2014 \u043B\u044E\u0431\u0430\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u0441 \u0434\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C\u044E.</p>
                        </div>
                        <div class="flex gap-2 pt-1">
                            <button type="button" data-action="synergy-close-workout-sheet" class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">\u041E\u0442\u043C\u0435\u043D\u0430</button>
                            <button type="button" data-action="synergy-workout-sheet-save" class="flex-1 py-3 rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white font-semibold text-sm">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</button>
                        </div>
                    </div>
                </div>
            </div>
        `},aiSynergySleepModal({value:t="",period:e="7",customStart:a="",customEnd:s="",todayISO:n=""}={}){let r='type="number" min="4" max="12" step="0.5"',i="ai-synergy-sleep-input";return`
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-ai-synergy-sleep-modal"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="ai-synergy-sleep-title">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-1">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">\u0418\u0418-\u0421\u0418\u041D\u0415\u0420\u0413\u0418\u042F</div>
                                <h3 id="ai-synergy-sleep-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">\u041F\u0435\u0440\u0438\u043E\u0434 \u0438 \u0441\u043E\u043D</h3>
                            </div>
                            <button type="button" data-action="close-ai-synergy-sleep-modal" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        ${this.aiSynergyFilters({period:e,customStart:a,customEnd:s,todayISO:n,note:this.aiSynergyPeriodNote(e)})}

                        <div class="space-y-3" data-ai-synergy-sleep-form>
                            <div>
                                <label for="${i}" class="block text-xs text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">\u0421\u0440\u0435\u0434\u043D\u0438\u0439 \u0441\u043E\u043D (\u0447\u0430\u0441\u044B)</label>
                                <div class="flex items-center gap-3">
                                    <input id="${i}" name="avg_sleep_hours" ${r} value="${o(t===""?"":String(t))}" placeholder="\u2014 \u043F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C"
                                            class="w-24 px-3 py-2 rounded-xl glass-input text-zinc-900 dark:text-zinc-100 text-sm focus:border-purple-500 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"/>
                                    <span class="text-xs text-zinc-500 dark:text-zinc-400">\u0447</span>
                                </div>
                                <p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">\u041E\u043F\u0446\u0438\u043E\u043D\u0430\u043B\u044C\u043D\u043E: \u043E\u0442 4 \u0434\u043E 12 \u0447\u0430\u0441\u043E\u0432. \u041E\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043F\u0443\u0441\u0442\u044B\u043C, \u0447\u0442\u043E\u0431\u044B \u043F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C.</p>
                            </div>

                            <div class="flex gap-2 pt-1">
                                <button type="button" data-action="close-ai-synergy-sleep-modal"
                                        class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">
                                    \u041F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C
                                </button>
                                <button type="button" id="ai-synergy-sleep-confirm" data-action="confirm-ai-synergy-sleep"
                                        class="flex-1 py-3 rounded-2xl bg-zinc-900 dark:bg-zinc-800 border border-zinc-700 text-zinc-100 font-semibold text-sm transition-colors hover:bg-zinc-800 dark:hover:bg-zinc-700">
                                    \u0413\u043E\u0442\u043E\u0432\u043E
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `},aiSynergyModal(t,{targets:e={},period:a="7",customStart:s="",customEnd:n="",todayISO:r="",readiness:i=null}={}){let l=t?.verdict||{},u=!t||!t.verdict,c=l.overall_score!=null&&Number.isFinite(Number(l.overall_score))?Number(l.overall_score):null,d=c!=null?c.toFixed(1):"",m=l.headline||"",h=t?.analyzed_at||"",p=t?.period_days||"",_=t?.start_date||"",b=t?.end_date||"",g=(t?.report_level||"full")==="preliminary",k=Array.isArray(t?.daily_summaries)?t.daily_summaries:[],C=Array.isArray(t?.workout_summaries)?t.workout_summaries:[],P=!1,z="",L=a==="custom"?"custom":Number(a)>=30?"month":"week",q=a==="custom"?String(t?.start_date||"").slice(0,10)===String(s)&&String(t?.end_date||"").slice(0,10)===String(n):t?.period_days!=null?Number(t.period_days)===Number(a):t?.period_type===L;if(i){if(i.status==="ready"&&i.report_available===!1){P=!0;let v=i.next_report_at||"";z=v?mt(v):""}}else if(h&&q){let v=new Date(h);if(!isNaN(v.getTime())){let A=new Date(v.getTime()+ne*24*60*60*1e3);Date.now()<A.getTime()&&(P=!0,z=K.formatDate(A.toISOString()))}}let N="";if(_&&b){let v=K.formatDate(_),A=K.formatDate(b);N=v===A?v:`${v} \u2014 ${A}`}else p&&(N=`${p} \u0434\u043D\u0435\u0439`);let $=[];h&&$.push(K.formatDate(h)),N&&$.push(N);let S=$.join(" \xB7 "),j=t?.metrics_snapshot||{},f=v=>Math.round(Number(v)),F=(v,A="")=>`${v>0?"+":""}${v}${A?" "+A:""}`,Q=v=>{let A=Number(v);return Number.isFinite(A)&&A>0?A.toFixed(1):""},W=v=>mt(v)||String(v||""),D=Number(e?.calories),E=Number(e?.protein),Z=Number.isFinite(D)&&D>0,R=Number.isFinite(E)&&E>0,et=({label:v,value:A,unit:Y="",hint:st="",deviation:nt=""})=>`
            <div class="ai-synergy-report__metric-card">
                <span class="ai-synergy-report__metric-label">${o(v)}</span>
                <span class="ai-synergy-report__metric-value">
                    ${o(String(A))}${Y?`<span class="ai-synergy-report__metric-unit">${o(Y)}</span>`:""}
                    ${nt?`<span class="ai-synergy-report__metric-delta">${o(nt)}</span>`:""}
                </span>
                ${st?`<span class="ai-synergy-report__metric-hint">${o(st)}</span>`:""}
            </div>`,x=[],I=Number(j.avg_calories);if(Number.isFinite(I)){let v=Z?Math.round(I/D*100):null,A=Z?f(I-D):null;x.push(et({label:"\u041A\u0430\u043B\u043E\u0440\u0438\u0438",value:f(I),unit:"\u043A\u043A\u0430\u043B/\u0434\u0435\u043D\u044C",hint:Z?`${v}% \u043E\u0442 \u0446\u0435\u043B\u0438 ${f(D)}`:"\u0441\u0440\u0435\u0434\u043D\u0435\u0435 \u0437\u0430 \u0434\u0435\u043D\u044C \u0441 \u0437\u0430\u043F\u0438\u0441\u044F\u043C\u0438",deviation:A!=null?F(A):""}))}let M=Number(j.avg_protein);if(Number.isFinite(M)){let v=R?Math.round(M/E*100):null,A=R?f(M-E):null;x.push(et({label:"\u0411\u0435\u043B\u043E\u043A",value:f(M),unit:"\u0433/\u0434\u0435\u043D\u044C",hint:R?`${v}% \u043E\u0442 \u0446\u0435\u043B\u0438 ${f(E)} \u0433`:"\u0441\u0440\u0435\u0434\u043D\u0435\u0435 \u0437\u0430 \u0434\u0435\u043D\u044C \u0441 \u0437\u0430\u043F\u0438\u0441\u044F\u043C\u0438",deviation:A!=null?F(A,"\u0433"):""}))}let H=j.valid_workouts??j.total_workouts,O=Number(H),G=Number.isFinite(O)&&O>0,X=j.tonnage_trend,ut=X!=null&&String(X).trim()!==""&&String(X).trim()!=="\u2014";x.push(et({label:"\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",value:G?f(O):"\u2014",unit:G?"\u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434":"",hint:G?ut?`\u0442\u043E\u043D\u043D\u0430\u0436 ${X}`:"\u0434\u0438\u043D\u0430\u043C\u0438\u043A\u0430 \u0442\u043E\u043D\u043D\u0430\u0436\u0430 \u043D\u0435 \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u0430\u043D\u0430":"\u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445"}));let V=t?.weight||null;if(V){let v=Number(V.start_kg),A=Number(V.end_kg),Y=V.trend_kg_week,st=V.start_kg!=null&&Number.isFinite(v),nt=V.end_kg!=null&&Number.isFinite(A),xt=st&&nt?`${v.toFixed(1)} \u2192 ${A.toFixed(1)}`:st?`${v.toFixed(1)} \u2192 \u2014`:nt?`\u2014 \u2192 ${A.toFixed(1)}`:"\u2014",ot="\u2014";if(Y!=null&&Number.isFinite(Number(Y))){let kt=Number(Y);ot=`${kt>0?"+":""}${kt.toFixed(1)} \u043A\u0433/\u043D\u0435\u0434`}else V.qualitative_trend?ot={down:"\u0441\u043D\u0438\u0436\u0435\u043D\u0438\u0435",same:"\u0441\u0442\u0430\u0431\u0438\u043B\u044C\u043D\u043E",up:"\u0440\u043E\u0441\u0442"}[V.qualitative_trend]||"\u2014":(V.points||0)<2&&(ot="\u043F\u043E \u0437\u0430\u043F\u0438\u0441\u044F\u043C");let vt=st&&nt?F(f((A-v)*10)/10,"\u043A\u0433"):"";x.push(et({label:"\u0412\u0435\u0441",value:xt,unit:"\u043A\u0433",hint:ot,deviation:vt}))}let ft=x.length?`<section class="ai-synergy-report__metrics">${x.join("")}</section>`:"",lt=[];k.length&&lt.push(`${k.length} \u0434\u043D. \u0438\u0442\u043E\u0433\u043E\u0432`),C.length&&lt.push(`${C.length} \u0440\u0430\u0437\u0431\u043E\u0440\u043E\u0432 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A`);let ct=[];N&&ct.push(`<span class="ai-synergy-report__chip">${o(N)}</span>`),g&&ct.push('<span class="ai-synergy-report__chip ai-synergy-report__chip--warn">\u041C\u0430\u043B\u043E \u0434\u0430\u043D\u043D\u044B\u0445</span>'),lt.length&&ct.push(`<span class="ai-synergy-report__chip">${o(lt.join(" \xB7 "))}</span>`);let ht=`
            <section class="ai-synergy-report__hero">
                ${d?`<div class="ai-synergy-report__score" aria-label="\u041E\u0446\u0435\u043D\u043A\u0430 \u0441\u0438\u043D\u0435\u0440\u0433\u0438\u0438 ${o(d)} \u0438\u0437 10">
                    <span class="ai-synergy-report__score-value">${o(d)}</span>
                    <span class="ai-synergy-report__score-max">/10</span>
                    <span class="ai-synergy-report__score-label">\u0441\u0438\u043D\u0435\u0440\u0433\u0438\u044F</span>
                </div>`:""}
                <div class="ai-synergy-report__hero-body">
                    <span class="ai-synergy-report__eyebrow">${g?"\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442":"\u041E\u0442\u0447\u0451\u0442 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434"}</span>
                    <p class="ai-synergy-report__headline">${o(m||"\u2014")}</p>
                    ${ct.length?`<div class="ai-synergy-report__chips">${ct.join("")}</div>`:""}
                </div>
            </section>`,gt=(v,A)=>{let Y=A==="workout",st=Q(v.overall_score),nt=W(v.date),xt=Y?[nt,v.name].filter(Boolean).join(" \xB7 "):nt,ot=[];Y?(Array.isArray(v.highlights)&&v.highlights.length&&ot.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--good">${o(v.highlights[0])}</span>`),Array.isArray(v.next_workout_focus)&&v.next_workout_focus.length&&ot.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--warn">${o(v.next_workout_focus[0])}</span>`)):(Array.isArray(v.strengths)&&v.strengths.length&&ot.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--good">${o(v.strengths[0])}</span>`),Array.isArray(v.attention)&&v.attention.length&&ot.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--warn">${o(v.attention[0])}</span>`));let vt=Y&&v.duration_min?`<span class="ai-synergy-source-card__meta">${o(String(Math.round(Number(v.duration_min))))} \u043C\u0438\u043D</span>`:"";return`
                <article class="ai-synergy-source-card${Y?" ai-synergy-source-card--workout":""}">
                    <div class="ai-synergy-source-card__head">
                        <span class="ai-synergy-source-card__date">${o(xt)}</span>
                        ${st?`<span class="ai-synergy-source-card__score">${o(st)}</span>`:""}
                    </div>
                    ${v.summary?`<p class="ai-synergy-source-card__text">${o(v.summary)}</p>`:""}
                    ${vt||ot.length?`<div class="ai-synergy-source-card__tags">${vt}${ot.join("")}</div>`:""}
                </article>`},w=(v,A,Y)=>A.length?`
                <div class="ai-synergy-report__source-group">
                    <div class="ai-synergy-report__source-title">${o(v)} <span>${A.length}</span></div>
                    <div class="ai-synergy-report__source-scroll">${A.map(st=>gt(st,Y)).join("")}</div>
                </div>`:"",B=k.length||C.length?`
            <section class="ai-synergy-report__section ai-synergy-report__sources">
                <div class="ai-synergy-report__section-title">\u041E\u0441\u043D\u043E\u0432\u0430 \u043E\u0442\u0447\u0451\u0442\u0430</div>
                ${w("\u0414\u043D\u0435\u0432\u043D\u044B\u0435 \u0438\u0442\u043E\u0433\u0438",k,"daily")}
                ${w("\u0420\u0430\u0437\u0431\u043E\u0440\u044B \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A",C,"workout")}
            </section>`:"",U=v=>!v||v.length===0?"":`<div class="ai-synergy-report__findings">${v.map(A=>{let Y=typeof A=="object"&&A!==null,st=Y?A.text:A,nt=Y&&A.tone||"warning";return`<div class="ai-synergy-report__finding ai-synergy-report__finding--${["success","warning","risk"].includes(nt)?nt:"warning"}">
                    <span class="ai-synergy-report__finding-dot" aria-hidden="true"></span>
                    <p>${o(String(st??""))}</p>
                </div>`}).join("")}</div>`,at=U(l.key_findings),J=U(l.growth_points),rt=U(l.risk_factors),T=l.nutrition_adjustment||l.workout_adjustment?`
            <section class="ai-synergy-report__section">
                <div class="ai-synergy-report__section-title">\u0420\u0435\u043A\u043E\u043C\u0435\u043D\u0434\u0430\u0446\u0438\u0438</div>
                <div class="ai-synergy-report__recommendations">
                    ${l.nutrition_adjustment?`<div class="ai-synergy-report__rec"><span class="ai-synergy-report__rec-label">\u041F\u0438\u0442\u0430\u043D\u0438\u0435</span><p>${o(String(l.nutrition_adjustment))}</p></div>`:""}
                    ${l.workout_adjustment?`<div class="ai-synergy-report__rec"><span class="ai-synergy-report__rec-label">\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438</span><p>${o(String(l.workout_adjustment))}</p></div>`:""}
                </div>
            </section>`:"",pt=`
            <div class="ai-synergy-report__analysis">
                ${at?`<section class="ai-synergy-report__section"><div class="ai-synergy-report__section-title">\u041A\u043B\u044E\u0447\u0435\u0432\u044B\u0435 \u0432\u044B\u0432\u043E\u0434\u044B</div>${at}</section>`:""}
                ${J||rt?`<div class="ai-synergy-report__two-col">
                    ${J?`<section class="ai-synergy-report__section"><div class="ai-synergy-report__section-title">\u0422\u043E\u0447\u043A\u0438 \u0440\u043E\u0441\u0442\u0430</div>${J}</section>`:""}
                    ${rt?`<section class="ai-synergy-report__section"><div class="ai-synergy-report__section-title">\u0424\u0430\u043A\u0442\u043E\u0440\u044B \u0440\u0438\u0441\u043A\u0430</div>${rt}</section>`:""}
                </div>`:""}
                ${T}
            </div>`,it=t?.data_quality||{},tt=[];it.unlogged_workouts&&tt.push("\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438 \u043E\u0442\u043C\u0435\u0447\u0430\u043B\u0438\u0441\u044C \u043A\u0430\u043A \u043D\u0435\u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043D\u044B\u0435 \u2014 \u043E\u0431\u044A\u0451\u043C \u043D\u0435 \u043E\u0446\u0435\u043D\u0451\u043D"),it.unlogged_meals&&tt.push("\u041F\u0440\u0438\u0451\u043C\u044B \u043F\u0438\u0449\u0438 \u043E\u0442\u043C\u0435\u0447\u0430\u043B\u0438\u0441\u044C \u043A\u0430\u043A \u043D\u0435\u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043D\u044B\u0435 \u2014 \u0440\u0430\u0446\u0438\u043E\u043D \u043E\u0446\u0435\u043D\u0451\u043D \u043F\u043E \u0437\u0430\u043F\u0438\u0441\u044F\u043C"),it.duplicate_workouts&&tt.push("\u041E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D\u044B \u0434\u0443\u0431\u043B\u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A \u2014 \u043E\u043D\u0438 \u043D\u0435 \u0443\u0447\u0438\u0442\u044B\u0432\u0430\u043B\u0438\u0441\u044C"),it.nutrition_coverage!=null&&Number(it.nutrition_coverage)<.7&&tt.push("\u041F\u043E\u043A\u0440\u044B\u0442\u0438\u0435 \u043F\u0438\u0442\u0430\u043D\u0438\u044F \u043D\u0438\u0436\u0435 70% \u2014 \u0432\u044B\u0432\u043E\u0434\u044B \u043F\u043E \u0437\u0430\u043F\u0438\u0441\u044F\u043C"),it.weight_intake_mismatch&&tt.push("\u0420\u0430\u0441\u0447\u0451\u0442\u043D\u044B\u0439 \u0431\u0430\u043B\u0430\u043D\u0441 \u043A\u0430\u043B\u043E\u0440\u0438\u0439 \u0440\u0430\u0441\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0441 \u0434\u0438\u043D\u0430\u043C\u0438\u043A\u043E\u0439 \u0432\u0435\u0441\u0430");let _t=tt.length?`<details class="ai-synergy-report__quality">
                   <summary>\u041A\u0430\u0447\u0435\u0441\u0442\u0432\u043E \u0434\u0430\u043D\u043D\u044B\u0445 <span>${tt.length}</span></summary>
                   <ul class="ai-synergy__quality-list">${tt.map(v=>`<li>${o(v)}</li>`).join("")}</ul>
               </details>`:"",yt=i?.status,wt=oe(t?.confidence??t?.readiness),dt;if(u)yt==="ready"?dt='<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437</button>':dt='<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="synergy-open-checklist">\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435</button>';else if(yt!=="ready")dt='<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="synergy-open-checklist">\u0414\u043E\u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435</button>';else if(P){let v=z?`\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u043E\u0442\u0447\u0451\u0442 \u2014 ${z}`:"\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u043E\u0442\u0447\u0451\u0442 \u2014 \u043F\u043E\u043D\u0435\u0434\u0435\u043B\u044C\u043D\u0438\u043A";dt=`<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary ai-synergy-modal__footer-btn--disabled" disabled>
                                 <span>${o(v)}</span>
                              </button>`}else dt=`<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">${i?.upgrade_available?"\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0434\u043E \u043F\u043E\u043B\u043D\u043E\u0433\u043E":"\u041F\u0435\u0440\u0435\u0441\u0447\u0438\u0442\u0430\u0442\u044C"}</button>`;return`
            <div class="ai-synergy-modal" role="dialog" aria-modal="true" aria-labelledby="ai-synergy-modal-title" tabindex="-1">
                <div class="ai-synergy-modal__backdrop"></div>
                <div class="ai-synergy-modal__panel">
                    <div class="ai-synergy-modal__header">
                        <div class="ai-synergy-modal__header-left">
                            <div class="ai-synergy-modal__title-group">
                                <h2 id="ai-synergy-modal-title" class="ai-synergy-modal__title">\u0418\u0418-\u0421\u0438\u043D\u0435\u0440\u0433\u0438\u044F</h2>
                                <span class="ai-synergy-modal__subtitle">\u041F\u0438\u0442\u0430\u043D\u0438\u0435 + \u0421\u043F\u043E\u0440\u0442</span>
                                ${S?`<span class="ai-synergy-modal__meta">${o(S)}</span>`:""}
                            </div>
                        </div>
                        <div class="flex items-center gap-1.5 flex-wrap justify-end">
                            ${g?'<span class="ai-synergy__confidence ai-synergy__confidence--medium">\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439</span>':""}
                            ${d?`<span class="ai-synergy-modal__score inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">\u0418\u0418</span> ${o(d)}<span class="opacity-60">/10</span></span>`:""}
                            ${wt}
                        </div>
                        <button type="button" class="ai-synergy-modal__close" data-action="close-ai-synergy-modal" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                        </button>
                    </div>

                    <div class="ai-synergy-modal__filters">
                        ${this.aiSynergyFilters({period:a,customStart:s,customEnd:n,todayISO:r,note:this.aiSynergyPeriodNote(a)})}
                    </div>

                    <div class="ai-synergy-modal__body">
                        ${u?`<div class="ai-synergy-modal__block">
                                   <div class="ai-synergy-modal__empty flex flex-col items-center text-center gap-2 py-8 px-4">
                                       <div class="w-12 h-12 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-500 dark:text-purple-300">
                                           <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 3v4M3 5h4M19 17v4m-2-2h4M13 3l1.5 4.5L19 9l-4.5 1.5L13 15l-1.5-4.5L7 9l4.5-1.5L13 3z"/></svg>
                                       </div>
                                       <p class="text-sm font-semibold text-surface-800 dark:text-zinc-100">\u0417\u0430 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434 \u043E\u0442\u0447\u0451\u0442\u0430 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442</p>
                                       <p class="text-xs text-surface-500 dark:text-zinc-400 max-w-[280px]">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u0435 \u0430\u043D\u0430\u043B\u0438\u0437, \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u0440\u0430\u0437\u0431\u043E\u0440 \u043F\u0438\u0442\u0430\u043D\u0438\u044F \u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A \u0437\u0430 \u044D\u0442\u043E\u0442 \u043F\u0435\u0440\u0438\u043E\u0434.</p>
                                   </div>
                               </div>`:`<div class="ai-synergy-report">
                                   ${ht}
                                   ${g?'<div class="ai-synergy-modal__preliminary-note">\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442: \u0437\u0430 \u043D\u0435\u0434\u0435\u043B\u044E \u043D\u0430\u0431\u0440\u0430\u043B\u043E\u0441\u044C \u043C\u0430\u043B\u043E \u0434\u043D\u0435\u0439 \u0441 \u043F\u0438\u0442\u0430\u043D\u0438\u0435\u043C, \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u0432\u044B\u0432\u043E\u0434\u044B \u043E\u0441\u0442\u043E\u0440\u043E\u0436\u043D\u044B\u0435 \u0438 \u043E\u0446\u0435\u043D\u043A\u0430 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0430.</div>':""}
                                   ${ft}
                                   ${B}
                                   ${pt}
                                   ${_t}
                               </div>`}
                    </div>

                    <div class="ai-synergy-modal__footer">
                        <button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--secondary" data-action="close-ai-synergy-modal">
                            \u0417\u0430\u043A\u0440\u044B\u0442\u044C
                        </button>
                        ${dt}
                    </div>
                </div>
            </div>
        `}};var Dt={loadingSpinner(t="h-8 w-8"){return`<div class="flex items-center justify-center"><div class="animate-spin rounded-full ${t} border-2 border-primary-600 dark:border-zinc-200 border-t-transparent"></div></div>`},deferredLoading(t,e=180){if(!t)return()=>{};let a=!1,s=null,n=null,r=null,i=()=>{a||(a=!0,s!==null&&clearTimeout(s),n?.disconnect(),r?.disconnect())};n=new MutationObserver(i),n.observe(t,{childList:!0});let l=()=>{a||(s=setTimeout(()=>{a||(i(),t.innerHTML=Dt.loadingSpinner())},e))},u=document.getElementById("app-splash");return u?(r=new MutationObserver(()=>{u.isConnected||(r.disconnect(),r=null,l())}),r.observe(u.parentNode||document.body,{childList:!0})):l(),i},errorState(t="\u0427\u0442\u043E-\u0442\u043E \u043F\u043E\u0448\u043B\u043E \u043D\u0435 \u0442\u0430\u043A",e=null){return`<div class="p-8 text-center text-red-500">${o(t)}</div>`},emptyState(t="\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445",e=null,a=null){return`<div class="p-8 text-center text-surface-500 dark:text-surface-400">${o(t)}</div>`}};Object.assign(Dt,Ct,jt,Pt,Ht,It);var $t="mylofi:new_year_enabled";var ce="248, 250, 252",de="100, 116, 139";function Et(t){return t==null||t===""?null:t==="1"||t==="true"}var Ie=`
    <div class="ny-garland" aria-hidden="true">
        <svg class="ny-garland__wire" viewBox="0 0 400 24" preserveAspectRatio="none" focusable="false">
            <path d="M0 2 Q25 24 50 2 Q75 24 100 2 Q125 24 150 2 Q175 24 200 2 Q225 24 250 2 Q275 24 300 2 Q325 24 350 2 Q375 24 400 2"
                  fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <span class="ny-bulb ny-bulb--1" style="left: 6.25%; --ny-i: 0"></span>
        <span class="ny-bulb ny-bulb--2" style="left: 18.75%; --ny-i: 1"></span>
        <span class="ny-bulb ny-bulb--3" style="left: 31.25%; --ny-i: 2"></span>
        <span class="ny-bulb ny-bulb--4" style="left: 43.75%; --ny-i: 3"></span>
        <span class="ny-bulb ny-bulb--5" style="left: 56.25%; --ny-i: 4"></span>
        <span class="ny-bulb ny-bulb--6" style="left: 68.75%; --ny-i: 5"></span>
        <span class="ny-bulb ny-bulb--2" style="left: 81.25%; --ny-i: 6"></span>
        <span class="ny-bulb ny-bulb--1" style="left: 93.75%; --ny-i: 7"></span>
    </div>
`,De=`
    <div class="ny-santa-hat" aria-hidden="true">
        <svg viewBox="0 0 124 102" fill="none" focusable="false">
            <defs>
                <linearGradient id="ny-hat-red" x1="28" y1="66" x2="92" y2="8" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#9f1239"/>
                    <stop offset="0.45" stop-color="#dc2626"/>
                    <stop offset="0.8" stop-color="#e11d48"/>
                    <stop offset="1" stop-color="#fb7185"/>
                </linearGradient>
                <linearGradient id="ny-hat-fur" x1="22" y1="38" x2="88" y2="76" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#ffffff"/>
                    <stop offset="0.6" stop-color="#fffaf2"/>
                    <stop offset="1" stop-color="#ece7df"/>
                </linearGradient>
            </defs>

            <!-- red crown and drooping tail -->
            <path d="M24 52C22 37 30 18 48 8C62 0 78 4 88 18C95 28 99 40 104 52C108 60 113 67 113 74C112 81 105 84 98 80C90 76 84 66 78 58C70 48 60 43 51 46C42 49 34 54 24 52Z"
                  fill="url(#ny-hat-red)" stroke="#881337" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M37 17C47 8 61 7 73 14" stroke="#fecdd3" stroke-width="2.2" stroke-linecap="round" opacity="0.38"/>
            <path d="M69 21C79 27 87 38 92 50" stroke="#7f1d1d" stroke-width="2" stroke-linecap="round" opacity="0.38"/>
            <path d="M95 56C100 62 104 68 107 74" stroke="#7f1d1d" stroke-width="2" stroke-linecap="round" opacity="0.42"/>
            <path d="M84 40C88 47 91 53 95 58" stroke="#7f1d1d" stroke-width="1.5" stroke-linecap="round" opacity="0.28"/>

            <!-- fur pompom at the end of the tail -->
            <g fill="url(#ny-hat-fur)" stroke="#e7e5e4" stroke-width="1">
                <circle cx="110" cy="77" r="11"/>
                <circle cx="101" cy="70" r="4.5"/>
                <circle cx="108" cy="66" r="4.2"/>
                <circle cx="117" cy="69" r="4.4"/>
                <circle cx="120" cy="78" r="4.2"/>
                <circle cx="116" cy="86" r="4.5"/>
                <circle cx="106" cy="86" r="4.3"/>
                <circle cx="100" cy="80" r="4.2"/>
            </g>
            <path d="M105 72C108 71 111 72 113 74M104 81C107 83 111 83 114 82" stroke="#e7e5e4" stroke-width="1.1" stroke-linecap="round" opacity="0.8"/>

            <!-- fluffy fur cuff across the hairline -->
            <g fill="url(#ny-hat-fur)" stroke="#e7e5e4" stroke-width="1">
                <path d="M15 54C17 46 29 41 44 41C60 40 76 43 87 49C93 52 96 57 94 63C91 69 79 72 65 72C48 72 31 69 21 64C16 61 14 58 15 54Z"/>
                <circle cx="21" cy="47" r="6.8"/>
                <circle cx="33" cy="42" r="7.8"/>
                <circle cx="46" cy="40" r="8.2"/>
                <circle cx="60" cy="40.5" r="7.8"/>
                <circle cx="73" cy="43" r="7.8"/>
                <circle cx="85" cy="48" r="7.2"/>
                <circle cx="92" cy="55" r="5.8"/>
                <circle cx="20" cy="62" r="6.8"/>
                <circle cx="31" cy="67" r="7.4"/>
                <circle cx="44" cy="70" r="7.8"/>
                <circle cx="58" cy="71" r="7.8"/>
                <circle cx="72" cy="70" r="7.6"/>
                <circle cx="83" cy="66" r="7.2"/>
                <circle cx="91" cy="61" r="5.8"/>
            </g>
            <path d="M29 52C31 50 34 50 36 52M43 48C46 46 49 46 52 48M59 49C62 47 65 47 68 49M75 51C78 50 80 51 82 53"
                  stroke="#d6d0c6" stroke-width="1.2" stroke-linecap="round" opacity="0.75"/>
            <path d="M35 62C38 64 42 64 45 62M54 65C57 67 61 67 64 65M73 64C76 65 79 64 81 62"
                  stroke="#d6d0c6" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>
        </svg>
    </div>
`,Ee={STORAGE_KEY:$t,enabled:!1,_initialized:!1,_applied:null,_refreshPromise:null,_lastRefreshAt:0,_canvas:null,_ctx:null,_flakes:[],_raf:0,_width:0,_height:0,_dpr:1,_time:0,_lastFrame:0,_resizeHandler:null,_visibilityHandler:null,_storageHandler:null,_mediaHandler:null,_motionQuery:null,_readCache(){try{return Et(localStorage.getItem($t))}catch{return null}},_writeCache(t){try{localStorage.setItem($t,t?"1":"0")}catch{}},_reducedMotion(){return typeof window>"u"||!window.matchMedia?!1:window.matchMedia("(prefers-reduced-motion: reduce)").matches},init(){if(this._initialized)return this.refresh();this._initialized=!0;let t=this._readCache();return t!==null&&this.setEnabled(t),this._bindGlobalListeners(),this.refresh()},_bindGlobalListeners(){typeof document>"u"||typeof window>"u"||(this._visibilityHandler=()=>{document.hidden||this.refresh()},document.addEventListener("visibilitychange",this._visibilityHandler),this._storageHandler=t=>{if(t.key!==$t)return;let e=Et(t.newValue);e!==null&&this.setEnabled(e)},window.addEventListener("storage",this._storageHandler),window.matchMedia&&(this._motionQuery=window.matchMedia("(prefers-reduced-motion: reduce)"),this._mediaHandler=()=>{this.enabled&&(this._reducedMotion()?this._stopSnow():this._startSnow())},this._motionQuery.addEventListener?this._motionQuery.addEventListener("change",this._mediaHandler):this._motionQuery.addListener&&this._motionQuery.addListener(this._mediaHandler)))},refresh(){if(this._refreshPromise)return this._refreshPromise;let t=Date.now();return t-this._lastRefreshAt<3e4?Promise.resolve(null):(this._lastRefreshAt=t,this._refreshPromise=(async()=>{try{let{API:e}=await import("./chunk-TABSSKI6.js"),a=await e.getFresh("/features");if(a&&typeof a.new_year_enabled=="boolean")return this._writeCache(a.new_year_enabled),this.setEnabled(a.new_year_enabled),a}catch(e){console.warn("[NewYear] Feature flag load failed:",e?.message||e),this._readCache()===null&&this.setEnabled(!0)}finally{this._refreshPromise=null}return null})(),this._refreshPromise)},setEnabled(t,{persist:e=!1}={}){let a=!!t;return e&&this._writeCache(a),this.enabled=a,typeof document>"u"||(document.documentElement.classList.toggle("ny-enabled",a),a?this._startSnow():this._stopSnow(),this._applied!==a&&(this._applied=a,document.dispatchEvent(new CustomEvent("mylofi:newyear-change",{detail:{enabled:a}})))),a},_startSnow(){if(typeof document>"u"||!document.body)return;if(this._reducedMotion()){this._stopSnow();return}if(this._canvas)return;let t=document.createElement("canvas");if(t.id="ny-snow",t.setAttribute("aria-hidden","true"),document.body.appendChild(t),this._canvas=t,this._ctx=t.getContext("2d"),!this._ctx){this._stopSnow();return}this._resizeHandler=()=>this._resize(),window.addEventListener("resize",this._resizeHandler,{passive:!0}),this._resize(),this._lastFrame=0,this._raf=requestAnimationFrame(e=>this._tick(e))},_stopSnow(){this._raf&&(cancelAnimationFrame(this._raf),this._raf=0),this._resizeHandler&&typeof window<"u"&&(window.removeEventListener("resize",this._resizeHandler),this._resizeHandler=null),this._canvas?.remove(),this._canvas=null,this._ctx=null,this._flakes=[],this._lastFrame=0,this._time=0},_resize(){if(!this._canvas||typeof window>"u")return;let t=Math.max(1,window.innerWidth||document.documentElement.clientWidth||1),e=Math.max(1,window.innerHeight||document.documentElement.clientHeight||1),a=Math.min(window.devicePixelRatio||1,2);this._width=t,this._height=e,this._dpr=a,this._canvas.width=Math.round(t*a),this._canvas.height=Math.round(e*a),this._canvas.style.width=`${t}px`,this._canvas.style.height=`${e}px`,this._ctx?.setTransform(a,0,0,a,0,0),this._seedFlakes()},_seedFlakes(){let t=this._width*this._height,e=Math.max(22,Math.min(64,Math.round(t/15e3)));this._flakes=Array.from({length:e},()=>this._makeFlake(!0))},_makeFlake(t){let e=.55+Math.random()*.85;return{x:Math.random()*this._width,y:t?Math.random()*this._height:-6,radius:(.8+Math.random()*1.7)*e,depth:e,vy:(16+Math.random()*32)*e,swayAmp:5+Math.random()*13,swaySpeed:.45+Math.random()*.8,phase:Math.random()*Math.PI*2,alpha:.34+Math.random()*.48}},_tick(t){if(!this._canvas||!this._ctx)return;this._lastFrame||(this._lastFrame=t);let e=Math.min(.05,(t-this._lastFrame)/1e3||.016);this._lastFrame=t,this._time+=e,this._drawSnow(e),this._raf=requestAnimationFrame(a=>this._tick(a))},_drawSnow(t){let e=this._ctx,a=this._width,s=this._height;e.clearRect(0,0,a,s);let r=document.documentElement.classList.contains("dark")?ce:de,i=this._time;for(let l of this._flakes)l.y+=l.vy*t,l.x+=Math.sin(i*l.swaySpeed+l.phase)*l.swayAmp*t,l.y>s+5&&(l.y=-5,l.x=Math.random()*a),l.x<-6?l.x=a+6:l.x>a+6&&(l.x=-6),e.beginPath(),e.arc(l.x,l.y,l.radius,0,Math.PI*2),e.fillStyle=`rgba(${r}, ${l.alpha})`,e.fill(),l.radius>2&&(e.beginPath(),e.arc(l.x,l.y,l.radius*1.8,0,Math.PI*2),e.fillStyle=`rgba(${r}, ${l.alpha*.16})`,e.fill())},destroy(){this._stopSnow(),typeof document<"u"&&(this._visibilityHandler&&(document.removeEventListener("visibilitychange",this._visibilityHandler),this._visibilityHandler=null),document.documentElement.classList.remove("ny-enabled")),typeof window<"u"&&this._storageHandler&&(window.removeEventListener("storage",this._storageHandler),this._storageHandler=null),this._motionQuery&&this._mediaHandler&&(this._motionQuery.removeEventListener?this._motionQuery.removeEventListener("change",this._mediaHandler):this._motionQuery.removeListener&&this._motionQuery.removeListener(this._mediaHandler)),this._motionQuery=null,this._mediaHandler=null,this._initialized=!1,this._applied=null,this.enabled=!1}};export{o as a,Nt as b,zt as c,ke as d,Dt as e,Ie as f,De as g,Ee as h};
