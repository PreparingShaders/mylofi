import{a as n,e as g,h as Z}from"./chunk-JJVD5GRS.js";import{j as u}from"./chunk-ERUCRJ3A.js";var h=(a,t="0 0 24 24")=>`
    <svg fill="none" stroke="currentColor" viewBox="${t}" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${a}</svg>
`,l={back:h('<path d="M15 19l-7-7 7-7"/>'),refresh:h('<path d="M20 11a8 8 0 10-2.7 6"/><path d="M20 4v7h-7"/>'),search:h('<path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>'),close:h('<path d="M6 18L18 6M6 6l12 12"/>'),users:h('<path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/>'),workout:h('<path d="M4.2 9.6v4.8M7.6 6.7v10.6M16.4 6.7v10.6M19.8 9.6v4.8M7.6 12h8.8"/>'),meal:h('<path d="M7 3v7a2 2 0 002 2h0V3M9 3v18M17 3c-2 0-3 2-3 5s1 4 3 4h0V3z"/>'),ai:h('<path d="M12 3l1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1L6.5 8.5l4.1-1.4L12 3z"/><path d="M5 14l.8 2.2L8 17l-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14z"/><path d="M19 14l.6 1.9L21 16.5l-1.4.6L19 19l-.6-1.9-1.4-.6 1.4-.6L19 14z"/>'),shield:h('<path d="M12 3l7 3v5c0 4.5-2.9 8.6-7 10-4.1-1.4-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>'),feedback:h('<path d="M21 12c0 4.4-4 8-9 8a9.9 9.9 0 01-4.3-1L3 20l1.4-3.7A7.7 7.7 0 013 12c0-4.4 4-8 9-8s9 3.6 9 8z"/>'),chart:h('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),clock:h('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),alert:h('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/>'),chevron:h('<path d="M9 5l7 7-7 7"/>'),image:h('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>'),check:h('<path d="M5 13l4 4L19 7"/>'),rotate:h('<path d="M4 4v5h.6M20 20v-5h-.6"/><path d="M20 9A8 8 0 006 5.3L4 9M4 15a8 8 0 0014 3.7l2-3.7"/>'),plus:h('<path d="M12 5v14M5 12h14"/>'),bolt:h('<path d="M13 2L4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5z"/>'),timer:h('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.6 1.6M9 2h6"/>'),bug:h('<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M8 10H4M8 14H4M8 18l-3 2M16 10h4M16 14h4M16 18l3 2M9 6L7 4M15 6l2-2M12 10v6"/>'),server:h('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h5M11 16.5h5"/>'),globe:h('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>'),copy:h('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h8"/>'),trash:h('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),chevronDown:h('<path d="M6 9l6 6 6-6"/>'),cpu:h('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2M10 10h4v4h-4z"/>'),activity:h('<path d="M3 12h4l2.5-7 4 14L16 12h5"/>'),filter:h('<path d="M4 5h16l-6 7v6l-4 2v-8L4 5z"/>'),layers:h('<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17.5l9 5 9-5"/>')};function R(a=[],{className:t="admin-spark"}={}){let e=a.map(i=>Number(i)||0),s=Math.max(...e,1);return e.length?`
        <div class="${t}" aria-hidden="true">
            ${e.map((i,r)=>{let d=Math.max(2,Math.round(i/s*26));return`<span class="${r===e.length-1?"is-last":""}" style="height:${d}px"></span>`}).join("")}
        </div>
    `:`<div class="${t}"><span style="height:2px;opacity:.25"></span></div>`}function aa(a=[],t=[]){let e=a.map(i=>Number(i)||0),s=Math.max(...e,0);return!e.length||s===0?'<div class="admin-chart__empty">\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434</div>':`
        <div class="admin-chart" role="img" aria-label="\u0414\u0438\u043D\u0430\u043C\u0438\u043A\u0430 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434">
            ${e.map((i,r)=>{let d=Math.max(2,Math.round(i/s*80)),c=`${t[r]||""}: ${i}`;return`<span class="admin-chart__bar ${r===e.length-1?"is-last":""}"
                              style="height:${d}px" title="${c}"></span>`}).join("")}
        </div>
    `}var m=a=>Number(a||0).toLocaleString("ru-RU"),_=a=>`${Number(a||0).toLocaleString("ru-RU",{maximumFractionDigits:1})}%`;function F(a,t){let e=Math.abs(Number(a)||0),s=e%10,i=e%100;return s===1&&i!==11?t[0]:s>=2&&s<=4&&(i<12||i>14)?t[1]:t[2]}var ta=a=>`${m(a)} ${F(a,["\u0432\u044B\u0437\u043E\u0432","\u0432\u044B\u0437\u043E\u0432\u0430","\u0432\u044B\u0437\u043E\u0432\u043E\u0432"])}`,j=a=>`${m(a)} ${F(a,["\u043F\u043E\u043F\u044B\u0442\u043A\u0430","\u043F\u043E\u043F\u044B\u0442\u043A\u0438","\u043F\u043E\u043F\u044B\u0442\u043E\u043A"])}`;var P=a=>a?new Date(a).toLocaleString("ru-RU"):"\u2014",ea=a=>a?new Date(a).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit",second:"2-digit"}):"\u2014",sa=a=>{if(!a)return"\u2014";let t=new Date(a),e=new Date,s=t.toDateString()===e.toDateString(),i=t.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});return s?`\u0421\u0435\u0433\u043E\u0434\u043D\u044F, ${i}`:`${t.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})}, ${i}`},ia=a=>{if(!a)return"\u2014";let t=new Date(a),e=Date.now()-t.getTime();if(Number.isNaN(e))return"\u2014";if(e<6e4)return"\u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u043E";let s=Math.floor(e/6e4);if(s<60)return`${s} \u043C\u0438\u043D \u043D\u0430\u0437\u0430\u0434`;let i=Math.floor(s/60);if(i<24)return`${i} \u0447 \u043D\u0430\u0437\u0430\u0434`;let r=Math.floor(i/24);return r===1?"\u0432\u0447\u0435\u0440\u0430":r<7?`${r} \u0434\u043D \u043D\u0430\u0437\u0430\u0434`:t.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})};function y(a){let t=Number(a);if(!Number.isFinite(t)||t<=0)return"\u2014";if(t<1e3)return`${Math.round(t)} \u043C\u0441`;let e=t/1e3;if(e<60)return`${e.toLocaleString("ru-RU",{maximumFractionDigits:1})} \u0441`;let s=Math.floor(e/60),i=Math.round(e%60);return`${s} \u043C\u0438\u043D ${i} \u0441`}function ra(a){let t=Number(a);return!Number.isFinite(t)||t<=0?"\u2014":y(t*1e3)}var K=a=>a?new Date(a).toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}):"";var Da={meal:"\u0415\u0434\u0430 \u043F\u043E \u0444\u043E\u0442\u043E",meal_clarification:"\u0423\u0442\u043E\u0447\u043D\u044F\u044E\u0449\u0438\u0439 \u0432\u043E\u043F\u0440\u043E\u0441",habit_insight:"\u0418\u043D\u0441\u0430\u0439\u0442 \u043F\u043E \u043F\u0440\u0438\u0432\u044B\u0447\u043A\u0430\u043C",daily_summary:"\u0418\u0442\u043E\u0433 \u0434\u043D\u044F",synergy:"\u0421\u0438\u043D\u0435\u0440\u0433\u0438\u044F",workout_preview:"\u041F\u043B\u0430\u043D \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",workout_summary:"\u0420\u0430\u0437\u0431\u043E\u0440 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",workout_program:"\u041F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u0430 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A",other:"\u0414\u0440\u0443\u0433\u043E\u0435"},na={meal:"\u0420\u0430\u0441\u043F\u043E\u0437\u043D\u0430\u0432\u0430\u043D\u0438\u0435 \u0444\u043E\u0442\u043E \u043F\u0440\u0438\u0451\u043C\u0430 \u043F\u0438\u0449\u0438",meal_clarification:"\u0422\u0435\u043A\u0441\u0442\u043E\u0432\u044B\u0439 \u0432\u043E\u043F\u0440\u043E\u0441 \u043E \u0441\u043A\u0440\u044B\u0442\u043E\u043C \u043D\u0443\u0442\u0440\u0438\u0435\u043D\u0442\u0435",habit_insight:"\u0422\u0435\u043A\u0441\u0442 \u0438\u043D\u0441\u0430\u0439\u0442\u0430 \u043F\u043E \u043F\u0440\u0438\u0432\u044B\u0447\u043A\u0430\u043C \u043F\u0438\u0442\u0430\u043D\u0438\u044F",daily_summary:"\u0422\u0435\u043A\u0441\u0442\u043E\u0432\u044B\u0439 \u043E\u0442\u0447\u0451\u0442 \u043F\u043E \u0434\u043D\u044E",synergy:"\u0420\u0430\u0437\u0431\u043E\u0440 \u043F\u0435\u0440\u0438\u043E\u0434\u0430 \u043F\u0438\u0442\u0430\u043D\u0438\u044F \u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A",workout_preview:"AI-\u043F\u043B\u0430\u043D \u043F\u0435\u0440\u0435\u0434 \u043D\u0430\u0447\u0430\u043B\u043E\u043C \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",workout_summary:"\u041E\u0446\u0435\u043D\u043A\u0430 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u043E\u0439 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",workout_program:"\u0413\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F \u043F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u044B \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A",other:"\u041F\u0440\u043E\u0447\u0438\u0435 \u0432\u044B\u0437\u043E\u0432\u044B"},qa={client:"\u041A\u043B\u0438\u0435\u043D\u0442",network:"\u0421\u0435\u0442\u044C",ai:"\u0418\u0418",server:"\u0421\u0435\u0440\u0432\u0435\u0440"},Ua={network:"\u041D\u0435\u0442 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u044F",timeout:"\u0422\u0430\u0439\u043C\u0430\u0443\u0442",http:"HTTP \u043E\u0448\u0438\u0431\u043A\u0430",js:"JS \u043E\u0448\u0438\u0431\u043A\u0430",unhandled_rejection:"Promise rejection",websocket:"WebSocket",other:"\u0414\u0440\u0443\u0433\u043E\u0435",ai_cascade_failed:"\u0412\u0441\u0435 \u043C\u043E\u0434\u0435\u043B\u0438 \u0443\u043F\u0430\u043B\u0438",ai_budget_exhausted:"\u0411\u044E\u0434\u0436\u0435\u0442 \u0418\u0418 \u0438\u0441\u0447\u0435\u0440\u043F\u0430\u043D",ai_misconfigured:"\u0418\u0418 \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D",meal_analysis_timeout:"\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u0430\u043D\u0430\u043B\u0438\u0437\u0430 \u0435\u0434\u044B",meal_invalid_image:"\u0411\u0438\u0442\u043E\u0435 \u0444\u043E\u0442\u043E",meal_photo_missing:"\u0424\u043E\u0442\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E",meal_analysis_failed:"\u0421\u0431\u043E\u0439 \u0430\u043D\u0430\u043B\u0438\u0437\u0430 \u0435\u0434\u044B",unhandled_exception:"\u0418\u0441\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u0441\u0435\u0440\u0432\u0435\u0440\u0430",background_job_failed:"\u0424\u043E\u043D\u043E\u0432\u0430\u044F \u0437\u0430\u0434\u0430\u0447\u0430"},da=["network","timeout","http","js","unhandled_rejection","websocket","ai_cascade_failed","ai_budget_exhausted","ai_misconfigured","unhandled_exception","background_job_failed","meal_analysis_timeout","meal_invalid_image","meal_photo_missing","meal_analysis_failed","other"],Ra={timeout:"\u0422\u0430\u0439\u043C\u0430\u0443\u0442",http_status:"HTTP \u043E\u0448\u0438\u0431\u043A\u0430",credentials:"\u041A\u043B\u044E\u0447 API",invalid_response:"\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442",network:"\u0421\u0435\u0442\u044C",protocol:"\u041F\u0440\u043E\u0442\u043E\u043A\u043E\u043B",unexpected:"\u0421\u0431\u043E\u0439",cancelled:"\u041E\u0442\u043C\u0435\u043D\u0430",budget_exhausted:"\u0411\u044E\u0434\u0436\u0435\u0442"},N=a=>Da[a]||a||"\u0414\u0440\u0443\u0433\u043E\u0435",V=a=>qa[a]||a||"\u0414\u0440\u0443\u0433\u043E\u0435",L=a=>Ua[a]||a||"unknown",oa=a=>Ra[a]||a||"\u041E\u0448\u0438\u0431\u043A\u0430";var la={async render(a,t){this.app=t,this.container=a,this.state.activeTab="users",this.state.search="",this.state.is_active=null,this.state.is_admin=null,this.state.feedback_search="",this.state.feedback_status=null,this.state.feedback_category=null,this.state.page=1,this.state.feedback_page=1,this.state.analyticsDays=14,this.state.analytics=null,this.state.aiDays=14,this.state.ai=null,this.state.errorsSearch="",this.state.errorsSource="",this.state.errorsKind="",this.state.errorsDays="",this.state.errorsPage=1,this.state.errorsTotal=0,this.state.errorsTotalPages=1,this.state.errorsData=null,this.state.expandedErrors=new Set,this.state.stats=null,this.state.features=null,a.innerHTML=this.renderShell(),await Promise.all([this.loadStats(),this.loadFeatureFlags(),this.loadTabData()])},renderShell(){return`
            <div class="admin-page">
                <header class="admin-header">
                    <div class="admin-header__identity">
                        <button type="button" data-action="admin-back" class="admin-back-btn"
                                aria-label="\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u044C" title="\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u044C">
                            ${l.back}
                        </button>
                        <div class="min-w-0">
                            <p class="admin-eyebrow">\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435</p>
                            <h1 class="admin-title">\u0410\u0434\u043C\u0438\u043D-\u043F\u0430\u043D\u0435\u043B\u044C</h1>
                            <p class="admin-subtitle">\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438, \u0418\u0418, \u043E\u0448\u0438\u0431\u043A\u0438 \u0438 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u043A\u0430</p>
                        </div>
                    </div>
                    <div class="admin-header__actions">
                        <span id="admin-updated" class="admin-updated"></span>
                        <button type="button" data-action="admin-refresh" class="admin-btn admin-btn--ghost admin-refresh-btn"
                                aria-label="\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435" title="\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435">
                            ${l.refresh}
                            <span class="admin-refresh-btn__label">\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C</span>
                        </button>
                    </div>
                </header>

                <div id="admin-stats"></div>
                <div id="admin-feature-flag"></div>

                <nav class="admin-tabs" role="tablist" aria-label="\u0420\u0430\u0437\u0434\u0435\u043B\u044B \u0430\u0434\u043C\u0438\u043D-\u043F\u0430\u043D\u0435\u043B\u0438">
                    <button type="button" data-action="admin-tab" data-tab="users"
                            id="admin-users-tab-label" class="admin-tab" role="tab"
                            aria-selected="true" aria-controls="admin-users-tab">
                        ${l.users}
                        <span>\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</span>
                        <span id="admin-users-count" class="admin-tab__count hidden"></span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="feedback"
                            id="admin-feedback-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-feedback-tab">
                        ${l.feedback}
                        <span>\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F</span>
                        <span id="admin-feedback-count" class="admin-tab__count hidden"></span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="ai"
                            id="admin-ai-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-ai-tab">
                        ${l.ai}
                        <span>\u0418\u0418</span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="errors"
                            id="admin-errors-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-errors-tab">
                        ${l.bug}
                        <span>\u041E\u0448\u0438\u0431\u043A\u0438</span>
                        <span id="admin-errors-count" class="admin-tab__count admin-tab__count--alert hidden"></span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="analytics"
                            id="admin-analytics-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-analytics-tab">
                        ${l.chart}
                        <span>\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430</span>
                    </button>
                </nav>

                <section id="admin-users-tab" class="admin-panel" role="tabpanel" aria-labelledby="admin-users-tab-label">
                    <div class="admin-toolbar">
                        <div class="admin-search">
                            ${l.search}
                            <input type="search" id="admin-search" data-action="admin-search"
                                   placeholder="\u041F\u043E\u0438\u0441\u043A \u043F\u043E email \u0438\u043B\u0438 \u0438\u043C\u0435\u043D\u0438\u2026" autocomplete="off"
                                   aria-label="\u041F\u043E\u0438\u0441\u043A \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439">
                            <button type="button" data-action="admin-search-clear" class="admin-search__clear hidden"
                                    aria-label="\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u043F\u043E\u0438\u0441\u043A">
                                ${l.close}
                            </button>
                        </div>
                        <div class="admin-filter-grid">
                            <select id="admin-filter-active" data-action="admin-filter" data-filter="is_active"
                                    class="admin-select" aria-label="\u0424\u0438\u043B\u044C\u0442\u0440 \u043F\u043E \u0441\u0442\u0430\u0442\u0443\u0441\u0443">
                                <option value="">\u0412\u0441\u0435 \u0441\u0442\u0430\u0442\u0443\u0441\u044B</option>
                                <option value="true">\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0435</option>
                                <option value="false">\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435</option>
                            </select>
                            <select id="admin-filter-admin" data-action="admin-filter" data-filter="is_admin"
                                    class="admin-select" aria-label="\u0424\u0438\u043B\u044C\u0442\u0440 \u043F\u043E \u0440\u043E\u043B\u0438">
                                <option value="">\u0412\u0441\u0435 \u0440\u043E\u043B\u0438</option>
                                <option value="true">\u0410\u0434\u043C\u0438\u043D\u044B</option>
                                <option value="false">\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</option>
                            </select>
                            <button type="button" data-action="admin-reset-filters" class="admin-filter-reset">
                                \u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C
                            </button>
                        </div>
                    </div>

                    <div id="admin-users"></div>
                    <div id="admin-pagination" class="admin-pagination"></div>
                </section>

                <section id="admin-feedback-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-feedback-tab-label">
                    <div class="admin-toolbar">
                        <div class="admin-search">
                            ${l.search}
                            <input type="search" id="admin-feedback-search" data-action="admin-feedback-search"
                                   placeholder="\u041F\u043E\u0438\u0441\u043A \u043F\u043E email \u0438\u043B\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044E\u2026" autocomplete="off"
                                   aria-label="\u041F\u043E\u0438\u0441\u043A \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0439">
                            <button type="button" data-action="admin-feedback-search-clear" class="admin-search__clear hidden"
                                    aria-label="\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u043F\u043E\u0438\u0441\u043A">
                                ${l.close}
                            </button>
                        </div>
                        <div class="admin-filter-grid">
                            <select id="admin-feedback-filter-status" data-action="admin-feedback-filter" data-filter="status"
                                    class="admin-select" aria-label="\u0424\u0438\u043B\u044C\u0442\u0440 \u043F\u043E \u0441\u0442\u0430\u0442\u0443\u0441\u0443 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F">
                                <option value="">\u0412\u0441\u0435 \u0441\u0442\u0430\u0442\u0443\u0441\u044B</option>
                                <option value="new">\u041D\u043E\u0432\u044B\u0435</option>
                                <option value="resolved">\u0420\u0435\u0448\u0451\u043D\u043D\u044B\u0435</option>
                            </select>
                            <select id="admin-feedback-filter-category" data-action="admin-feedback-filter" data-filter="category"
                                    class="admin-select" aria-label="\u0424\u0438\u043B\u044C\u0442\u0440 \u043F\u043E \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F">
                                <option value="">\u0412\u0441\u0435 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438</option>
                                <option value="pro_request">PRO \u0437\u0430\u043F\u0440\u043E\u0441</option>
                                <option value="bug">\u0411\u0430\u0433</option>
                                <option value="question">\u0412\u043E\u043F\u0440\u043E\u0441</option>
                            </select>
                            <button type="button" data-action="admin-feedback-reset-filters" class="admin-filter-reset">
                                \u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C
                            </button>
                        </div>
                    </div>

                    <div id="admin-feedback-list"></div>
                    <div id="admin-feedback-pagination" class="admin-pagination"></div>
                </section>

                <section id="admin-ai-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-ai-tab-label">
                    <div id="admin-ai"></div>
                </section>

                <section id="admin-errors-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-errors-tab-label">
                    <div id="admin-errors-summary"></div>
                    <div class="admin-toolbar">
                        <div class="admin-search">
                            ${l.search}
                            <input type="search" id="admin-errors-search" autocomplete="off"
                                   placeholder="\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0442\u0435\u043A\u0441\u0442\u0443, \u043F\u0443\u0442\u0438 \u0438\u043B\u0438 \u0442\u0438\u043F\u0443\u2026"
                                   aria-label="\u041F\u043E\u0438\u0441\u043A \u043E\u0448\u0438\u0431\u043E\u043A">
                            <button type="button" data-action="admin-errors-search-clear" class="admin-search__clear hidden"
                                    aria-label="\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u043F\u043E\u0438\u0441\u043A">
                                ${l.close}
                            </button>
                        </div>
                        <div class="admin-filter-grid">
                            <select id="admin-errors-filter-source" data-action="admin-errors-filter" data-filter="source"
                                    class="admin-select" aria-label="\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u043E\u0448\u0438\u0431\u043A\u0438">
                                <option value="">\u0412\u0441\u0435 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0438</option>
                                <option value="client">\u041A\u043B\u0438\u0435\u043D\u0442</option>
                                <option value="ai">\u0418\u0418</option>
                                <option value="server">\u0421\u0435\u0440\u0432\u0435\u0440</option>
                                <option value="network">\u0421\u0435\u0442\u044C</option>
                            </select>
                            <select id="admin-errors-filter-kind" data-action="admin-errors-filter" data-filter="kind"
                                    class="admin-select" aria-label="\u0422\u0438\u043F \u043E\u0448\u0438\u0431\u043A\u0438">
                                <option value="">\u0412\u0441\u0435 \u0442\u0438\u043F\u044B</option>
                                ${da.map(a=>`
                                    <option value="${a}">${L(a)}</option>
                                `).join("")}
                            </select>
                            <select id="admin-errors-filter-days" data-action="admin-errors-filter" data-filter="days"
                                    class="admin-select" aria-label="\u041F\u0435\u0440\u0438\u043E\u0434">
                                <option value="">\u0417\u0430 \u0432\u0441\u0451 \u0432\u0440\u0435\u043C\u044F</option>
                                <option value="1">\u0417\u0430 24 \u0447\u0430\u0441\u0430</option>
                                <option value="7">\u0417\u0430 7 \u0434\u043D\u0435\u0439</option>
                                <option value="30">\u0417\u0430 30 \u0434\u043D\u0435\u0439</option>
                            </select>
                            <button type="button" data-action="admin-errors-reset-filters" class="admin-filter-reset">
                                \u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C
                            </button>
                            <button type="button" data-action="admin-clear-errors-old"
                                    class="admin-filter-reset admin-filter-reset--danger"
                                    title="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u0438 \u0441\u0442\u0430\u0440\u0448\u0435 30 \u0434\u043D\u0435\u0439">
                                ${l.trash}
                                <span>\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0441\u0442\u0430\u0440\u044B\u0435</span>
                            </button>
                        </div>
                    </div>
                    <div id="admin-errors-list"></div>
                    <div id="admin-errors-pagination" class="admin-pagination"></div>
                </section>

                <section id="admin-analytics-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-analytics-tab-label">
                    <div id="admin-analytics"></div>
                </section>
            </div>
        `},setUpdatedLabel(){let a=this.container?.querySelector("#admin-updated");if(!a)return;let t=new Date;a.textContent=`\u041E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u043E ${t.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}`},async refreshAll(){let a=this.container?.querySelector('[data-action="admin-refresh"]');a&&(a.disabled=!0,a.classList.add("is-loading"));try{await Promise.all([this.loadStats(),this.loadFeatureFlags(),this.loadTabData()]),this.setUpdatedLabel()}finally{a&&(a.disabled=!1,a.classList.remove("is-loading"))}},updateTabCounts(a=this.state.stats){if(!a||!this.container)return;let t=this.container.querySelector("#admin-users-count"),e=this.container.querySelector("#admin-feedback-count"),s=this.container.querySelector("#admin-errors-count");if(t&&(t.textContent=String(a.total_users??0),t.classList.toggle("hidden",!a.total_users)),e&&(e.textContent=String(a.feedback_unresolved??0),e.classList.toggle("hidden",!a.feedback_unresolved),e.classList.toggle("admin-tab__count--alert",!!a.feedback_unresolved)),s){let i=Number(a.errors_today??0);s.textContent=String(i),s.classList.toggle("hidden",!i)}},renderPagination(){let a=this.container.querySelector("#admin-pagination");if(!a)return;let t=this.state.total,e=this.state.page_size,s=this.state.page,i=Math.ceil(t/e)||1,r=s>1,d=s<i;a.innerHTML=`
            <button type="button" data-action="admin-prev-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430" ${r?"":"disabled"}>
                ${l.back}
            </button>
            <span class="admin-pagination__page">\u0421\u0442\u0440. ${s} \u0438\u0437 ${i}</span>
            <button type="button" data-action="admin-next-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430" ${d?"":"disabled"}>
                ${l.chevron}
            </button>
        `},renderFeedbackPagination(){let a=this.container.querySelector("#admin-feedback-pagination");if(!a)return;let t=this.state.feedback_total,e=this.state.page_size,s=this.state.feedback_page,i=Math.ceil(t/e)||1,r=s>1,d=s<i;a.innerHTML=`
            <button type="button" data-action="admin-feedback-prev-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430" ${r?"":"disabled"}>
                ${l.back}
            </button>
            <span class="admin-pagination__page">\u0421\u0442\u0440. ${s} \u0438\u0437 ${i}</span>
            <button type="button" data-action="admin-feedback-next-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430" ${d?"":"disabled"}>
                ${l.chevron}
            </button>
        `},renderErrorsPagination(){let a=this.container.querySelector("#admin-errors-pagination");if(!a)return;let t=this.state.errorsTotal,e=this.state.page_size,s=this.state.errorsPage,i=Math.max(1,Math.ceil(t/e)),r=s>1,d=s<i;a.innerHTML=`
            <button type="button" data-action="admin-errors-prev-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430" ${r?"":"disabled"}>
                ${l.back}
            </button>
            <span class="admin-pagination__page">\u0421\u0442\u0440. ${s} \u0438\u0437 ${i}</span>
            <button type="button" data-action="admin-errors-next-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430" ${d?"":"disabled"}>
                ${l.chevron}
            </button>
        `}};var ca={buildUsersQuery(){let a=new URLSearchParams;return this.state.search&&a.set("search",this.state.search),this.state.is_active!==null&&a.set("is_active",String(this.state.is_active)),this.state.is_admin!==null&&a.set("is_admin",String(this.state.is_admin)),a.set("page",String(this.state.page)),a.set("page_size",String(this.state.page_size)),a.toString()},buildFeedbackQuery(){let a=new URLSearchParams;return this.state.feedback_search&&a.set("search",this.state.feedback_search),this.state.feedback_status&&a.set("status",this.state.feedback_status),this.state.feedback_category&&a.set("category",this.state.feedback_category),a.set("page",String(this.state.feedback_page)),a.set("page_size",String(this.state.page_size)),a.toString()},syncFilterUI(){let a=this.container.querySelector("#admin-filter-active"),t=this.container.querySelector("#admin-filter-admin"),e=this.container.querySelector("#admin-search");a&&(a.value=this.state.is_active!==null?String(this.state.is_active):""),t&&(t.value=this.state.is_admin!==null?String(this.state.is_admin):""),e&&(e.value=this.state.search);let s=this.container.querySelector("#admin-feedback-filter-status"),i=this.container.querySelector("#admin-feedback-filter-category"),r=this.container.querySelector("#admin-feedback-search");s&&(s.value=this.state.feedback_status||""),i&&(i.value=this.state.feedback_category||""),r&&(r.value=this.state.feedback_search||""),this.syncSearchClearButtons()},syncSearchClearButtons(){let a=this.container.querySelector("#admin-search"),t=this.container.querySelector("#admin-feedback-search"),e=this.container.querySelector("#admin-errors-search"),s=this.container.querySelector('[data-action="admin-search-clear"]'),i=this.container.querySelector('[data-action="admin-feedback-search-clear"]'),r=this.container.querySelector('[data-action="admin-errors-search-clear"]'),d=a?a.value:this.state.search,c=t?t.value:this.state.feedback_search,b=e?e.value:this.state.errorsSearch;s&&s.classList.toggle("hidden",!d),i&&i.classList.toggle("hidden",!c),r&&r.classList.toggle("hidden",!b)},async applySearch(){let a=this.container.querySelector("#admin-search");this.state.search=a?a.value.trim():"",this.state.page=1,await this.loadUsers()},async applyFeedbackSearch(){let a=this.container.querySelector("#admin-feedback-search");this.state.feedback_search=a?a.value.trim():"",this.state.feedback_page=1,await this.loadFeedback()},async applyFilter(a,t){a==="is_active"?this.state.is_active=t===""?null:t==="true":a==="is_admin"&&(this.state.is_admin=t===""?null:t==="true"),this.state.page=1,await this.loadUsers()},async applyFeedbackFilter(a,t){a==="status"?this.state.feedback_status=t===""?null:t:a==="category"&&(this.state.feedback_category=t===""?null:t),this.state.feedback_page=1,await this.loadFeedback()},resetFilters(){this.state.search="",this.state.is_active=null,this.state.is_admin=null,this.state.page=1,this.syncFilterUI(),this.loadUsers()},resetFeedbackFilters(){this.state.feedback_search="",this.state.feedback_status=null,this.state.feedback_category=null,this.state.feedback_page=1,this.syncFilterUI(),this.loadFeedback()},clearUserSearch(){this.state.search="",this.state.page=1,this.syncFilterUI(),this.loadUsers()},clearFeedbackSearch(){this.state.feedback_search="",this.state.feedback_page=1,this.syncFilterUI(),this.loadFeedback()}};var Na=["users","feedback","ai","errors","analytics"],ma={async loadTabData(){this.state.activeTab==="users"?await this.loadUsers():this.state.activeTab==="feedback"?await this.loadFeedback():this.state.activeTab==="ai"?await this.loadAi():this.state.activeTab==="errors"?await this.loadErrors():this.state.activeTab==="analytics"&&await this.loadAnalytics()},async switchTab(a){if(!Na.includes(a)||a===this.state.activeTab)return;this.state.activeTab=a;let t={users:this.container.querySelector("#admin-users-tab"),feedback:this.container.querySelector("#admin-feedback-tab"),ai:this.container.querySelector("#admin-ai-tab"),errors:this.container.querySelector("#admin-errors-tab"),analytics:this.container.querySelector("#admin-analytics-tab")};if(Object.entries(t).forEach(([e,s])=>{s&&s.classList.toggle("hidden",e!==a)}),this.container.querySelectorAll('[data-action="admin-tab"]').forEach(e=>{e.setAttribute("aria-selected",String(e.dataset.tab===a))}),a==="users"){let e=this.container.querySelector("#admin-users"),s=this.container.querySelector("#admin-pagination");e&&(e.innerHTML=""),s&&(s.innerHTML=""),await this.loadUsers()}else if(a==="feedback"){let e=this.container.querySelector("#admin-feedback-list"),s=this.container.querySelector("#admin-feedback-pagination");e&&(e.innerHTML=""),s&&(s.innerHTML=""),await this.loadFeedback()}else if(a==="ai")await this.loadAi();else if(a==="errors"){let e=this.container.querySelector("#admin-errors-list");e&&(e.innerHTML=""),await this.loadErrors()}else await this.loadAnalytics()},prevPage(){this.state.page>1&&(this.state.page-=1,this.loadUsers())},nextPage(){this.state.page<this.state.total_pages&&(this.state.page+=1,this.loadUsers())},prevFeedbackPage(){this.state.feedback_page>1&&(this.state.feedback_page-=1,this.loadFeedback())},nextFeedbackPage(){this.state.feedback_page<this.state.feedback_total_pages&&(this.state.feedback_page+=1,this.loadFeedback())},prevErrorsPage(){this.state.errorsPage>1&&(this.state.errorsPage-=1,this.loadErrors())},nextErrorsPage(){this.state.errorsPage<this.state.errorsTotalPages&&(this.state.errorsPage+=1,this.loadErrors())}};var Oa=()=>`
    <div class="admin-stats-skeleton" aria-hidden="true">
        <div class="admin-stat-grid">
            ${[0,1,2,3].map(()=>`
                <div class="admin-stat admin-stat--skeleton">
                    <div class="admin-stat__top">
                        <span class="admin-skeleton" style="width:60%;height:10px"></span>
                        <span class="admin-skeleton" style="width:28px;height:28px;border-radius:9px"></span>
                    </div>
                    <span class="admin-skeleton" style="width:48%;height:26px;margin-top:5px"></span>
                    <span class="admin-skeleton" style="width:75%;height:10px;margin-top:4px"></span>
                    <span class="admin-skeleton" style="width:100%;height:26px;margin-top:auto"></span>
                </div>
            `).join("")}
        </div>
        <div class="admin-insight-grid">
            ${[0,1,2,3,4,5].map(()=>`
                <div class="admin-insight"><span class="admin-skeleton" style="width:100%;height:14px"></span></div>
            `).join("")}
        </div>
    </div>
`,pa={async loadStats(){let a=this.container?.querySelector("#admin-stats");if(a){this.state.stats||(a.innerHTML=Oa());try{let t=await u.get("/admin/stats",this.app.state.tokens.access);this.state.stats=t,this.updateTabCounts(t),this.setUpdatedLabel(),a.innerHTML=this.renderStats(t)}catch(t){console.error("[Admin] Stats load error:",t),a.innerHTML=g.errorState("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0443")}}},renderStats(a){let t=Array.isArray(a.series)?a.series:[],e=t.map($=>$.new_users),s=t.map($=>$.completed_workouts),i=t.map($=>$.meals),r=Number(a.ai_success_rate||0),d=r<80&&r>0,c=Number(a.feedback_unresolved||0),b=Number(a.errors_today||0),p=Number(a.meal_avg_wait_seconds||0),v=a.meal_top_model||null,w=v||p>0?ra(p):"\u2014",x=({label:$,value:B,meta:U,icon:Fa,tone:X="",spark:Pa="",foot:Ca=""})=>`
            <article class="admin-stat ${X?`admin-stat--${X}`:""}">
                <div class="admin-stat__top">
                    <p class="admin-stat__label">${$}</p>
                    <span class="admin-stat__icon">${Fa}</span>
                </div>
                <p class="admin-stat__value">${B}</p>
                <p class="admin-stat__meta">${U}</p>
                ${Ca||Pa}
            </article>
        `,H=Math.max(0,Math.min(100,Number(a.premium_conversion||0))),Ia=`
            <div class="admin-stat__bar" title="\u0414\u043E\u043B\u044F PRO: ${_(a.premium_conversion)}">
                <span style="width:${H}%"></span>
            </div>
        `,T=($,B,U="")=>`
            <div class="admin-insight ${U?`admin-insight--${U}`:""}">
                <span class="admin-insight__label">${$}</span>
                <span class="admin-insight__value">${B}</span>
            </div>
        `;return`
            <div class="admin-stats-skeleton">
                <div class="admin-stat-grid">
                    ${x({label:"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438",value:m(a.total_users),meta:`\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0445: <strong>${m(a.active_users)}</strong> \xB7 +${m(a.new_users_7d)} \u0437\u0430 7 \u0434\u043D\u0435\u0439`,icon:l.users,spark:R(e)})}
                    ${x({label:"PRO",value:m(a.premium_users),meta:`${_(a.premium_conversion)} \u043A\u043E\u043D\u0432\u0435\u0440\u0441\u0438\u044F \xB7 ${m(a.premium_expiring_7d)} \u0438\u0441\u0442\u0435\u043A\u0430\u044E\u0442 \u0437\u0430 7 \u0434\u043D\u0435\u0439`,icon:l.shield,tone:a.premium_expiring_7d>0?"warning":"amber",foot:Ia})}
                    ${x({label:"\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",value:m(a.completed_workouts),meta:`\u0417\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043E \u0432\u0441\u0435\u0433\u043E \xB7 <strong>${m(a.completed_workouts_7d)}</strong> \u0437\u0430 7 \u0434\u043D\u0435\u0439 \xB7 ${m(a.active_workouts)} \u0438\u0434\u0443\u0442 \u0441\u0435\u0439\u0447\u0430\u0441`,icon:l.workout,spark:R(s)})}
                    ${x({label:"\u041F\u0438\u0442\u0430\u043D\u0438\u0435",value:m(a.total_meals),meta:`\u041F\u0440\u0438\u0451\u043C\u043E\u0432 \u043F\u0438\u0449\u0438 \xB7 <strong>${m(a.meals_7d)}</strong> \u0437\u0430 7 \u0434\u043D\u0435\u0439 \xB7 ${m(a.meals_today)} \u0441\u0435\u0433\u043E\u0434\u043D\u044F`,icon:l.meal,spark:R(i)})}
                </div>

                <div class="admin-insight-grid">
                    ${T("\u041D\u043E\u0432\u044B\u0435 \u0441\u0435\u0433\u043E\u0434\u043D\u044F",`+${m(a.new_users_today)}`)}
                    ${T("\u0410\u043A\u0442\u0438\u0432\u043D\u044B \u0441\u0435\u0433\u043E\u0434\u043D\u044F",m(a.active_users_today))}
                    ${T("\u0423\u0441\u043F\u0435\u0448\u043D\u043E\u0441\u0442\u044C \u0418\u0418",_(r),d?"danger":r>0?"good":"")}
                    ${T("\u041E\u0436\u0438\u0434\u0430\u043D\u0438\u0435 \u0435\u0434\u044B",w)}
                    ${T("\u041E\u0448\u0438\u0431\u043A\u0438 \u0441\u0435\u0433\u043E\u0434\u043D\u044F",m(b),b>0?"danger":"")}
                    ${T("\u0411\u0435\u0437 \u043E\u0442\u0432\u0435\u0442\u0430",m(c),c>0?"warning":"")}
                </div>

                <section class="admin-ai-spotlight" aria-label="\u0421\u0432\u043E\u0434\u043A\u0430 \u043F\u043E \u0418\u0418 \u0437\u0430 7 \u0434\u043D\u0435\u0439">
                    <span class="admin-ai-spotlight__icon" aria-hidden="true">${l.ai}</span>
                    <div class="admin-ai-spotlight__body">
                        <p class="admin-ai-spotlight__eyebrow">\u0418\u0418 \u0437\u0430 7 \u0434\u043D\u0435\u0439</p>
                        ${v?`
                            <p class="admin-ai-spotlight__title">
                                \u0415\u0434\u0443 \u0447\u0430\u0449\u0435 \u0432\u0441\u0435\u0433\u043E \u0430\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u0442 <code class="admin-model-chip">${n(v)}</code>
                            </p>
                            <p class="admin-ai-spotlight__meta">
                                \u0421\u0440\u0435\u0434\u043D\u0435\u0435 \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u0430: <strong>${n(w)}</strong>
                                \xB7 \u0443\u0441\u043F\u0435\u0448\u043D\u044B\u0445 \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u0418\u0418: <strong>${_(r)}</strong>
                                \xB7 \u0432\u044B\u0437\u043E\u0432\u043E\u0432 \u0441\u0435\u0433\u043E\u0434\u043D\u044F: <strong>${m(a.ai_calls_today)}</strong>
                            </p>
                        `:p>0?`
                            <p class="admin-ai-spotlight__title">\u041F\u043E\u043A\u0430 \u043D\u0438 \u043E\u0434\u043D\u0430 \u043C\u043E\u0434\u0435\u043B\u044C \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B\u0430 \u043D\u0430 \u0430\u043D\u0430\u043B\u0438\u0437 \u0435\u0434\u044B</p>
                            <p class="admin-ai-spotlight__meta">
                                \u0421\u0440\u0435\u0434\u043D\u0435\u0435 \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u0430: <strong>${n(w)}</strong>
                                \xB7 \u0443\u0441\u043F\u0435\u0448\u043D\u044B\u0445 \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u0418\u0418: <strong>${_(r)}</strong>
                                \xB7 \u043E\u0448\u0438\u0431\u043E\u043A \u0441\u0435\u0433\u043E\u0434\u043D\u044F: <strong>${m(b)}</strong>
                            </p>
                        `:`
                            <p class="admin-ai-spotlight__title">\u0410\u043D\u0430\u043B\u0438\u0437 \u0435\u0434\u044B \u0435\u0449\u0451 \u043D\u0435 \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u043B\u0441\u044F</p>
                            <p class="admin-ai-spotlight__meta">
                                \u041A\u0430\u043A \u0442\u043E\u043B\u044C\u043A\u043E \u043C\u043E\u0434\u0435\u043B\u044C \u043E\u0442\u0432\u0435\u0442\u0438\u0442 \u043D\u0430 \u043F\u0435\u0440\u0432\u044B\u0439 \u043F\u0440\u0438\u0451\u043C \u043F\u0438\u0449\u0438, \u0437\u0434\u0435\u0441\u044C \u043F\u043E\u044F\u0432\u0438\u0442\u0441\u044F \u0435\u0451 \u0438\u043C\u044F \u0438 \u0441\u0440\u0435\u0434\u043D\u0435\u0435 \u0432\u0440\u0435\u043C\u044F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F.
                                \xB7 \u0443\u0441\u043F\u0435\u0448\u043D\u044B\u0445 \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u0418\u0418: <strong>${_(r)}</strong>
                            </p>
                        `}
                    </div>
                    <button type="button" data-action="admin-open-ai" class="admin-btn admin-btn--soft admin-ai-spotlight__btn">
                        ${l.chart}
                        <span>\u0412\u0441\u0435 \u043C\u0435\u0442\u0440\u0438\u043A\u0438</span>
                    </button>
                </section>
            </div>
        `}};var f=a=>Number(a||0).toLocaleString("ru-RU"),ha=a=>`${Number(a||0).toLocaleString("ru-RU",{maximumFractionDigits:1})}%`,Ha=a=>a?new Date(a).toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}):"",Ba={pro_request:"PRO \u0437\u0430\u043F\u0440\u043E\u0441",bug:"\u0411\u0430\u0433",question:"\u0412\u043E\u043F\u0440\u043E\u0441"},ja={new:"\u041D\u043E\u0432\u044B\u0435",resolved:"\u0420\u0435\u0448\u0451\u043D\u043D\u044B\u0435"},Ka=()=>`
    <div class="admin-analytics" aria-hidden="true">
        <div class="admin-card"><div class="admin-skeleton" style="width:40%;height:14px"></div></div>
        <div class="admin-chart-grid">
            ${[0,1,2].map(()=>'<div class="admin-card"><div class="admin-skeleton" style="width:100%;height:84px"></div></div>').join("")}
        </div>
        <div class="admin-metric-grid">
            ${[0,1,2,3].map(()=>'<div class="admin-skeleton" style="height:70px"></div>').join("")}
        </div>
    </div>
`,ua={async loadAnalytics(){let a=this.container?.querySelector("#admin-analytics");if(a){a.innerHTML=Ka();try{let t=await u.get(`/admin/analytics?days=${this.state.analyticsDays||14}`,this.app.state.tokens.access);this.state.analytics=t,a.innerHTML=this.renderAnalytics(t)}catch(t){console.error("[Admin] Analytics load error:",t),a.innerHTML=g.errorState("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0443")}}},async setAnalyticsRange(a){this.state.analyticsDays=Number(a)||14,await this.loadAnalytics()},renderAnalytics(a){let t=Array.isArray(a.series)?a.series:[],e=t.map(p=>Ha(p.date)),s=this.state.stats||{},i=a.top_exercises||[],r=a.feedback_by_category||[],d=a.feedback_by_status||[],c=Math.round((a.avg_workout_duration_seconds||0)/60),b=t.length&&t[t.length-1].engaged_users||0;return`
            <div class="admin-analytics">
                <div class="admin-card admin-analytics__top">
                    <div>
                        <h2 class="admin-card__title">\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434</h2>
                        <p class="admin-card__hint">\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C, \u0418\u0418 \u0438 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u043A\u0430 \u0432 \u043E\u0434\u043D\u043E\u043C \u0441\u0440\u0435\u0437\u0435</p>
                    </div>
                    <select data-action="admin-analytics-range" class="admin-select" aria-label="\u041F\u0435\u0440\u0438\u043E\u0434 \u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0438">
                        ${[7,14,30,90].map(p=>`
                            <option value="${p}" ${Number(a.period_days)===p?"selected":""}>${p} \u0434\u043D\u0435\u0439</option>
                        `).join("")}
                    </select>
                </div>

                <div class="admin-chart-grid">
                    ${this.renderChartCard("\u041D\u043E\u0432\u044B\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438",t.map(p=>p.new_users),e,"\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 \u043F\u043E \u0434\u043D\u044F\u043C")}
                    ${this.renderChartCard("\u041F\u0440\u0438\u0451\u043C\u044B \u043F\u0438\u0449\u0438",t.map(p=>p.meals),e,"\u0417\u0430\u043F\u0438\u0441\u0438 \u043F\u043E \u0434\u043D\u044F\u043C")}
                    ${this.renderChartCard("\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",t.map(p=>p.workouts),e,"\u041D\u0430\u0447\u0430\u0442\u044B\u0435 \u0441\u0435\u0441\u0441\u0438\u0438")}
                </div>

                <div class="admin-metric-grid">
                    ${this.renderMetric("DAU",f(s.active_users_today),"\u0431\u044B\u043B\u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u044B \u0441\u0435\u0433\u043E\u0434\u043D\u044F")}
                    ${this.renderMetric("WAU",f(s.active_users_7d),"\u0431\u044B\u043B\u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u044B \u0437\u0430 7 \u0434\u043D\u0435\u0439")}
                    ${this.renderMetric("\u0412\u043E\u0432\u043B\u0435\u0447\u0435\u043D\u044B",f(b),"\u0435\u043B\u0438 \u0438\u043B\u0438 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u0430\u043B\u0438\u0441\u044C \u0441\u0435\u0433\u043E\u0434\u043D\u044F")}
                    ${this.renderMetric("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438 \u0441 \u043F\u0438\u0442\u0430\u043D\u0438\u0435\u043C",f(a.users_with_meals),`\u0432 \u0441\u0440\u0435\u0434\u043D\u0435\u043C ${f(a.avg_meals_per_user)} \u043F\u0440\u0438\u0451\u043C\u043E\u0432`)}
                    ${this.renderMetric("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438 \u0441 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0430\u043C\u0438",f(a.users_with_workouts),`\u0432 \u0441\u0440\u0435\u0434\u043D\u0435\u043C ${f(a.avg_workouts_per_user)} \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A`)}
                    ${this.renderMetric("Completion rate",ha(a.workout_completion_rate),`\u0441\u0440\u0435\u0434\u043D\u044F\u044F \u0441\u0435\u0441\u0441\u0438\u044F ${c} \u043C\u0438\u043D`)}
                    ${this.renderMetric("\u0423\u0441\u043F\u0435\u0448\u043D\u043E\u0441\u0442\u044C \u0418\u0418",ha(a.ai_success_rate),"\u0430\u043D\u0430\u043B\u0438\u0437 \u0444\u043E\u0442\u043E \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434")}
                    ${this.renderMetric("\u0421\u0440\u0435\u0434\u043D\u044F\u044F \u043E\u0446\u0435\u043D\u043A\u0430 \u0431\u043B\u044E\u0434",f(a.avg_meal_quality),"\u0438\u0437 10 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434")}
                </div>

                <div class="admin-split-grid">
                    <div class="admin-card">
                        <div class="admin-card__head">
                            <h3 class="admin-card__title">\u0422\u043E\u043F \u0443\u043F\u0440\u0430\u0436\u043D\u0435\u043D\u0438\u0439</h3>
                            <span class="admin-card__hint">\u043F\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u044B\u043C \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0430\u043C</span>
                        </div>
                        ${i.length?`
                            <div class="admin-rank-list">
                                ${i.map((p,v)=>`
                                    <div class="admin-rank-row">
                                        <span class="admin-rank-row__index">${v+1}</span>
                                        <span class="admin-rank-row__name" title="${n(p.name)}">${n(p.name)}</span>
                                        <span class="admin-rank-row__value">${f(p.sessions)}</span>
                                    </div>
                                `).join("")}
                            </div>
                        `:'<div class="admin-chart__empty">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u044B\u0445 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434</div>'}
                    </div>

                    <div class="admin-card">
                        <div class="admin-card__head">
                            <h3 class="admin-card__title">\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u043A\u0430</h3>
                            <span class="admin-card__hint">${f(a.quota_users_at_limit)} \u0443\u043F\u0451\u0440\u043B\u0438\u0441\u044C \u0432 \u043A\u0432\u043E\u0442\u0443</span>
                        </div>
                        <div class="admin-metric-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
                            ${this.renderMetric("\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F",f(r.reduce((p,v)=>p+v.count,0)),"\u0437\u0430 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434")}
                            ${this.renderMetric("\u0420\u0435\u0448\u0435\u043D\u043E",f((d.find(p=>p.key==="resolved")||{}).count||0),"\u0437\u0430 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434")}
                        </div>
                        <div class="admin-rank-list" style="margin-top:12px">
                            ${r.length?r.map(p=>`
                                <div class="admin-rank-row" style="grid-template-columns:minmax(0,1fr) auto">
                                    <span class="admin-rank-row__name">${n(Ba[p.key]||p.key)}</span>
                                    <span class="admin-rank-row__value">${f(p.count)}</span>
                                </div>
                            `).join(""):'<p class="admin-muted text-xs">\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0439 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434 \u043D\u0435\u0442</p>'}
                        </div>
                        <div class="flex flex-wrap gap-1.5 mt-3">
                            ${d.map(p=>`
                                <span class="admin-badge ${p.key==="resolved"?"admin-badge--muted":"admin-badge--ok"}">
                                    ${n(ja[p.key]||p.key)}: ${f(p.count)}
                                </span>
                            `).join("")}
                        </div>
                    </div>
                </div>
            </div>
        `},renderChartCard(a,t,e,s){return`
            <div class="admin-card">
                <div class="admin-card__head">
                    <h3 class="admin-card__title">${a}</h3>
                    <span class="admin-card__hint">${s}</span>
                </div>
                ${aa(t,e)}
            </div>
        `},renderMetric(a,t,e){return`
            <div class="admin-metric">
                <p class="admin-metric__label">${a}</p>
                <p class="admin-metric__value">${t}</p>
                <p class="admin-metric__hint">${e}</p>
            </div>
        `}};var Va=()=>`
    <div class="admin-ai" aria-hidden="true">
        <div class="admin-card">
            <div class="admin-skeleton" style="width:200px;height:16px"></div>
            <div class="admin-skeleton" style="width:100%;height:10px;margin-top:10px"></div>
        </div>
        <div class="admin-metric-grid">
            ${[0,1,2,3].map(()=>'<div class="admin-skeleton" style="height:78px"></div>').join("")}
        </div>
        <div class="admin-task-grid">
            ${[0,1,2].map(()=>'<div class="admin-task-card admin-task-card--skeleton"><div class="admin-skeleton" style="width:100%;height:96px"></div></div>').join("")}
        </div>
        <div class="admin-card">
            <div class="admin-skeleton" style="width:100%;height:160px"></div>
        </div>
    </div>
`,ba={async loadAi(){let a=this.container?.querySelector("#admin-ai");if(a){a.innerHTML=Va();try{let t=this.state.aiDays||14,e=await u.get(`/admin/ai-metrics?days=${t}`,this.app.state.tokens.access);this.state.ai=e,a.innerHTML=this.renderAi(e)}catch(t){console.error("[Admin] AI metrics load error:",t),a.innerHTML=g.errorState("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043C\u0435\u0442\u0440\u0438\u043A\u0438 \u0418\u0418")}}},async setAiRange(a){this.state.aiDays=Number(a)||14,await this.loadAi()},renderAi(a){let t=Array.isArray(a.by_task)?a.by_task:[],e=Array.isArray(a.by_model)?a.by_model:[],s=Array.isArray(a.daily)?a.daily:[],i=Array.isArray(a.recent)?a.recent:[],r=t.find(b=>b.task==="meal")||null,d=Number(a.calls||0)>0,c=(b,p,v,w="")=>`
            <div class="admin-metric ${w?`admin-metric--${w}`:""}">
                <p class="admin-metric__label">${b}</p>
                <p class="admin-metric__value">${p}</p>
                <p class="admin-metric__hint">${v}</p>
            </div>
        `;return`
            <div class="admin-ai">
                <div class="admin-card admin-ai__top">
                    <div class="min-w-0">
                        <h2 class="admin-card__title">\u041C\u0435\u0442\u0440\u0438\u043A\u0438 \u0418\u0418</h2>
                        <p class="admin-card__hint">
                            \u041A\u0430\u043A\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u043D\u0430 \u043A\u0430\u0436\u0434\u0443\u044E \u0437\u0430\u0434\u0430\u0447\u0443, \u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0436\u0434\u0451\u0442 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0438 \u0447\u0442\u043E \u043F\u0430\u0434\u0430\u0435\u0442
                        </p>
                    </div>
                    <select data-action="admin-ai-range" class="admin-select" aria-label="\u041F\u0435\u0440\u0438\u043E\u0434 \u043C\u0435\u0442\u0440\u0438\u043A \u0418\u0418">
                        ${[7,14,30,90].map(b=>`
                            <option value="${b}" ${Number(a.period_days)===b?"selected":""}>${b} \u0434\u043D\u0435\u0439</option>
                        `).join("")}
                    </select>
                </div>

                <div class="admin-metric-grid admin-metric-grid--ai">
                    ${c("\u0412\u044B\u0437\u043E\u0432\u043E\u0432 \u0418\u0418",m(a.calls),`${j(a.attempts)} \u043C\u043E\u0434\u0435\u043B\u0435\u0439`)}
                    ${c("\u0423\u0441\u043F\u0435\u0448\u043D\u043E\u0441\u0442\u044C",d?_(a.success_rate):"\u2014",d?`${m(a.successes)} \u0443\u0441\u043F\u0435\u0448\u043D\u043E \xB7 ${m(a.failures)} \u0441 \u043E\u0448\u0438\u0431\u043A\u043E\u0439`:"\u0432\u044B\u0437\u043E\u0432\u043E\u0432 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434 \u043D\u0435 \u0431\u044B\u043B\u043E",d&&Number(a.success_rate)<80?"danger":d?"good":"")}
                    ${c("\u0421\u0440\u0435\u0434\u043D\u0435\u0435 \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0435",d?y(a.avg_total_ms):"\u2014","\u043E\u0442 \u043F\u0435\u0440\u0432\u043E\u0439 \u043F\u043E\u043F\u044B\u0442\u043A\u0438 \u0434\u043E \u043E\u0442\u0432\u0435\u0442\u0430")}
                    ${c("\u041E\u0442\u0432\u0435\u0442 \u043C\u043E\u0434\u0435\u043B\u0438",d?y(a.avg_attempt_ms):"\u2014","\u0441\u0440\u0435\u0434\u043D\u0435\u0435 \u0432\u0440\u0435\u043C\u044F \u043E\u0434\u043D\u043E\u0439 \u043F\u043E\u043F\u044B\u0442\u043A\u0438")}
                </div>

                ${r?`
                    <div class="admin-card admin-ai-callout">
                        <span class="admin-ai-callout__icon" aria-hidden="true">${l.meal}</span>
                        <div class="min-w-0">
                            <p class="admin-ai-callout__title">
                                ${r.top_model?`\u0415\u0434\u0443 \u043F\u043E \u0444\u043E\u0442\u043E \u0447\u0430\u0449\u0435 \u0432\u0441\u0435\u0433\u043E \u0430\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u0442 <code class="admin-model-chip">${n(r.top_model)}</code>`:"\u0410\u043D\u0430\u043B\u0438\u0437 \u0435\u0434\u044B \u043F\u043E \u0444\u043E\u0442\u043E \u0435\u0449\u0451 \u043D\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u043B \u0437\u0430 \u044D\u0442\u043E\u0442 \u043F\u0435\u0440\u0438\u043E\u0434"}
                            </p>
                            <p class="admin-ai-callout__meta">
                                ${r.calls?`${_(r.top_model_share)} \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u043F\u043E \u0435\u0434\u0435 \xB7 ${ta(r.calls)} \xB7 \u0443\u0441\u043F\u0435\u0445 ${_(r.success_rate)} \xB7 \u0441\u0440\u0435\u0434\u043D\u0435\u0435 \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0435 ${y(r.avg_total_ms)}`:"\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u0435 \u0430\u043D\u0430\u043B\u0438\u0437 \u0444\u043E\u0442\u043E \u0438\u043B\u0438 \u0443\u0432\u0435\u043B\u0438\u0447\u044C\u0442\u0435 \u043F\u0435\u0440\u0438\u043E\u0434, \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0443."}
                            </p>
                        </div>
                    </div>
                `:""}

                <section aria-label="\u041C\u043E\u0434\u0435\u043B\u0438 \u043F\u043E \u0437\u0430\u0434\u0430\u0447\u0430\u043C">
                    <div class="admin-section-head">
                        <h3 class="admin-section-title">\u041C\u043E\u0434\u0435\u043B\u0438 \u043F\u043E \u0437\u0430\u0434\u0430\u0447\u0430\u043C</h3>
                        <span class="admin-card__hint">\u0414\u043E\u043B\u044F \u2014 \u043E\u0442 \u0443\u0441\u043F\u0435\u0448\u043D\u044B\u0445 \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u0432 \u0437\u0430\u0434\u0430\u0447\u0435</span>
                    </div>
                    <div class="admin-task-grid">
                        ${t.map(b=>this.renderTaskCard(b)).join("")}
                    </div>
                </section>

                <div class="admin-card">
                    <div class="admin-card__head">
                        <div>
                            <h3 class="admin-card__title">\u041C\u043E\u0434\u0435\u043B\u0438</h3>
                            <p class="admin-card__hint">\u0412\u0441\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0438 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0439 \u043A \u043C\u043E\u0434\u0435\u043B\u044F\u043C \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434</p>
                        </div>
                    </div>
                    ${e.length?`
                        <div class="admin-model-list">
                            ${e.map((b,p)=>this.renderModelRow(b,p)).join("")}
                        </div>
                    `:'<div class="admin-chart__empty">\u0417\u0430 \u043F\u0435\u0440\u0438\u043E\u0434 \u043C\u043E\u0434\u0435\u043B\u0438 \u043D\u0435 \u0432\u044B\u0437\u044B\u0432\u0430\u043B\u0438\u0441\u044C</div>'}
                </div>

                <div class="admin-card">
                    <div class="admin-card__head">
                        <div>
                            <h3 class="admin-card__title">\u0412\u044B\u0437\u043E\u0432\u044B \u043F\u043E \u0434\u043D\u044F\u043C</h3>
                            <p class="admin-card__hint">\u0417\u0435\u043B\u0451\u043D\u044B\u0435 \u2014 \u0443\u0441\u043F\u0435\u0448\u043D\u044B\u0435 \u043E\u0442\u0432\u0435\u0442\u044B, \u043A\u0440\u0430\u0441\u043D\u044B\u0435 \u2014 \u043E\u0448\u0438\u0431\u043A\u0438</p>
                        </div>
                        <div class="admin-chart-legend" aria-hidden="true">
                            <span class="admin-chart-legend__item admin-chart-legend__item--ok">\u041E\u0442\u0432\u0435\u0442</span>
                            <span class="admin-chart-legend__item admin-chart-legend__item--fail">\u041E\u0448\u0438\u0431\u043A\u0430</span>
                        </div>
                    </div>
                    ${this.renderAiChart(s)}
                </div>

                <div class="admin-card">
                    <div class="admin-card__head">
                        <div>
                            <h3 class="admin-card__title">\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 \u0432\u044B\u0437\u043E\u0432\u044B</h3>
                            <p class="admin-card__hint">\u041A\u0430\u0436\u0434\u0430\u044F \u0441\u0442\u0440\u043E\u043A\u0430 \u2014 \u043F\u043E\u043F\u044B\u0442\u043A\u0430 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F \u043A \u043C\u043E\u0434\u0435\u043B\u0438</p>
                        </div>
                        <span class="admin-card__hint">${i.length?`\u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 ${i.length}`:""}</span>
                    </div>
                    ${i.length?`
                        <div class="admin-call-list">
                            ${i.map(b=>this.renderRecentCall(b)).join("")}
                        </div>
                    `:'<div class="admin-chart__empty">\u0417\u0430 \u043F\u0435\u0440\u0438\u043E\u0434 \u0432\u044B\u0437\u043E\u0432\u043E\u0432 \u043D\u0435 \u0431\u044B\u043B\u043E</div>'}
                </div>
            </div>
        `},renderTaskCard(a){let t=N(a.task),e=na[a.task]||"",s=a.task==="meal",i=Number(a.calls||0)>0,r=Math.max(0,Math.min(100,Number(a.top_model_share||0))),d=i&&Number(a.success_rate)<80;return`
            <article class="admin-task-card ${s?"admin-task-card--primary":""} ${i?"":"is-empty"}">
                <div class="admin-task-card__head">
                    <div class="min-w-0">
                        <p class="admin-task-card__name">${n(t)}</p>
                        <p class="admin-task-card__hint">${n(e)}</p>
                    </div>
                    ${s?'<span class="admin-badge admin-badge--ok">\u0433\u043B\u0430\u0432\u043D\u0430\u044F</span>':""}
                </div>

                <div class="admin-task-card__model">
                    ${a.top_model?`
                        <span class="admin-task-card__model-label">\u0427\u0430\u0449\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442</span>
                        <code class="admin-model-chip" title="${n(a.top_model)}">${n(a.top_model)}</code>
                    `:'<span class="admin-task-card__model-empty">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043E\u0442\u0432\u0435\u0442\u043E\u0432</span>'}
                </div>

                ${i?`
                    <div class="admin-progress" title="\u0414\u043E\u043B\u044F \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u0442\u043E\u043F-\u043C\u043E\u0434\u0435\u043B\u0438: ${_(a.top_model_share)}">
                        <span style="width:${r}%"></span>
                    </div>
                    <div class="admin-task-card__stats">
                        <span><strong>${_(a.top_model_share)}</strong> \u043E\u0442\u0432\u0435\u0442\u043E\u0432</span>
                        <span><strong>${m(a.calls)}</strong> ${n(F(a.calls,["\u0432\u044B\u0437\u043E\u0432","\u0432\u044B\u0437\u043E\u0432\u0430","\u0432\u044B\u0437\u043E\u0432\u043E\u0432"]))}</span>
                        <span><strong class="${d?"is-danger":""}">${_(a.success_rate)}</strong> \u0443\u0441\u043F\u0435\u0445</span>
                        <span><strong>${y(a.avg_total_ms)}</strong> \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0435</span>
                    </div>
                `:`
                    <div class="admin-task-card__stats">
                        <span>0 \u0432\u044B\u0437\u043E\u0432\u043E\u0432 \u0437\u0430 \u043F\u0435\u0440\u0438\u043E\u0434</span>
                    </div>
                `}
            </article>
        `},renderModelRow(a,t){let e=Math.max(0,Math.min(100,Number(a.share||0))),s=Number(a.success_rate||0),i=Object.keys(a.tasks||{});return`
            <div class="admin-model-row">
                <span class="admin-model-row__rank">${t+1}</span>
                <div class="admin-model-row__main">
                    <div class="admin-model-row__name-line">
                        <code class="admin-model-row__name" title="${n(a.model)}">${n(a.model)}</code>
                        <span class="admin-badge admin-badge--muted">${n(a.provider)}</span>
                        ${e>=50?'<span class="admin-badge admin-badge--ok">\u043E\u0441\u043D\u043E\u0432\u043D\u0430\u044F</span>':""}
                    </div>
                    <div class="admin-progress admin-progress--thin" title="\u0414\u043E\u043B\u044F \u0443\u0441\u043F\u0435\u0448\u043D\u044B\u0445 \u043E\u0442\u0432\u0435\u0442\u043E\u0432: ${_(a.share)}">
                        <span style="width:${e}%"></span>
                    </div>
                    <p class="admin-model-row__meta">
                        ${m(a.successes)} \u0438\u0437 ${m(a.attempts)} \u043F\u043E\u043F\u044B\u0442\u043E\u043A \u0443\u0441\u043F\u0435\u0448\u043D\u044B
                        \xB7 \u043E\u0448\u0438\u0431\u043E\u043A: ${m(a.failures)}
                        \xB7 \u0434\u043E\u043B\u044F \u043E\u0442\u0432\u0435\u0442\u043E\u0432: ${_(a.share)}
                        ${i.length?`\xB7 \u0437\u0430\u0434\u0430\u0447\u0438: ${i.map(r=>`${n(N(r))} (${m(a.tasks[r])})`).join(", ")}`:""}
                        ${a.last_used_at?`\xB7 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0440\u0430\u0437: ${n(P(a.last_used_at))}`:""}
                    </p>
                </div>
                <div class="admin-model-row__metrics">
                    <span class="admin-model-row__metric">
                        <strong class="${s<80?"is-danger":""}">${_(s)}</strong>
                        <small>\u0443\u0441\u043F\u0435\u0445</small>
                    </span>
                    <span class="admin-model-row__metric">
                        <strong>${y(a.avg_ms)}</strong>
                        <small>\u043E\u0442\u0432\u0435\u0442</small>
                    </span>
                </div>
            </div>
        `},renderAiChart(a){let t=Math.max(...a.map(i=>Number(i.calls||0)),0);if(!a.length||t===0)return'<div class="admin-chart__empty">\u0417\u0430 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434 \u0432\u044B\u0437\u043E\u0432\u043E\u0432 \u043D\u0435 \u0431\u044B\u043B\u043E</div>';let e=Math.max(1,Math.ceil(a.length/6)),s=new Set;for(let i=a.length-1;i>=0;i-=e)s.add(i);return`
            <div class="admin-ai-chart" role="img" aria-label="\u0412\u044B\u0437\u043E\u0432\u044B \u0418\u0418 \u043F\u043E \u0434\u043D\u044F\u043C">
                ${a.map((i,r)=>{let d=Number(i.calls||0),c=Number(i.failures||0),b=Math.max(0,d-c),p=d>0?Math.max(5,Math.round(d/t*100)):0,v=d>0?b/d*100:0,w=d>0?c/d*100:0,x=s.has(r),H=`${K(i.date)}: ${m(d)} \u0432\u044B\u0437\u043E\u0432\u043E\u0432, ${m(c)} \u0441 \u043E\u0448\u0438\u0431\u043A\u043E\u0439${i.avg_wait_ms?`, \u0441\u0440. \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0435 ${y(i.avg_wait_ms)}`:""}`;return`
                        <div class="admin-ai-chart__col" title="${n(H)}">
                            <div class="admin-ai-chart__track">
                                <div class="admin-ai-chart__bar" style="height:${p}%">
                                    ${c>0?`<span class="admin-ai-chart__fail" style="height:${w}%"></span>`:""}
                                    ${b>0?`<span class="admin-ai-chart__ok" style="height:${v}%"></span>`:""}
                                </div>
                            </div>
                            <span class="admin-ai-chart__label ${x?"":"is-hidden"}">${x?K(i.date):""}</span>
                        </div>
                    `}).join("")}
            </div>
        `},renderRecentCall(a){let t=!!a.success,e=a.total_ms!=null?a.total_ms:a.duration_ms,s=Number(a.attempts_count||0),i=s>1?`\u0412\u0440\u0435\u043C\u044F \u043E\u0442\u0432\u0435\u0442\u0430: ${y(e)} \u0437\u0430 ${j(s)}`:"\u0412\u0440\u0435\u043C\u044F \u043E\u0442\u0432\u0435\u0442\u0430 \u043C\u043E\u0434\u0435\u043B\u0438",r=t?"":`${oa(a.error_type)}${a.error_message?`: ${a.error_message}`:""}`,d="\u041E\u0442\u0432\u0435\u0442";return t?s>1&&(d=`\u041E\u0442\u0432\u0435\u0442 \xB7 ${s} ${F(s,["\u043F\u043E\u043F\u044B\u0442\u043A\u0430","\u043F\u043E\u043F\u044B\u0442\u043A\u0438","\u043F\u043E\u043F\u044B\u0442\u043E\u043A"])}`):d=`\u041E\u0448\u0438\u0431\u043A\u0430${a.attempt>1?` \xB7 \u043F\u043E\u043F\u044B\u0442\u043A\u0430 ${a.attempt}`:""}`,`
            <div class="admin-call-row ${t?"":"is-failed"}">
                <div class="admin-call-row__lead">
                    <span class="admin-call-row__time" title="${n(P(a.created_at))}">${n(ea(a.created_at))}</span>
                    <span class="admin-call-row__task">${n(N(a.task))}</span>
                </div>
                <div class="admin-call-row__body">
                    <code class="admin-call-row__model" title="${n(a.model)}">${n(a.model)}</code>
                    ${!t&&r?`<p class="admin-call-row__error" title="${n(r)}">${n(r)}</p>`:""}
                </div>
                <div class="admin-call-row__meta">
                    <span class="admin-call-row__duration" title="${n(i)}">${y(e)}</span>
                    <span class="admin-badge ${t?"admin-badge--ok":"admin-badge--danger"}">
                        ${n(d)}
                    </span>
                </div>
            </div>
        `}};var ga={client:"info",network:"warning",ai:"violet",server:"danger"},za={client:l.globe,network:l.globe,ai:l.ai,server:l.server},Qa=()=>`
    <div class="admin-surface">
        ${[0,1,2].map(()=>`
            <div class="admin-error-card admin-error-card--skeleton" aria-hidden="true">
                <span class="admin-skeleton" style="width:34%;height:12px"></span>
                <span class="admin-skeleton" style="width:82%;height:14px;margin-top:10px"></span>
                <span class="admin-skeleton" style="width:55%;height:10px;margin-top:8px"></span>
            </div>
        `).join("")}
    </div>
`,Ja=a=>{if(!a)return null;let t=String(a).trim();if(!t)return null;try{return JSON.stringify(JSON.parse(t),null,2)}catch{return t}},Ya=a=>{let t=String(a||"").trim();return t?t.length>46?`${t.slice(0,46)}\u2026`:t:""},_a={buildErrorsQuery(){let a=new URLSearchParams;return this.state.errorsSearch&&a.set("search",this.state.errorsSearch),this.state.errorsSource&&a.set("source",this.state.errorsSource),this.state.errorsKind&&a.set("kind",this.state.errorsKind),this.state.errorsDays&&a.set("days",String(this.state.errorsDays)),a.set("page",String(this.state.errorsPage)),a.set("page_size",String(this.state.page_size)),a.toString()},syncErrorsFilterUI(){if(!this.container)return;let a=this.container.querySelector("#admin-errors-filter-source"),t=this.container.querySelector("#admin-errors-filter-kind"),e=this.container.querySelector("#admin-errors-filter-days"),s=this.container.querySelector("#admin-errors-search"),i=this.container.querySelector('[data-action="admin-errors-search-clear"]');a&&(a.value=this.state.errorsSource||""),t&&(t.value=this.state.errorsKind||""),e&&(e.value=this.state.errorsDays||""),s&&s.value!==(this.state.errorsSearch||"")&&(s.value=this.state.errorsSearch||""),i&&i.classList.toggle("hidden",!(s?s.value:this.state.errorsSearch))},async loadErrors(){let a=this.container?.querySelector("#admin-errors-list");if(a){this._errorDetailsText=new Map,this.state.errorsData||(a.innerHTML=Qa());try{let t=this.buildErrorsQuery(),e=await u.get(`/admin/errors?${t}`,this.app.state.tokens.access);if(!e.items?.length&&e.total>0&&this.state.errorsPage>1)return this.state.errorsPage=Math.max(1,Math.ceil(e.total/e.page_size)),this.loadErrors();this.state.errorsData=e,this.state.errorsTotal=e.total,this.state.errorsTotalPages=Math.max(1,Math.ceil(e.total/e.page_size)),this.syncErrorsFilterUI(),this.renderErrorsSummary(e),this.renderErrorsList(e),this.renderErrorsPagination()}catch(t){console.error("[Admin] Errors load error:",t),a.innerHTML=g.errorState("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0436\u0443\u0440\u043D\u0430\u043B \u043E\u0448\u0438\u0431\u043E\u043A"),this.renderErrorsPagination()}}},renderErrorsSummary(a){let t=this.container?.querySelector("#admin-errors-summary");if(!t)return;let e=Array.isArray(a.by_source)?a.by_source:[],s=Array.isArray(a.by_kind)?a.by_kind:[],i=this.state.errorsSource||"";t.innerHTML=`
            <div class="admin-errors-summary">
                <div class="admin-error-stat">
                    <span class="admin-error-stat__label">\u0412\u0441\u0435\u0433\u043E \u0432 \u0436\u0443\u0440\u043D\u0430\u043B\u0435</span>
                    <strong class="admin-error-stat__value">${m(a.total_all)}</strong>
                </div>
                <div class="admin-error-stat">
                    <span class="admin-error-stat__label">\u0417\u0430 24 \u0447\u0430\u0441\u0430</span>
                    <strong class="admin-error-stat__value ${Number(a.last_24h)>0?"is-danger":""}">${m(a.last_24h)}</strong>
                </div>
                <div class="admin-error-stat admin-error-stat--chips">
                    <span class="admin-error-stat__label">\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0438</span>
                    <div class="admin-chip-row" role="group" aria-label="\u0424\u0438\u043B\u044C\u0442\u0440 \u043F\u043E \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0443">
                        <button type="button" data-action="admin-errors-source-chip" data-source=""
                                class="admin-chip ${i?"":"is-active"}">
                            \u0412\u0441\u0435 <b>${m(e.reduce((r,d)=>r+Number(d.count||0),0))}</b>
                        </button>
                        ${e.map(r=>`
                            <button type="button" data-action="admin-errors-source-chip" data-source="${n(r.key)}"
                                    class="admin-chip admin-chip--${ga[r.key]||"muted"} ${i===r.key?"is-active":""}">
                                ${n(V(r.key))} <b>${m(r.count)}</b>
                            </button>
                        `).join("")}
                    </div>
                </div>
            </div>
            ${s.length?`
                <div class="admin-kind-chips" aria-label="\u0427\u0430\u0441\u0442\u044B\u0435 \u0442\u0438\u043F\u044B \u043E\u0448\u0438\u0431\u043E\u043A">
                    ${s.map(r=>`
                        <button type="button" data-action="admin-errors-kind-chip" data-kind="${n(r.key)}"
                                class="admin-kind-chip ${this.state.errorsKind===r.key?"is-active":""}">
                            ${n(L(r.key))} <b>${m(r.count)}</b>
                        </button>
                    `).join("")}
                </div>
            `:""}
        `},renderErrorsList(a){let t=this.container?.querySelector("#admin-errors-list");if(!t)return;let e=Array.isArray(a.items)?a.items:[];if(!e.length){t.innerHTML=`
                <div class="admin-surface">
                    <div class="admin-empty">
                        ${l.check}
                        <p>\u041E\u0448\u0438\u0431\u043E\u043A \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E</p>
                        <span>${this.state.errorsSearch||this.state.errorsSource||this.state.errorsKind||this.state.errorsDays?"\u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0444\u0438\u043B\u044C\u0442\u0440\u044B \u0438\u043B\u0438 \u043F\u043E\u0438\u0441\u043A.":"\u0416\u0443\u0440\u043D\u0430\u043B \u043F\u0443\u0441\u0442 \u2014 \u043D\u043E\u0432\u044B\u0435 \u043E\u0448\u0438\u0431\u043A\u0438 \u043A\u043B\u0438\u0435\u043D\u0442\u0430, \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u0438 \u0418\u0418 \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u0437\u0434\u0435\u0441\u044C."}</span>
                    </div>
                </div>
            `;return}t.innerHTML=`
            <div class="admin-error-list">
                ${e.map(s=>this.renderErrorCard(s)).join("")}
            </div>
        `},renderErrorCard(a){let t=ga[a.source]||"muted",e=za[a.source]||l.bug,s=Ja(a.details);s&&this._errorDetailsText?.set(a.id,s);let i=this.state.expandedErrors?.has(a.id),r=[a.method,a.path].filter(Boolean).join(" ");return`
            <article class="admin-error-card admin-error-card--${n(t)}" data-error-card="${a.id}">
                <div class="admin-error-card__top">
                    <div class="admin-error-card__tags">
                        <span class="admin-badge admin-badge--${t}">${e} ${n(V(a.source))}</span>
                        <span class="admin-badge admin-badge--muted">${n(L(a.kind))}</span>
                        ${Number(a.occurrences)>1?`
                            <span class="admin-badge admin-badge--warning" title="\u0421\u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0430\u0437 \u0432\u0441\u0442\u0440\u0435\u0447\u0430\u043B\u0430\u0441\u044C \u044D\u0442\u0430 \u043E\u0448\u0438\u0431\u043A\u0430">
                                \xD7${m(a.occurrences)}
                            </span>
                        `:""}
                    </div>
                    <div class="admin-error-card__top-right">
                        <time class="admin-error-card__time" title="${n(P(a.created_at))}"
                              datetime="${n(a.created_at||"")}">${n(ia(a.created_at))}</time>
                        <button type="button" data-action="delete-error" data-error-id="${a.id}"
                                class="admin-row-btn admin-row-btn--danger admin-row-btn--icon"
                                title="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C" aria-label="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C \u043E\u0431 \u043E\u0448\u0438\u0431\u043A\u0435">
                            ${l.trash}
                        </button>
                    </div>
                </div>

                <p class="admin-error-card__message">${n(a.message)}</p>

                <div class="admin-error-card__meta">
                    ${r?`<span class="admin-error-meta-chip admin-error-meta-chip--mono">${n(r)}</span>`:""}
                    ${a.status_code?`<span class="admin-error-meta-chip admin-error-meta-chip--status">HTTP ${m(a.status_code)}</span>`:""}
                    ${a.user_email?`<span class="admin-error-meta-chip">${n(a.user_email)}</span>`:a.user_id?`<span class="admin-error-meta-chip">ID ${a.user_id}</span>`:""}
                    ${a.user_agent?`<span class="admin-error-meta-chip admin-error-meta-chip--agent" title="${n(a.user_agent)}">${n(Ya(a.user_agent))}</span>`:""}
                </div>

                ${s?`
                    <button type="button" data-action="toggle-error-details" data-error-id="${a.id}"
                            class="admin-error-card__toggle" aria-expanded="${i?"true":"false"}">
                        ${l.chevronDown}
                        <span data-label>${i?"\u0421\u043A\u0440\u044B\u0442\u044C \u0434\u0435\u0442\u0430\u043B\u0438":"\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0434\u0435\u0442\u0430\u043B\u0438"}</span>
                    </button>
                    <div class="admin-error-card__details ${i?"is-open":""}" data-error-details="${a.id}">
                        <div class="admin-error-card__details-head">
                            <span>${n(sa(a.created_at))} \xB7 ${n(L(a.kind))}</span>
                            <button type="button" data-action="copy-error-details" data-error-id="${a.id}" class="admin-row-btn">
                                ${l.copy} \u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C
                            </button>
                        </div>
                        <pre class="admin-error-card__pre">${n(s)}</pre>
                    </div>
                `:""}
            </article>
        `},toggleErrorDetails(a){let t=this.container?.querySelector(`[data-error-card="${a}"]`);if(!t)return;let e=t.querySelector(`[data-error-details="${a}"]`),s=t.querySelector('[data-action="toggle-error-details"]');if(!e||!s)return;let i=e.classList.toggle("is-open");s.setAttribute("aria-expanded",i?"true":"false");let r=s.querySelector("[data-label]");r&&(r.textContent=i?"\u0421\u043A\u0440\u044B\u0442\u044C \u0434\u0435\u0442\u0430\u043B\u0438":"\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0434\u0435\u0442\u0430\u043B\u0438"),this.state.expandedErrors||(this.state.expandedErrors=new Set),i?this.state.expandedErrors.add(Number(a)):this.state.expandedErrors.delete(Number(a))},async copyErrorDetails(a){let t=this._errorDetailsText?.get(Number(a))||this._errorDetailsText?.get(String(a));if(t)try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(t);else{let e=document.createElement("textarea");e.value=t,e.style.position="fixed",e.style.opacity="0",document.body.appendChild(e),e.select(),document.execCommand("copy"),e.remove()}this.app.showToast("\u0414\u0435\u0442\u0430\u043B\u0438 \u043E\u0448\u0438\u0431\u043A\u0438 \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u044B","success")}catch{this.app.showToast("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C","error")}},async applyErrorsFilter(a,t){a==="source"?this.state.errorsSource=t||"":a==="kind"?this.state.errorsKind=t||"":a==="days"&&(this.state.errorsDays=t||""),this.state.errorsPage=1,await this.loadErrors()},async setErrorsSource(a){this.state.errorsSource=this.state.errorsSource===a?"":a,this.state.errorsPage=1,await this.loadErrors()},async setErrorsKind(a){this.state.errorsKind=this.state.errorsKind===a?"":a,this.state.errorsPage=1,await this.loadErrors()},async resetErrorFilters(){this.state.errorsSearch="",this.state.errorsSource="",this.state.errorsKind="",this.state.errorsDays="",this.state.errorsPage=1,this.syncErrorsFilterUI(),await this.loadErrors()},async clearErrorsSearch(){this.state.errorsSearch="",this.state.errorsPage=1,this.syncErrorsFilterUI(),await this.loadErrors()},async deleteError(a){if(await g.confirmModal({title:"\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C \u043E\u0431 \u043E\u0448\u0438\u0431\u043A\u0435?",message:"\u0417\u0430\u043F\u0438\u0441\u044C \u0438\u0441\u0447\u0435\u0437\u043D\u0435\u0442 \u0438\u0437 \u0436\u0443\u0440\u043D\u0430\u043B\u0430 \u0431\u0435\u0437 \u0432\u043E\u0437\u043C\u043E\u0436\u043D\u043E\u0441\u0442\u0438 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F.",confirmText:"\u0423\u0434\u0430\u043B\u0438\u0442\u044C",confirmClass:"bg-red-600 hover:bg-red-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))try{await u.delete(`/admin/errors/${a}`,this.app.state.tokens.access),this.state.expandedErrors?.delete(Number(a)),this.app.showToast("\u0417\u0430\u043F\u0438\u0441\u044C \u0443\u0434\u0430\u043B\u0435\u043D\u0430","success"),await Promise.all([this.loadErrors(),this.loadStats()])}catch(e){console.error("[Admin] Delete error log entry failed:",e),e?.status!==401&&e?.status!==403&&this.app.showToast(e?.data?.detail||e?.message||"\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C","error")}},async clearOldErrors(){if(await g.confirmModal({title:"\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0441\u0442\u0430\u0440\u044B\u0435 \u043E\u0448\u0438\u0431\u043A\u0438?",message:"\u0411\u0443\u0434\u0443\u0442 \u0443\u0434\u0430\u043B\u0435\u043D\u044B \u0432\u0441\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u0436\u0443\u0440\u043D\u0430\u043B\u0430 \u0441\u0442\u0430\u0440\u0448\u0435 30 \u0434\u043D\u0435\u0439. \u0421\u0432\u0435\u0436\u0438\u0435 \u043E\u0448\u0438\u0431\u043A\u0438 \u043E\u0441\u0442\u0430\u043D\u0443\u0442\u0441\u044F.",confirmText:"\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C",confirmClass:"bg-red-600 hover:bg-red-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))try{let t=await u.delete("/admin/errors?older_than_days=30",this.app.state.tokens.access);this.app.showToast(`\u0423\u0434\u0430\u043B\u0435\u043D\u043E \u0437\u0430\u043F\u0438\u0441\u0435\u0439: ${m(t?.deleted||0)}`,"success"),await Promise.all([this.loadErrors(),this.loadStats()])}catch(t){console.error("[Admin] Clear old error logs failed:",t),t?.status!==401&&t?.status!==403&&this.app.showToast(t?.data?.detail||t?.message||"\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0436\u0443\u0440\u043D\u0430\u043B","error")}}};var C=0,M=null;function A(){if(C===0){let a=document.getElementById("page-content");M={bodyOverflow:document.body.style.overflow,bodyTouchAction:document.body.style.touchAction,pageOverflow:a?a.style.overflow:"",pageTouchAction:a?a.style.touchAction:"",pageOverscroll:a?a.style.overscrollBehavior:""},document.body.style.overflow="hidden",document.body.style.touchAction="none",a&&(a.style.overflow="hidden",a.style.touchAction="none",a.style.overscrollBehavior="contain")}C+=1}function k(){if(C===0||(C-=1,C>0))return;let a=document.getElementById("page-content");document.body.style.overflow=M?.bodyOverflow||"",document.body.style.touchAction=M?.bodyTouchAction||"",a&&M&&(a.style.overflow=M.pageOverflow||"",a.style.touchAction=M.pageTouchAction||"",a.style.overscrollBehavior=M.pageOverscroll||""),M=null}var E=a=>a?new Date(a).toLocaleString("ru-RU"):"\u2014",S=a=>a?new Date(a).toLocaleDateString("ru-RU"):"\u2014",fa=a=>a.is_admin?"\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440":"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C",z=(a,t)=>{let e=(a||"").trim();if(e){let s=e.split(/\s+/);return s.length===1?s[0].slice(0,2).toUpperCase():(s[0][0]+s[s.length-1][0]).toUpperCase()}return(t||"?").slice(0,2).toUpperCase()},Q=a=>a.full_name?.trim()||a.email,va=a=>a.full_name?.trim()?a.email:`ID ${a.id}`,ya=a=>n(a||"").replace(/@/g,"@<wbr>").replace(/\./g,".<wbr>"),wa=(a,{short:t=!1}={})=>a.is_active?'<span class="admin-badge admin-badge--ok">\u0410\u043A\u0442\u0438\u0432\u0435\u043D</span>':`<span class="admin-badge admin-badge--danger">${t?"\u0411\u043B\u043E\u043A":"\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D"}</span>`,$a=a=>`
    ${wa(a)}
    ${a.is_admin?'<span class="admin-badge admin-badge--admin">\u0410\u0434\u043C\u0438\u043D</span>':""}
    ${a.is_premium?'<span class="admin-badge admin-badge--warning">PRO</span>':""}
`,ka=a=>a.is_premium?a.premium_expires_at?`\u0434\u043E ${S(a.premium_expires_at)}`:"\u0411\u0435\u0441\u0441\u0440\u043E\u0447\u043D\u043E":"\u041D\u0435\u0442",O=(a,t,{accent:e=!1}={})=>`
    <div class="admin-stat-tile ${e?"admin-stat-tile--accent":""}">
        <span class="admin-stat-tile__label">${n(a)}</span>
        <span class="admin-stat-tile__value">${n(String(t))}</span>
    </div>
`,D=(a,t,{wide:e=!1}={})=>`
    <div class="admin-fact-card ${e?"admin-fact-card--wide":""}">
        <span class="admin-fact-card__label">${n(a)}</span>
        <span class="admin-fact-card__value">${n(String(t))}</span>
    </div>
`,I=(a,t)=>`
    <div class="admin-fact">
        <span class="admin-fact__label">${n(a)}</span>
        <span class="admin-fact__value">${n(String(t))}</span>
    </div>
`,Ma={async loadUsers(){let a=this.container.querySelector("#admin-users");if(a){a.innerHTML='<div class="admin-surface"><div class="admin-empty"><span class="admin-skeleton" style="width:160px;height:12px"></span></div></div>';try{let t=this.buildUsersQuery(),e=await u.get(`/admin/users${t?`?${t}`:""}`,this.app.state.tokens.access);if(this.syncFilterUI(),this.state.total=e.total,this.state.total_pages=Math.ceil(e.total/e.page_size)||1,!e.items||e.items.length===0){a.innerHTML=`
                    <div class="admin-surface">
                        <div class="admin-empty">
                            ${l.users}
                            <p>\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B</p>
                            <span>\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u0435 \u043F\u043E\u0438\u0441\u043A \u0438\u043B\u0438 \u0441\u0431\u0440\u043E\u0441\u044C\u0442\u0435 \u0444\u0438\u043B\u044C\u0442\u0440\u044B.</span>
                        </div>
                    </div>
                `,this.renderPagination();return}let s=e.items.map(r=>this.renderUserRow(r)).join(""),i=e.items.map(r=>this.renderUserCard(r)).join("");a.innerHTML=`
                <div class="admin-surface">
                    <div class="admin-table-wrap hidden md:block">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C</th>
                                    <th>\u0420\u043E\u043B\u044C</th>
                                    <th>\u0421\u0442\u0430\u0442\u0443\u0441</th>
                                    <th>PRO</th>
                                    <th>\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C</th>
                                    <th>\u0421\u043E\u0437\u0434\u0430\u043D</th>
                                    <th class="text-right">\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F</th>
                                </tr>
                            </thead>
                            <tbody>${s}</tbody>
                        </table>
                    </div>
                    <div class="md:hidden admin-mobile-list">${i}</div>
                    <div class="admin-list-footer">
                        <span>\u0412\u0441\u0435\u0433\u043E: <strong>${e.total}</strong></span>
                        <span>\u0421\u0442\u0440\u0430\u043D\u0438\u0446\u0430 ${e.page} \u0438\u0437 ${this.state.total_pages}</span>
                    </div>
                </div>
            `,this.renderPagination()}catch(t){console.error("[Admin] Users load error:",t),a.innerHTML=g.errorState("\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439"),this.renderPagination()}}},renderUserRow(a){let t=Q(a),e=va(a);return`
            <tr>
                <td>
                    <div class="admin-user-cell">
                        <span class="admin-avatar ${a.is_admin?"admin-avatar--admin":""}">${n(z(a.full_name,a.email))}</span>
                        <div class="min-w-0">
                            <span class="admin-user-cell__name" title="${n(t)}">${n(t)}</span>
                            <span class="admin-user-cell__email" title="${n(e)}">${n(e)}</span>
                        </div>
                    </div>
                </td>
                <td>
                    <span class="admin-badge ${a.is_admin?"admin-badge--admin":"admin-badge--muted"}">${fa(a)}</span>
                </td>
                <td>${wa(a)}</td>
                <td>
                    ${a.is_premium?`<span class="admin-badge admin-badge--warning" title="${n(E(a.premium_expires_at))}">${n(ka(a))}</span>`:'<span class="admin-muted">\u2014</span>'}
                </td>
                <td class="admin-muted admin-nowrap" title="${n(E(a.last_seen_at))}">${n(S(a.last_seen_at))}</td>
                <td class="admin-muted admin-nowrap">${n(S(a.created_at))}</td>
                <td>
                    <div class="admin-row-actions">
                        <button type="button" data-action="view-user" data-user-id="${a.id}"
                                class="admin-row-btn" title="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443 ${n(t)}">
                            \u041E\u0442\u043A\u0440\u044B\u0442\u044C
                        </button>
                    </div>
                </td>
            </tr>
        `},renderUserCard(a){let t=Q(a),e=va(a);return`
            <div class="admin-mobile-card">
                <div class="admin-mobile-card__top">
                    <span class="admin-avatar ${a.is_admin?"admin-avatar--admin":""}">${n(z(a.full_name,a.email))}</span>
                    <div class="admin-mobile-card__body min-w-0">
                        <p class="admin-user-cell__name" title="${n(t)}">${n(t)}</p>
                        <p class="admin-user-cell__email" title="${n(e)}">${n(e)}</p>
                    </div>
                    <button type="button" data-action="view-user" data-user-id="${a.id}"
                            class="admin-icon-btn admin-icon-btn--sm" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443 ${n(t)}">
                        ${l.chevron}
                    </button>
                </div>
                <div class="admin-mobile-card__badges">${$a(a)}</div>
                <div class="admin-mobile-stats">
                    <div class="admin-mobile-stat">
                        <span class="admin-mobile-stat__label">\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438</span>
                        <span class="admin-mobile-stat__value">${Number(a.completed_workouts_count||0)}</span>
                    </div>
                    <div class="admin-mobile-stat">
                        <span class="admin-mobile-stat__label">\u041F\u0440\u0438\u0451\u043C\u044B \u043F\u0438\u0449\u0438</span>
                        <span class="admin-mobile-stat__value">${Number(a.total_meals_count||0)}</span>
                    </div>
                    <div class="admin-mobile-stat">
                        <span class="admin-mobile-stat__label">\u0411\u044B\u043B(\u0430)</span>
                        <span class="admin-mobile-stat__value" title="${n(E(a.last_seen_at))}">${n(S(a.last_seen_at))}</span>
                    </div>
                </div>
            </div>
        `},async viewUser(a){try{let t=await u.get(`/admin/users/${a}`,this.app.state.tokens.access);this.showUserModal(t)}catch(t){console.error("[Admin] User load error:",t),this.app.showToast(t?.data?.detail||t?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F","error")}},showUserModal(a){this.userModal&&(this._userModalKeydown&&document.removeEventListener("keydown",this._userModalKeydown),this.userModal.remove(),this.userModal=null,k());let t=this.app.state.user&&a.id===this.app.state.user.id,e=document.getElementById("modals")||document.body,s=this,i=document.createElement("div");i.className="admin-modal-backdrop";let r=document.createElement("div");r.className="admin-sheet",r.tabIndex=-1,r.setAttribute("role","dialog"),r.setAttribute("aria-modal","true"),r.setAttribute("aria-labelledby","admin-user-modal-title");let d=new Date().toISOString().split("T")[0],c=new Date(Date.now()+720*60*60*1e3).toISOString().split("T")[0];r.innerHTML=`
            <span class="admin-sheet__grabber" aria-hidden="true"></span>
            <div class="admin-sheet__head">
                <div class="flex items-start gap-3 min-w-0">
                    <span class="admin-avatar ${a.is_admin?"admin-avatar--admin":""}" style="width:44px;height:44px;flex-basis:44px;border-radius:14px;font-size:13px">
                        ${n(z(a.full_name,a.email))}
                    </span>
                    <div class="min-w-0">
                        <h2 id="admin-user-modal-title" class="admin-sheet__title">${a.full_name?.trim()?n(Q(a)):ya(a.email)}</h2>
                        <p class="admin-sheet__subtitle">${a.full_name?.trim()?ya(a.email):`ID ${a.id}`}</p>
                        <div class="admin-mobile-card__badges" style="margin-top:7px">${$a(a)}</div>
                    </div>
                </div>
                <button type="button" data-action="close-user-modal" class="admin-sheet__close" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">
                    ${l.close}
                </button>
            </div>

            <div class="admin-sheet__body">
                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435</h3>
                    <div class="admin-stat-tiles">
                        ${O("\u041F\u0440\u0438\u0451\u043C\u043E\u0432 \u043F\u0438\u0449\u0438",a.total_meals_count||0)}
                        ${O("\u0422\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A",a.completed_workouts_count||0)}
                        ${O("AI-\u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432",a.total_ai_requests||0,{accent:Number(a.total_ai_requests||0)>0})}
                        ${O("\u041A\u0432\u043E\u0442\u0430 \u0418\u0418 \u0441\u0435\u0433\u043E\u0434\u043D\u044F",a.meal_ai_daily_count||0)}
                    </div>
                    <div class="admin-facts admin-facts--compact">
                        ${I("\u0421\u043E\u0437\u0434\u0430\u043D\u043E \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043E\u043A",a.created_workouts_count||0)}
                        ${I("\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 AI-\u043F\u0440\u0438\u0451\u043C",S(a.last_meal_ai_date))}
                        ${I("\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 AI-\u0440\u0430\u0437\u0431\u043E\u0440 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0438",S(a.last_workout_ai_analysis_at))}
                        ${I("\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 AI-\u0440\u0430\u0437\u0431\u043E\u0440 \u043F\u0438\u0442\u0430\u043D\u0438\u044F",S(a.last_nutrition_ai_analysis_at))}
                    </div>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u0410\u043A\u043A\u0430\u0443\u043D\u0442</h3>
                    <div class="admin-fact-grid">
                        ${D("ID",a.id)}
                        ${D("\u0420\u043E\u043B\u044C",fa(a))}
                        ${D("\u0421\u0442\u0430\u0442\u0443\u0441",a.is_active?"\u0410\u043A\u0442\u0438\u0432\u0435\u043D":"\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D")}
                        ${D("PRO",ka(a))}
                        ${D("\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u044F\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C",E(a.last_seen_at),{wide:!0})}
                    </div>
                    <div class="admin-facts admin-facts--compact">
                        ${I("\u0421\u043E\u0437\u0434\u0430\u043D",E(a.created_at))}
                        ${I("\u041E\u0431\u043D\u043E\u0432\u043B\u0451\u043D",E(a.updated_at))}
                    </div>
                </section>

                ${t?`
                <section class="admin-sheet-section">
                    <p class="admin-muted text-xs" style="margin:0">\u042D\u0442\u043E \u0432\u0430\u0448 \u0430\u043A\u043A\u0430\u0443\u043D\u0442. \u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043E\u043C \u0438 \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u043E\u0439 \u0434\u043B\u044F \u043D\u0435\u0433\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E.</p>
                </section>
                `:`
                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u0414\u043E\u0441\u0442\u0443\u043F</h3>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button type="button" data-action="modal-toggle-active" data-user-id="${a.id}" data-active="${a.is_active}"
                                class="admin-btn ${a.is_active?"admin-btn--danger":"admin-btn--primary"} justify-center">
                            ${a.is_active?"\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C":"\u0410\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C"}
                        </button>
                        <button type="button" data-action="modal-toggle-admin" data-user-id="${a.id}" data-admin="${a.is_admin}"
                                class="admin-btn ${a.is_admin?"admin-btn--danger":"admin-btn--soft"} justify-center">
                            ${a.is_admin?"\u0421\u043D\u044F\u0442\u044C \u0430\u0434\u043C\u0438\u043D\u0430":"\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0430\u0434\u043C\u0438\u043D\u043E\u043C"}
                        </button>
                    </div>
                    <button type="button" data-action="modal-reset-quota" data-user-id="${a.id}"
                            class="admin-btn admin-btn--soft justify-center mt-2">
                        ${l.rotate} \u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C \u0418\u0418-\u043A\u0432\u043E\u0442\u0443
                    </button>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u041F\u043E\u0434\u043F\u0438\u0441\u043A\u0430 PRO</h3>
                    <div class="grid grid-cols-3 gap-2">
                        <button type="button" data-action="modal-premium-grant" data-user-id="${a.id}" data-days="7"
                                class="admin-btn admin-btn--primary justify-center">+7 \u0434\u043D\u0435\u0439</button>
                        <button type="button" data-action="modal-premium-grant" data-user-id="${a.id}" data-days="30"
                                class="admin-btn admin-btn--primary justify-center">+30 \u0434\u043D\u0435\u0439</button>
                        <button type="button" data-action="modal-premium-revoke" data-user-id="${a.id}"
                                class="admin-btn admin-btn--danger justify-center" ${a.is_premium?"":"disabled"}>\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C</button>
                    </div>
                    <div class="admin-field-grid mt-3">
                        <div class="admin-field">
                            <label for="custom-premium-start">\u0414\u0430\u0442\u0430 \u043D\u0430\u0447\u0430\u043B\u0430</label>
                            <input type="date" id="custom-premium-start" value="${d}" class="admin-input">
                        </div>
                        <div class="admin-field">
                            <label for="custom-premium-end">\u0414\u0430\u0442\u0430 \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F</label>
                            <input type="date" id="custom-premium-end" value="${c}" class="admin-input">
                        </div>
                        <div class="admin-field admin-field--wide">
                            <button type="button" data-action="modal-premium-grant-custom" data-user-id="${a.id}"
                                    class="admin-btn admin-btn--soft justify-center">\u0412\u044B\u0434\u0430\u0442\u044C \u043D\u0430 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0438\u043E\u0434</button>
                        </div>
                    </div>
                </section>
                `}
            </div>

            <div class="admin-sheet__foot">
                <button type="button" data-action="close-user-modal" class="admin-btn admin-btn--ghost flex-1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
            </div>
        `,i.appendChild(r),e.appendChild(i),this.userModal=i,this._userModalOpener=document.activeElement,A(),this._userModalBackdropClick=b=>{b.target===i&&s.closeUserModal()},i.addEventListener("click",this._userModalBackdropClick),this._userModalKeydown=b=>{b.key==="Escape"&&s.closeUserModal()},document.addEventListener("keydown",this._userModalKeydown),setTimeout(()=>{i.classList.add("is-open"),r.focus?.()},10)},closeUserModal(){let a=this.userModal;a&&(a.classList.remove("is-open"),setTimeout(()=>{this.userModal===a&&(a.remove(),this.userModal=null),k(),this._userModalKeydown&&(document.removeEventListener("keydown",this._userModalKeydown),this._userModalKeydown=null),this._userModalBackdropClick&&(a.removeEventListener("click",this._userModalBackdropClick),this._userModalBackdropClick=null),this._userModalOpener?.focus?.(),this._userModalOpener=null},180))},async toggleActive(a,t,{closeModal:e=!1}={}){if(await g.confirmModal({title:t?"\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F?":"\u0410\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F?",message:t?"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043F\u043E\u0442\u0435\u0440\u044F\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044E \u0434\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E\u0439 \u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u0438.":"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0441\u043D\u043E\u0432\u0430 \u0441\u043C\u043E\u0436\u0435\u0442 \u0432\u0445\u043E\u0434\u0438\u0442\u044C \u0432 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435.",confirmText:t?"\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C":"\u0410\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C",confirmClass:t?"bg-red-600 hover:bg-red-700 text-white shadow-md":"bg-lime-600 hover:bg-lime-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))try{await u.patch(`/admin/users/${a}/status`,{is_active:!t},this.app.state.tokens.access),this.app.showToast(t?"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D":"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u043D","success"),e&&this.closeUserModal(),await Promise.all([this.loadUsers(),this.loadStats()])}catch(i){console.error("[Admin] Toggle active error:",i),i?.status!==401&&i?.status!==403&&this.app.showToast(i?.data?.detail||i?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0441\u0442\u0430\u0442\u0443\u0441\u0430","error")}},async toggleAdmin(a,t,{closeModal:e=!1}={}){if(await g.confirmModal({title:t?"\u0421\u043D\u044F\u0442\u044C \u043F\u0440\u0430\u0432\u0430 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430?":"\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u043C?",message:t?"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043F\u043E\u0442\u0435\u0440\u044F\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u0438\u0432\u043D\u043E\u0439 \u043F\u0430\u043D\u0435\u043B\u0438.":"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442 \u043F\u043E\u043B\u043D\u044B\u0439 \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u0438\u0432\u043D\u043E\u0439 \u043F\u0430\u043D\u0435\u043B\u0438.",confirmText:t?"\u0421\u043D\u044F\u0442\u044C \u043F\u0440\u0430\u0432\u0430":"\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C",confirmClass:t?"bg-red-600 hover:bg-red-700 text-white shadow-md":"bg-indigo-600 hover:bg-indigo-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))try{await u.patch(`/admin/users/${a}/status`,{is_admin:!t},this.app.state.tokens.access),this.app.showToast(t?"\u041F\u0440\u0430\u0432\u0430 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430 \u0441\u043D\u044F\u0442\u044B":"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u043C","success"),e&&this.closeUserModal(),await Promise.all([this.loadUsers(),this.loadStats()])}catch(i){console.error("[Admin] Toggle admin error:",i),i?.status!==401&&i?.status!==403&&this.app.showToast(i?.data?.detail||i?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0440\u043E\u043B\u0438","error")}},async resetQuota(a,{closeModal:t=!1}={}){if(await g.confirmModal({title:"\u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C \u0418\u0418-\u043A\u0432\u043E\u0442\u0443?",message:"\u0421\u0447\u0451\u0442\u0447\u0438\u043A\u0438 AI \u0434\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0431\u0443\u0434\u0443\u0442 \u043E\u0431\u043D\u0443\u043B\u0435\u043D\u044B.",confirmText:"\u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C",confirmClass:"bg-red-600 hover:bg-red-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))try{await u.post(`/admin/users/${a}/reset-ai-quota`,null,this.app.state.tokens.access),this.app.showToast("\u041A\u0432\u043E\u0442\u0430 \u0418\u0418 \u0441\u0431\u0440\u043E\u0448\u0435\u043D\u0430","success"),t&&this.closeUserModal(),await Promise.all([this.loadUsers(),this.loadStats()])}catch(s){console.error("[Admin] Reset quota error:",s),s?.status!==401&&s?.status!==403&&this.app.showToast(s?.data?.detail||s?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u0441\u0431\u0440\u043E\u0441\u0430 \u043A\u0432\u043E\u0442\u044B","error")}},async updatePremium(a,t,e,{closeModal:s=!1}={}){if(t==="revoke"&&!await g.confirmModal({title:"\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C PRO?",message:"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0441\u0440\u0430\u0437\u0443 \u0432\u0435\u0440\u043D\u0451\u0442\u0441\u044F \u043A \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F\u043C Free.",confirmText:"\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C",confirmClass:"bg-red-600 hover:bg-red-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))return;let i={grant_7:"PRO \u0432\u044B\u0434\u0430\u043D \u043D\u0430 7 \u0434\u043D\u0435\u0439",grant_30:"PRO \u0432\u044B\u0434\u0430\u043D \u043D\u0430 30 \u0434\u043D\u0435\u0439",revoke:"PRO \u043E\u0442\u043E\u0437\u0432\u0430\u043D"};try{await u.patch(`/admin/users/${a}/premium`,{action:t,days:e??null},this.app.state.tokens.access),this.app.showToast(i[t]||"\u041F\u043E\u0434\u043F\u0438\u0441\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0430","success"),s&&this.closeUserModal(),await Promise.all([this.loadUsers(),this.loadStats()])}catch(r){console.error("[Admin] Premium update error:",r),r?.status!==401&&r?.status!==403&&this.app.showToast(r?.data?.detail||r?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0438","error")}},async updatePremiumCustom(a,t,e,{closeModal:s=!1}={}){try{await u.patch(`/admin/users/${a}/premium`,{action:"grant_custom",start_date:t,end_date:e},this.app.state.tokens.access),this.app.showToast(`PRO \u0432\u044B\u0434\u0430\u043D \u0434\u043E ${e}`,"success"),s&&this.closeUserModal(),await Promise.all([this.loadUsers(),this.loadStats()])}catch(i){console.error("[Admin] Premium custom update error:",i),i?.status!==401&&i?.status!==403&&this.app.showToast(i?.data?.detail||i?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0438","error")}}};var Ga={pro_request:"PRO \u0437\u0430\u043F\u0440\u043E\u0441",bug:"\u0411\u0430\u0433",question:"\u0412\u043E\u043F\u0440\u043E\u0441"};var J=a=>Ga[a]||a;var Y=a=>a==="resolved"?'<span class="admin-badge admin-badge--muted">\u0420\u0435\u0448\u0451\u043D</span>':'<span class="admin-badge admin-badge--ok">\u041D\u043E\u0432\u044B\u0439</span>',G=(a=[])=>(Array.isArray(a)?a:[]).map(t=>{if(t&&typeof t=="object"){let r=t.url||t.thumbnail_url;return{url:r,thumbnail_url:t.thumbnail_url||r}}if(typeof t!="string"||!t.trim())return null;let e=t.trim();if(/^https?:\/\//i.test(e))return{url:e,thumbnail_url:e};let i=`/${e.replace(/^\.\//,"").replace(/^\/+/,"")}`;return{url:i,thumbnail_url:i}}).filter(Boolean),W=a=>a?new Date(a).toLocaleString("ru-RU"):"\u2014",q=a=>a.email?.trim()||a.user_email?.trim()||"Email \u043D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D",xa=a=>a.email?.trim()?`\u0413\u043E\u0441\u0442\u044C \xB7 ${a.email}`:"\u0413\u043E\u0441\u0442\u044C",Sa=(a,t=90)=>{let e=String(a||"").replace(/\s+/g," ").trim();return e.length>t?`${e.slice(0,t)}\u2026`:e},Ta={async loadFeedback(){let a=this.container.querySelector("#admin-feedback-list");if(a){a.innerHTML='<div class="admin-surface"><div class="admin-empty"><span class="admin-skeleton" style="width:180px;height:12px"></span></div></div>';try{let t=this.buildFeedbackQuery(),e=await u.get(`/admin/feedback${t?`?${t}`:""}`,this.app.state.tokens.access);if(this.syncFilterUI(),this.state.feedback_total=e.total,this.state.feedback_total_pages=Math.ceil(e.total/e.page_size)||1,!e.items||e.items.length===0){a.innerHTML=`
                    <div class="admin-surface">
                        <div class="admin-empty">
                            ${l.feedback}
                            <p>\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0439 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E</p>
                            <span>\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u0435 \u043F\u043E\u0438\u0441\u043A \u0438\u043B\u0438 \u0441\u0431\u0440\u043E\u0441\u044C\u0442\u0435 \u0444\u0438\u043B\u044C\u0442\u0440\u044B.</span>
                        </div>
                    </div>
                `,this.renderFeedbackPagination();return}let s=e.items.map(r=>this.renderFeedbackRow(r)).join(""),i=e.items.map(r=>this.renderFeedbackCard(r)).join("");a.innerHTML=`
                <div class="admin-surface">
                    <div class="admin-table-wrap hidden md:block">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435</th>
                                    <th>\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F</th>
                                    <th>\u0421\u0442\u0430\u0442\u0443\u0441</th>
                                    <th>\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C</th>
                                    <th>\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u044F</th>
                                    <th>\u0421\u043E\u0437\u0434\u0430\u043D\u043E</th>
                                    <th class="text-right">\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F</th>
                                </tr>
                            </thead>
                            <tbody>${s}</tbody>
                        </table>
                    </div>
                    <div class="md:hidden admin-mobile-list">${i}</div>
                    <div class="admin-list-footer">
                        <span>\u0412\u0441\u0435\u0433\u043E: <strong>${e.total}</strong></span>
                        <span>\u0421\u0442\u0440\u0430\u043D\u0438\u0446\u0430 ${e.page} \u0438\u0437 ${this.state.feedback_total_pages}</span>
                    </div>
                </div>
            `,this.renderFeedbackPagination()}catch(t){console.error("[Admin] Feedback load error:",t),a.innerHTML=g.errorState("\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0439"),this.renderFeedbackPagination()}}},renderFeedbackRow(a){let t=G(a.images),e=a.user_email?`${a.user_email} (ID: ${a.user_id})`:xa(a);return`
            <tr>
                <td>
                    <div class="admin-user-cell">
                        <span class="admin-avatar">${l.feedback}</span>
                        <div class="min-w-0">
                            <span class="admin-user-cell__name" title="${n(a.message||"")}">
                                ${n(q(a))}
                            </span>
                            <span class="admin-user-cell__email" title="${n(a.message||"")}">
                                ${n(Sa(a.message))}
                            </span>
                        </div>
                    </div>
                </td>
                <td><span class="admin-badge admin-badge--muted">${n(J(a.category))}</span></td>
                <td>${Y(a.status)}</td>
                <td class="admin-muted">${n(e)}</td>
                <td>
                    ${t.length?`<span class="admin-badge admin-badge--muted">${l.image} ${t.length}</span>`:'<span class="admin-muted">\u2014</span>'}
                </td>
                <td class="admin-muted admin-nowrap">${n(W(a.created_at))}</td>
                <td>
                    <div class="admin-row-actions">
                        <button type="button" data-action="view-feedback" data-feedback-id="${a.id}"
                                class="admin-row-btn" title="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435 ${a.id}">
                            \u041E\u0442\u043A\u0440\u044B\u0442\u044C
                        </button>
                    </div>
                </td>
            </tr>
        `},renderFeedbackCard(a){let t=G(a.images),e=a.user_email||xa(a);return`
            <div class="admin-mobile-card">
                <div class="admin-mobile-card__top">
                    <span class="admin-avatar">${l.feedback}</span>
                    <div class="admin-mobile-card__body min-w-0">
                        <p class="admin-user-cell__name" title="${n(q(a))}">${n(q(a))}</p>
                        <p class="admin-user-cell__email" title="${n(a.message||"")}">${n(Sa(a.message,110))}</p>
                    </div>
                    <button type="button" data-action="view-feedback" data-feedback-id="${a.id}"
                            class="admin-icon-btn" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435 ${a.id}">
                        ${l.chevron}
                    </button>
                </div>
                <div class="admin-mobile-card__badges">
                    ${Y(a.status)}
                    <span class="admin-badge admin-badge--muted">${n(J(a.category))}</span>
                    ${t.length?`<span class="admin-badge admin-badge--muted">${l.image} ${t.length}</span>`:""}
                </div>
                <div class="admin-mobile-card__meta">
                    ${n(e)} \xB7 ${n(W(a.created_at))}
                </div>
                <div class="admin-mobile-actions">
                    <button type="button" data-action="update-feedback-status" data-feedback-id="${a.id}"
                            data-status="${a.status==="new"?"resolved":"new"}"
                            class="admin-btn ${a.status==="new"?"admin-btn--primary":"admin-btn--soft"}">
                        ${a.status==="new"?"\u0420\u0435\u0448\u0435\u043D\u043E":"\u0412 \u043D\u043E\u0432\u044B\u0435"}
                    </button>
                    ${a.user_id&&a.category==="pro_request"&&a.status!=="resolved"?`
                        <button type="button" data-action="grant-pro-from-feedback" data-feedback-id="${a.id}" data-user-id="${a.user_id}"
                                class="admin-btn admin-btn--soft">
                            \u0412\u044B\u0434\u0430\u0442\u044C PRO
                        </button>
                    `:""}
                </div>
            </div>
        `},openFeedbackDetailModal(a){this.feedbackModal&&(this._feedbackModalKeydown&&document.removeEventListener("keydown",this._feedbackModalKeydown),this.feedbackModal.remove(),this.feedbackModal=null,k());let t=document.getElementById("modals")||document.body,e=this,s=G(a.images),i=n(JSON.stringify(s)),r=document.createElement("div");r.className="admin-modal-backdrop";let d=document.createElement("div");d.className="admin-sheet",d.tabIndex=-1,d.setAttribute("role","dialog"),d.setAttribute("aria-modal","true"),d.setAttribute("aria-labelledby","admin-feedback-modal-title"),d.innerHTML=`
            <span class="admin-sheet__grabber" aria-hidden="true"></span>
            <div class="admin-sheet__head">
                <div class="flex items-start gap-3 min-w-0">
                    <span class="admin-avatar admin-avatar--admin" style="width:42px;height:42px;flex-basis:42px">
                        ${l.feedback}
                    </span>
                    <div class="min-w-0">
                        <h2 id="admin-feedback-modal-title" class="admin-sheet__title">\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435 #${a.id}</h2>
                        <p class="admin-sheet__subtitle">${n(q(a))}</p>
                        <div class="admin-mobile-card__badges" style="margin-top:7px">
                            <span data-status-badge>${Y(a.status)}</span>
                            <span class="admin-badge admin-badge--muted">${n(J(a.category))}</span>
                        </div>
                    </div>
                </div>
                <button type="button" data-action="close-feedback-modal" class="admin-sheet__close" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">
                    ${l.close}
                </button>
            </div>

            <div class="admin-sheet__body">
                <section class="admin-sheet-section">
                    <div class="admin-facts">
                        <div class="admin-fact">
                            <span class="admin-fact__label">\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C</span>
                            <span class="admin-fact__value">${a.user_email?`${n(a.user_email)} (ID: ${a.user_id})`:"\u0413\u043E\u0441\u0442\u044C"}</span>
                        </div>
                        <div class="admin-fact">
                            <span class="admin-fact__label">Email</span>
                            <span class="admin-fact__value">${n(q(a))}</span>
                        </div>
                        <div class="admin-fact">
                            <span class="admin-fact__label">\u0421\u043E\u0437\u0434\u0430\u043D\u043E</span>
                            <span class="admin-fact__value">${n(W(a.created_at))}</span>
                        </div>
                    </div>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435</h3>
                    <p class="text-sm whitespace-pre-wrap" style="color:inherit;line-height:1.6">${n(a.message)}</p>
                </section>

                ${s.length?`
                <section class="admin-sheet-section" data-images="${i}">
                    <h3 class="admin-sheet-section__title">\u0421\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u044B (${s.length})</h3>
                    <div class="admin-image-grid">
                        ${s.map(c=>`
                            <button type="button" data-action="view-full-image" data-url="${n(c.url)}"
                                    class="admin-image-tile" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435">
                                <img src="${n(c.thumbnail_url||c.url)}" alt="\u0421\u043A\u0440\u0438\u043D\u0448\u043E\u0442 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F"
                                     loading="lazy">
                            </button>
                        `).join("")}
                    </div>
                </section>
                `:""}

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F</h3>
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="update-feedback-status" data-feedback-id="${a.id}" data-status="resolved"
                                class="admin-btn admin-btn--primary justify-center" ${a.status==="resolved"?"disabled":""}>
                            ${l.check} \u041E\u0442\u043C\u0435\u0442\u0438\u0442\u044C \u043A\u0430\u043A \u0440\u0435\u0448\u0451\u043D\u043D\u043E\u0435
                        </button>
                        <button type="button" data-action="update-feedback-status" data-feedback-id="${a.id}" data-status="new"
                                class="admin-btn admin-btn--soft justify-center" ${a.status==="new"?"disabled":""}>
                            \u0412\u0435\u0440\u043D\u0443\u0442\u044C \u0432 \u043D\u043E\u0432\u044B\u0435
                        </button>
                        ${a.user_id&&a.category==="pro_request"&&a.status!=="resolved"?`
                            <button type="button" data-action="grant-pro-from-feedback" data-feedback-id="${a.id}" data-user-id="${a.user_id}"
                                    class="admin-btn admin-btn--soft justify-center">
                                ${l.shield} \u0412\u044B\u0434\u0430\u0442\u044C PRO \u0438 \u043E\u0442\u043C\u0435\u0442\u0438\u0442\u044C \u0440\u0435\u0448\u0451\u043D\u043D\u044B\u043C
                            </button>
                        `:""}
                    </div>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">\u041E\u0442\u0432\u0435\u0442 \u043F\u043E email</h3>
                    <textarea id="admin-feedback-reply-text" rows="4" class="admin-textarea"
                              placeholder="\u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u043E\u0442\u0432\u0435\u0442 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044E\u2026"></textarea>
                    <button type="button" data-action="send-feedback-reply" data-feedback-id="${a.id}"
                            class="admin-btn admin-btn--primary justify-center mt-2">
                        ${l.feedback} \u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043E\u0442\u0432\u0435\u0442
                    </button>
                </section>
            </div>

            <div class="admin-sheet__foot">
                <button type="button" data-action="close-feedback-modal" class="admin-btn admin-btn--ghost flex-1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
            </div>
        `,r.appendChild(d),t.appendChild(r),this.feedbackModal=r,this._feedbackModalOpener=document.activeElement,d.querySelectorAll(".admin-image-tile img").forEach(c=>{c.addEventListener("error",()=>{c.closest(".admin-image-tile")?.classList.add("is-broken"),c.remove()},{once:!0})}),A(),this._feedbackModalBackdropClick=c=>{c.target===r&&e.closeFeedbackModal()},r.addEventListener("click",this._feedbackModalBackdropClick),this._feedbackModalKeydown=c=>{c.key==="Escape"&&e.closeFeedbackModal()},document.addEventListener("keydown",this._feedbackModalKeydown),setTimeout(()=>{r.classList.add("is-open"),d.focus?.()},10)},closeFeedbackModal(){let a=this.feedbackModal;a&&(a.classList.remove("is-open"),setTimeout(()=>{this.feedbackModal===a&&(a.remove(),this.feedbackModal=null),k(),this._feedbackModalKeydown&&(document.removeEventListener("keydown",this._feedbackModalKeydown),this._feedbackModalKeydown=null),this._feedbackModalBackdropClick&&(a.removeEventListener("click",this._feedbackModalBackdropClick),this._feedbackModalBackdropClick=null),this._feedbackModalOpener?.focus?.(),this._feedbackModalOpener=null},180))},async updateFeedback(a,t,{closeModal:e=!1}={}){try{await u.patch(`/admin/feedback/${a}`,t,this.app.state.tokens.access),this.app.showToast("\u041E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u043E","success"),e&&this.closeFeedbackModal(),await Promise.all([this.loadFeedback(),this.loadStats()])}catch(s){console.error("[Admin] Feedback update error:",s),s?.status!==401&&s?.status!==403&&this.app.showToast(s?.data?.detail||s?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F","error")}},async sendFeedbackReply(a,t){let e=this.feedbackModal?.querySelector('[data-action="send-feedback-reply"]');e&&(e.disabled=!0,e.classList.add("opacity-60"));try{await u.post(`/admin/feedback/${a}/reply`,{reply_text:t},this.app.state.tokens.access),this.app.showToast("\u041E\u0442\u0432\u0435\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D \u043F\u043E email","success");let s=this.feedbackModal?.querySelector("#admin-feedback-reply-text");s&&(s.value="");let i=this.feedbackModal?.querySelector("[data-status-badge]");i&&(i.innerHTML='<span class="admin-badge admin-badge--muted">\u0420\u0435\u0448\u0451\u043D</span>'),await Promise.all([this.loadFeedback(),this.loadStats()])}catch(s){console.error("[Admin] Feedback reply error:",s),s?.status!==401&&s?.status!==403&&this.app.showToast(s?.data?.detail||s?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u043E\u0442\u0432\u0435\u0442\u0430","error")}finally{e&&(e.disabled=!1,e.classList.remove("opacity-60"))}},async grantProFromFeedback(a,t){if(await g.confirmModal({title:"\u0412\u044B\u0434\u0430\u0442\u044C PRO?",message:"\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044E \u0431\u0443\u0434\u0435\u0442 \u0432\u044B\u0434\u0430\u043D PRO \u0441\u0442\u0430\u0442\u0443\u0441, \u0430 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043C\u0435\u0447\u0435\u043D\u043E \u043A\u0430\u043A \u0440\u0435\u0448\u0451\u043D\u043D\u043E\u0435. \u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C?",confirmText:"\u0412\u044B\u0434\u0430\u0442\u044C PRO",confirmClass:"bg-primary-600 hover:bg-primary-700 text-white shadow-md",cancelText:"\u041E\u0442\u043C\u0435\u043D\u0430"}))try{await u.patch(`/admin/feedback/${a}`,{status:"resolved",grant_pro:!0},this.app.state.tokens.access),this.app.showToast("PRO \u0432\u044B\u0434\u0430\u043D, \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043C\u0435\u0447\u0435\u043D\u043E \u043A\u0430\u043A \u0440\u0435\u0448\u0451\u043D\u043D\u043E\u0435","success"),this.closeFeedbackModal(),await Promise.all([this.loadFeedback(),this.loadStats()])}catch(e){console.error("[Admin] Grant PRO from feedback error:",e),e?.status!==401&&e?.status!==403&&this.app.showToast(e?.data?.detail||e?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u044B\u0434\u0430\u0447\u0438 PRO","error")}}};var La={openFullScreenImage(a,t=[]){let e=(Array.isArray(t)?t:[]).map(d=>typeof d=="string"?{url:d}:d).filter(d=>d&&d.url);if(!e.length)return;this.imageViewer&&(document.removeEventListener("keydown",this._imageViewerKeydown),this.imageViewer.remove(),this.imageViewer=null,this._imageViewerKeydown=null,k());let s=e.findIndex(d=>d.url===a);s===-1&&(s=0);let i=document.getElementById("modals")||document.body,r=document.createElement("div");r.className="admin-lightbox",r.tabIndex=-1,r.setAttribute("role","dialog"),r.setAttribute("aria-modal","true"),r.setAttribute("aria-label","\u041F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F"),r.innerHTML=`
            <button type="button" data-action="close-fullscreen-image" class="admin-lightbox__close" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">
                ${l.close}
            </button>
            ${e.length>1?`
                <button type="button" data-action="prev-fullscreen-image" class="admin-lightbox__nav admin-lightbox__nav--prev" aria-label="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0435\u0435 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435">
                    ${l.back}
                </button>
                <button type="button" data-action="next-fullscreen-image" class="admin-lightbox__nav admin-lightbox__nav--next" aria-label="\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0435 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435">
                    ${l.chevron}
                </button>
            `:""}
            <div class="admin-lightbox__stage">
                <img src="${n(e[s].url)}" alt="\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F" class="admin-lightbox__image">
                ${e.length>1?`<span class="admin-lightbox__counter">${s+1} / ${e.length}</span>`:""}
            </div>
        `,i.appendChild(r),this.imageViewer=r,this._imageViewerOpener=document.activeElement,this._imageViewerState={images:e,index:s},A(),this._imageViewerBackdropClick=d=>{d.target===r&&this.closeFullScreenImage()},r.addEventListener("click",this._imageViewerBackdropClick),this._imageViewerKeydown=d=>{d.key==="Escape"&&this.closeFullScreenImage(),d.key==="ArrowLeft"&&this.stepFullScreenImage(-1),d.key==="ArrowRight"&&this.stepFullScreenImage(1)},document.addEventListener("keydown",this._imageViewerKeydown),setTimeout(()=>{r.classList.add("is-open"),r.focus?.()},10)},stepFullScreenImage(a){let t=this._imageViewerState;if(!t||t.images.length<2)return;t.index=(t.index+a+t.images.length)%t.images.length;let e=t.images[t.index],s=this.imageViewer?.querySelector(".admin-lightbox__image");s&&(s.src=e.url);let i=this.imageViewer?.querySelector(".admin-lightbox__counter");i&&(i.textContent=`${t.index+1} / ${t.images.length}`)},closeFullScreenImage(){let a=this.imageViewer;a&&(a.classList.remove("is-open"),setTimeout(()=>{this.imageViewer===a&&(a.remove(),this.imageViewer=null),k(),this._imageViewerKeydown&&(document.removeEventListener("keydown",this._imageViewerKeydown),this._imageViewerKeydown=null),this._imageViewerBackdropClick&&(a.removeEventListener("click",this._imageViewerBackdropClick),this._imageViewerBackdropClick=null),this._imageViewerOpener?.focus?.(),this._imageViewerOpener=null,this._imageViewerState=null},160))}};var Wa=`
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 2v20M4.2 6.5l15.6 9M19.8 6.5 4.2 15.5"/>
        <path d="M9.5 4 12 6.5 14.5 4M9.5 20 12 17.5 14.5 20M4.2 10.8 6.6 9.1 5.7 6.4M19.8 13.2l-2.4 1.7.9 2.7M4.2 13.2l2.4 1.7-.9 2.7M19.8 10.8l-2.4-1.7.9-2.7"/>
    </svg>
`,Xa=()=>`
    <div class="admin-feature-card admin-feature-card--skeleton" aria-hidden="true">
        <span class="admin-skeleton admin-feature-card__icon-skeleton"></span>
        <div class="admin-feature-card__body">
            <span class="admin-skeleton" style="display:block;width:150px;height:11px"></span>
            <span class="admin-skeleton" style="display:block;width:72%;height:9px;margin-top:6px"></span>
        </div>
        <span class="admin-skeleton" style="width:44px;height:26px;border-radius:999px"></span>
    </div>
`,Aa={async loadFeatureFlags(){let a=this.container?.querySelector("#admin-feature-flag");if(a){this.state.features||(a.innerHTML=Xa());try{let t=await u.getFresh("/admin/features",this.app.state.tokens.access);this.state.features=t,a.innerHTML=this.renderFeatureFlags(t),this.bindFeatureFlagToggles()}catch(t){console.error("[Admin] Feature flags load error:",t),a.innerHTML=""}}},bindFeatureFlagToggles(){let a=this.container?.querySelector("#admin-feature-flag");a&&a.querySelectorAll('[data-action="toggle-flag"]').forEach(t=>{t.onclick=()=>this.toggleFlag(t.dataset.key,t.dataset.enabled==="true",t)})},async toggleFlag(a,t,e){if(!(!a||!e||e.disabled)){e.disabled=!0;try{let s=await u.patch(`/admin/features/${encodeURIComponent(a)}`,{enabled:!t},this.app.state.tokens.access);this.state.features=s;let i=this.container?.querySelector("#admin-feature-flag");i&&(i.innerHTML=this.renderFeatureFlags(s),this.bindFeatureFlagToggles()),this.app.showToast("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430","success")}catch(s){console.error("[Admin] Feature flag toggle error:",s),e.disabled=!1,this.app.showToast(s?.data?.detail||s?.message||"\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0443","error")}}},renderFeatureFlags(a){let t=!!a?.new_year_enabled,s=[["food_clarification_enabled","\u0423\u0442\u043E\u0447\u043D\u044F\u044E\u0449\u0438\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u044B","\u0418\u0418 \u0437\u0430\u0434\u0430\u0451\u0442 \u043E\u0434\u0438\u043D \u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u0432\u043E\u043F\u0440\u043E\u0441 \u043E \u0441\u043A\u0440\u044B\u0442\u043E\u043C \u0441\u043E\u0441\u0442\u0430\u0432\u0435, \u0435\u0441\u043B\u0438 \u043E\u0442\u0432\u0435\u0442 \u0441\u0438\u043B\u044C\u043D\u043E \u043C\u0435\u043D\u044F\u0435\u0442 \u041A\u0411\u0416\u0423."],["food_habits_enabled","\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u0440\u0438\u0432\u044B\u0447\u0435\u043A","\u0417\u0430\u043F\u043E\u043C\u0438\u043D\u0430\u0435\u0442 \u0447\u0430\u0441\u0442\u044B\u0435 \u0431\u043B\u044E\u0434\u0430 \u0438 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D\u043D\u044B\u0435 \u0441\u0432\u043E\u0439\u0441\u0442\u0432\u0430 (\u0436\u0438\u0440\u043D\u043E\u0441\u0442\u044C, \u0441\u043F\u043E\u0441\u043E\u0431 \u0433\u043E\u0442\u043E\u0432\u043A\u0438)."],["food_completeness_enabled","\u041F\u043E\u043B\u043D\u043E\u0442\u0430 \u0434\u043D\u0435\u0432\u043D\u0438\u043A\u0430","\u041C\u044F\u0433\u043A\u043E \u043E\u0442\u043C\u0435\u0447\u0430\u0435\u0442 \u0434\u043D\u0438, \u0433\u0434\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043E \u043C\u0430\u043B\u043E \u0435\u0434\u044B, \u0438 \u043D\u0435 \u0443\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0438\u0445 \u0432 \u0441\u0440\u0435\u0434\u043D\u0438\u0445."],["food_insights_enabled","\u0418\u043D\u0441\u0430\u0439\u0442\u044B \u0438 \u043F\u043E\u0445\u0432\u0430\u043B\u0430","\u041A\u0430\u0440\u0442\u043E\u0447\u043A\u0430 \xAB\u041F\u0440\u0438\u0432\u044B\u0447\u043A\u0438\xBB: \u043F\u043E\u0445\u0432\u0430\u043B\u0430 \u0437\u0430 \u0445\u043E\u0440\u043E\u0448\u0438\u0435 \u043F\u0440\u0438\u0432\u044B\u0447\u043A\u0438 \u0438 \u0440\u0430\u0437\u0431\u043E\u0440 \u043F\u043E\u0432\u0442\u043E\u0440\u044F\u044E\u0449\u0438\u0445\u0441\u044F \u043F\u0440\u043E\u0441\u0447\u0451\u0442\u043E\u0432."]].map(([i,r,d])=>{let c=!!a?.[i];return`
                <section class="admin-feature-card" aria-label="${r}">
                    <div class="admin-feature-card__body">
                        <p class="admin-feature-card__title">${r}</p>
                        <p class="admin-feature-card__hint">${d}</p>
                    </div>
                    <div class="admin-feature-card__control">
                        <span class="admin-feature-card__state ${c?"is-on":""}">${c?"\u0412\u043A\u043B\u044E\u0447\u0435\u043D\u043E":"\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043E"}</span>
                        <button type="button" role="switch" aria-checked="${c}" aria-label="${r}"
                                data-action="toggle-flag" data-key="${i}" data-enabled="${c}" class="admin-switch">
                            <span class="admin-switch__thumb" aria-hidden="true"></span>
                        </button>
                    </div>
                </section>`}).join("");return`
            <section class="admin-feature-card" aria-label="\u041D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0435\u0435 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435">
                <span class="admin-feature-card__icon" aria-hidden="true">${Wa}</span>
                <div class="admin-feature-card__body">
                    <p class="admin-feature-card__title">\u041D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0435\u0435 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435</p>
                    <p class="admin-feature-card__hint">\u0421\u043D\u0435\u0433 \u043D\u0430 \u044D\u043A\u0440\u0430\u043D\u0430\u0445, \u0433\u0438\u0440\u043B\u044F\u043D\u0434\u0430 \u0438 \u0448\u0430\u043F\u043A\u0430 \u043D\u0430 \u043A\u0430\u0440\u0442\u0435 \u043C\u044B\u0448\u0446. \u0412\u044B\u043A\u043B\u044E\u0447\u0438\u0442\u0435, \u0447\u0442\u043E\u0431\u044B \u0443\u0431\u0440\u0430\u0442\u044C \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435 \u0443 \u0432\u0441\u0435\u0445 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439.</p>
                </div>
                <div class="admin-feature-card__control">
                    <span class="admin-feature-card__state ${t?"is-on":""}">${t?"\u0412\u043A\u043B\u044E\u0447\u0435\u043D\u043E":"\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043E"}</span>
                    <button type="button" role="switch" aria-checked="${t}" aria-label="\u041D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0435\u0435 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435"
                            data-action="toggle-new-year" class="admin-switch">
                        <span class="admin-switch__thumb" aria-hidden="true"></span>
                    </button>
                </div>
            </section>
            ${s}
        `},async toggleNewYear(){let a=this.container?.querySelector("#admin-feature-flag"),t=a?.querySelector('[data-action="toggle-new-year"]');if(!a||!t||t.disabled)return;let e=!!this.state.features?.new_year_enabled;t.disabled=!0;try{let s=await u.patch("/admin/features/new-year",{enabled:!e},this.app.state.tokens.access);this.state.features=s,a.innerHTML=this.renderFeatureFlags(s),this.bindFeatureFlagToggles(),Z.setEnabled(!!s?.new_year_enabled,{persist:!0}),this.app.showToast(s?.new_year_enabled?"\u041D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0435\u0435 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0434\u043B\u044F \u0432\u0441\u0435\u0445":"\u041D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0435\u0435 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435 \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0434\u043B\u044F \u0432\u0441\u0435\u0445","success")}catch(s){console.error("[Admin] New Year toggle error:",s),t.disabled=!1,this.app.showToast(s?.data?.detail||s?.message||"\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0443","error")}}};var o={app:null,container:null,userModal:null,feedbackModal:null,imageViewer:null,_errorDetailsText:new Map,state:{activeTab:"users",search:"",feedback_search:"",is_active:null,is_admin:null,feedback_status:null,feedback_category:null,page:1,page_size:20,total:0,total_pages:1,feedback_total:0,feedback_page:1,feedback_total_pages:1,analyticsDays:14,analytics:null,aiDays:14,ai:null,errorsSearch:"",errorsSource:"",errorsKind:"",errorsDays:"",errorsPage:1,errorsTotal:0,errorsTotalPages:1,errorsData:null,expandedErrors:new Set,stats:null,features:null}};Object.assign(o,la,ca,ma,pa,ua,ba,_a,Ma,Ta,La,Aa);document.addEventListener("click",async a=>{let t=a.target.closest("[data-action]")?.dataset.action;if(t){if(t==="admin-tab"){let s=a.target.closest('[data-action="admin-tab"]').dataset.tab;s&&s!==o.state.activeTab&&o.switchTab(s);return}if(t==="admin-open-ai"){o.switchTab("ai");return}if(t==="admin-back"){o.app.showPage("profile");return}if(t==="admin-refresh"){o.refreshAll();return}if(t==="toggle-new-year"){o.toggleNewYear();return}if(t==="admin-search-clear"){o.clearUserSearch();return}if(t==="admin-feedback-search-clear"){o.clearFeedbackSearch();return}if(t==="admin-errors-search-clear"){o.clearErrorsSearch();return}if(t==="admin-errors-prev-page"){a.target.closest('[data-action="admin-errors-prev-page"]').disabled||o.prevErrorsPage();return}if(t==="admin-errors-next-page"){a.target.closest('[data-action="admin-errors-next-page"]').disabled||o.nextErrorsPage();return}if(t==="admin-errors-source-chip"){let e=a.target.closest('[data-action="admin-errors-source-chip"]');o.setErrorsSource(e.dataset.source||"");return}if(t==="admin-errors-kind-chip"){let e=a.target.closest('[data-action="admin-errors-kind-chip"]');o.setErrorsKind(e.dataset.kind||"");return}if(t==="admin-errors-reset-filters"){o.resetErrorFilters();return}if(t==="admin-clear-errors-old"){o.clearOldErrors();return}if(t==="toggle-error-details"){let e=a.target.closest('[data-action="toggle-error-details"]');o.toggleErrorDetails(parseInt(e.dataset.errorId,10));return}if(t==="copy-error-details"){let e=a.target.closest('[data-action="copy-error-details"]');o.copyErrorDetails(parseInt(e.dataset.errorId,10));return}if(t==="delete-error"){let e=a.target.closest('[data-action="delete-error"]');o.deleteError(parseInt(e.dataset.errorId,10));return}if(t==="toggle-active"){let e=a.target.closest('[data-action="toggle-active"]');o.toggleActive(parseInt(e.dataset.userId),e.dataset.active==="true")}if(t==="toggle-admin"){let e=a.target.closest('[data-action="toggle-admin"]');o.toggleAdmin(parseInt(e.dataset.userId),e.dataset.admin==="true")}if(t==="reset-quota"){let e=a.target.closest('[data-action="reset-quota"]');o.resetQuota(parseInt(e.dataset.userId))}if(t==="view-user"){a.preventDefault();let e=a.target.closest('[data-action="view-user"]');o.viewUser(parseInt(e.dataset.userId))}if(t==="close-user-modal"&&o.closeUserModal(),t==="modal-toggle-active"){let e=a.target.closest('[data-action="modal-toggle-active"]');o.toggleActive(parseInt(e.dataset.userId),e.dataset.active==="true",{closeModal:!0})}if(t==="modal-toggle-admin"){let e=a.target.closest('[data-action="modal-toggle-admin"]');o.toggleAdmin(parseInt(e.dataset.userId),e.dataset.admin==="true",{closeModal:!0})}if(t==="modal-reset-quota"){let e=a.target.closest('[data-action="modal-reset-quota"]');o.resetQuota(parseInt(e.dataset.userId),{closeModal:!0})}if(t==="modal-premium-grant"){let e=a.target.closest('[data-action="modal-premium-grant"]'),s=parseInt(e.dataset.days);o.updatePremium(parseInt(e.dataset.userId),`grant_${s}`,s,{closeModal:!0})}if(t==="modal-premium-grant-custom"){let e=a.target.closest('[data-action="modal-premium-grant-custom"]'),s=parseInt(e.dataset.userId),i=document.getElementById("custom-premium-start"),r=document.getElementById("custom-premium-end"),d=i?i.value:"",c=r?r.value:"";if(!d||!c){o.app.showToast("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043D\u0430\u0447\u0430\u043B\u044C\u043D\u0443\u044E \u0438 \u043A\u043E\u043D\u0435\u0447\u043D\u0443\u044E \u0434\u0430\u0442\u044B","error");return}if(d>c){o.app.showToast("\u041D\u0430\u0447\u0430\u043B\u044C\u043D\u0430\u044F \u0434\u0430\u0442\u0430 \u043D\u0435 \u043C\u043E\u0436\u0435\u0442 \u0431\u044B\u0442\u044C \u043F\u043E\u0437\u0436\u0435 \u043A\u043E\u043D\u0435\u0447\u043D\u043E\u0439","error");return}o.updatePremiumCustom(s,d,c,{closeModal:!0})}if(t==="modal-premium-revoke"){let e=a.target.closest('[data-action="modal-premium-revoke"]');o.updatePremium(parseInt(e.dataset.userId),"revoke",null,{closeModal:!0})}if(t==="admin-reset-filters"&&o.resetFilters(),t==="admin-prev-page"&&(a.target.closest('[data-action="admin-prev-page"]').disabled||o.prevPage()),t==="admin-next-page"&&(a.target.closest('[data-action="admin-next-page"]').disabled||o.nextPage()),t==="admin-feedback-prev-page"&&(a.target.closest('[data-action="admin-feedback-prev-page"]').disabled||o.prevFeedbackPage()),t==="admin-feedback-next-page"&&(a.target.closest('[data-action="admin-feedback-next-page"]').disabled||o.nextFeedbackPage()),t==="view-feedback"){a.preventDefault();let e=a.target.closest('[data-action="view-feedback"]'),s=parseInt(e.dataset.feedbackId);try{let i=await u.get(`/admin/feedback/${s}`,o.app.state.tokens.access);o.openFeedbackDetailModal(i)}catch(i){console.error("[Admin] Feedback load error:",i),o.app.showToast(i?.data?.detail||i?.message||"\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F","error")}}if(t==="view-feedback-images"){let e=a.target.closest('[data-action="view-feedback-images"]'),s=JSON.parse(e.dataset.images||"[]").map(i=>typeof i=="string"?{url:i}:i);s.length>0&&o.openFullScreenImage(s[0].url,s)}if(t==="view-full-image"){let e=a.target.closest('[data-action="view-full-image"]'),s=e.dataset.url,i=e.closest("[data-images]")?.dataset.images,r=i?JSON.parse(i):[{url:s}];o.openFullScreenImage(s,r)}if(t==="close-fullscreen-image"&&o.closeFullScreenImage(),t==="prev-fullscreen-image"&&o.stepFullScreenImage(-1),t==="next-fullscreen-image"&&o.stepFullScreenImage(1),t==="close-feedback-modal"&&o.closeFeedbackModal(),t==="update-feedback-status"){let e=a.target.closest('[data-action="update-feedback-status"]'),s=parseInt(e.dataset.feedbackId),i=e.dataset.status;o.updateFeedback(s,{status:i},{closeModal:!!e.closest(".admin-sheet")})}if(t==="grant-pro-from-feedback"){let e=a.target.closest('[data-action="grant-pro-from-feedback"]'),s=parseInt(e.dataset.feedbackId),i=parseInt(e.dataset.userId);o.grantProFromFeedback(s,i)}if(t==="send-feedback-reply"){let e=a.target.closest('[data-action="send-feedback-reply"]'),s=parseInt(e.dataset.feedbackId),i=o.feedbackModal?.querySelector("#admin-feedback-reply-text"),r=i?i.value.trim():"";if(!r){i?.focus();return}o.sendFeedbackReply(s,r)}t==="admin-feedback-reset-filters"&&o.resetFeedbackFilters()}});document.addEventListener("keydown",a=>{a.key==="Enter"&&a.target.closest("#admin-search")&&(a.preventDefault(),o.applySearch()),a.key==="Enter"&&a.target.closest("#admin-feedback-search")&&(a.preventDefault(),o.applyFeedbackSearch()),a.key==="Enter"&&a.target.closest("#admin-errors-search")&&(a.preventDefault(),o.state.errorsSearch=a.target.value.trim(),o.state.errorsPage=1,o.loadErrors())});var Ea=null;document.addEventListener("input",a=>{(a.target.id==="admin-search"||a.target.id==="admin-feedback-search"||a.target.id==="admin-errors-search")&&(o.syncSearchClearButtons(),a.target.id==="admin-errors-search"&&o.syncErrorsFilterUI(),clearTimeout(Ea),Ea=setTimeout(()=>{a.target.id==="admin-search"?(o.state.search=a.target.value.trim(),o.state.page=1,o.loadUsers()):a.target.id==="admin-feedback-search"?(o.state.feedback_search=a.target.value.trim(),o.state.feedback_page=1,o.loadFeedback()):a.target.id==="admin-errors-search"&&(o.state.errorsSearch=a.target.value.trim(),o.state.errorsPage=1,o.loadErrors())},350))});document.addEventListener("change",a=>{let t=a.target.closest('[data-action="admin-filter"]');t&&o.applyFilter(t.dataset.filter,t.value);let e=a.target.closest('[data-action="admin-feedback-filter"]');e&&o.applyFeedbackFilter(e.dataset.filter,e.value);let s=a.target.closest('[data-action="admin-analytics-range"]');s&&o.setAnalyticsRange(s.value);let i=a.target.closest('[data-action="admin-ai-range"]');i&&o.setAiRange(i.value);let r=a.target.closest('[data-action="admin-errors-filter"]');r&&o.applyErrorsFilter(r.dataset.filter,r.value)});export{o as Admin};
