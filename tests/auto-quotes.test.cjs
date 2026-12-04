'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const A=require('../src/auto-quotes.js');
const {MarketQuoteService,httpError,retryAfter}=require('../market-quotes.cjs');
const {MarketPreferences,defaults,normalize}=require('../market-preferences.cjs');
const time=s=>Date.parse(`2026-11-20T${s}+08:00`);
const row=key=>{const f=Array(32).fill('');Object.assign(f,{1:'Test ETF',2:key.slice(2),3:'0.793',30:'20261120100000'});return `v_${key}="${f.join('~')}";`;};
function service(options={}){let clock=time('10:00:00');const calls=[];const instance=new MarketQuoteService({now:()=>new Date(clock),random:()=>0,preferences:{...defaults(),autoEnabled:true},request:async(p,keys)=>{calls.push(p.source);return keys.map(row).join('');},...options});return {s:instance,calls,setTime:t=>{clock=t;}};}
function loop(options={}){let clock=time('10:00:00'),status={...defaults(),autoEnabled:true},callback=null,refreshes=0,ready=true,eligible=true;const q=new A.Loop({getStatus:()=>status,isEligible:()=>eligible,isReady:()=>ready,now:()=>clock,random:()=>0,setTimer:fn=>{callback=fn;return 1;},clearTimer:()=>{callback=null;},refresh:async()=>{refreshes++;},...options});return {q,setTime:t=>{clock=t;},status,next:()=>callback,fire:()=>{const fn=callback;callback=null;return fn();},count:()=>refreshes,setReady:v=>{ready=v;},setEligible:v=>{eligible=v;}};}
test('normal interval includes 60 and 90 seconds',()=>{assert.equal(A.randomDelay(()=>0),60000);assert.equal(A.randomDelay(()=>.999999),90000);for(let i=0;i<100;i++){const d=A.randomDelay();assert.ok(d>=60000&&d<=90000);}});
test('fast interval spans 30 to 60 seconds without changing the standard default',()=>{
 assert.equal(A.randomDelay(()=>0,'fast'),30000);
 assert.equal(A.randomDelay(()=>.999999,'fast'),60000);
 assert.equal(A.plan(time('11:29:30'),0,()=>0,'fast'),time('13:00:30'));
});
test('switching intervals reschedules without removing failure cooldown',()=>{
 const h=service();h.s.configureInterval('fast');
 assert.equal(h.s.status().interval,'fast');assert.equal(h.s.status().nextAllowedAt,time('10:00:30'));
 h.s.configureInterval('standard');assert.equal(h.s.status().nextAllowedAt,time('10:01:00'));
 h.s.preferences.failures=1;h.s.preferences.nextAllowedAt=time('10:05:00');
 h.s.configureInterval('fast');assert.equal(h.s.status().nextAllowedAt,time('10:05:00'));
 assert.throws(()=>h.s.configureInterval('instant'),/interval/);
});
test('Beijing sessions have exact open and closed boundaries independent of local timezone',()=>{for(const s of ['09:30:00','11:29:59','13:00:00','14:59:59'])assert.ok(A.isTradingTime(time(s)),s);for(const s of ['09:29:59','11:30:00','12:30:00','15:00:00'])assert.ok(!A.isTradingTime(time(s)),s);assert.ok(!A.isTradingTime(Date.parse('2026-11-21T10:00:00+08:00')));});
test('lunch, closing and weekends schedule into the next eligible session',()=>{assert.equal(A.plan(time('11:29:30'),0,()=>0),time('13:01:00'));assert.equal(A.plan(time('14:59:30'),0,()=>0),Date.parse('2026-11-23T09:31:00+08:00'));assert.equal(A.nextSession(Date.parse('2026-11-22T10:00:00+08:00')),Date.parse('2026-11-23T09:30:00+08:00'));assert.equal(A.plan(time('10:00:00'),time('13:10:00'),()=>0),time('13:10:00'));});
test('loop is opt in, requires supported codes and stops its timer when disabled',()=>{const h=loop();h.status.autoEnabled=false;h.q.sync();assert.equal(h.next(),null);h.status.autoEnabled=true;h.setEligible(false);h.q.sync();assert.equal(h.next(),null);h.setEligible(true);h.q.sync();assert.equal(h.q.nextAt,time('10:01:00'));h.status.autoEnabled=false;h.q.sync();assert.equal(h.next(),null);});
test('loop performs one request then schedules a new random interval',async()=>{const h=loop();h.q.sync();h.setTime(h.q.nextAt);await h.fire();assert.equal(h.count(),1);assert.equal(h.q.nextAt,time('10:02:00'));h.q.stop();assert.equal(h.next(),null);});
test('busy/editing modal skips a round and does not accumulate requests',async()=>{const h=loop();h.q.sync();h.setReady(false);h.setTime(h.q.nextAt);await h.fire();assert.equal(h.count(),0);assert.equal(h.q.nextAt,time('10:02:00'));h.setReady(true);h.setTime(h.q.nextAt);await h.fire();assert.equal(h.count(),1);});
test('waking up after sleep skips missed rounds and respects market close',async()=>{const h=loop();h.q.sync();h.setTime(time('10:10:00'));await h.fire();assert.equal(h.count(),0);assert.equal(h.q.nextAt,time('10:11:00'));h.setTime(time('12:00:00'));await h.fire();assert.equal(h.count(),0);assert.equal(h.q.nextAt,time('13:01:00'));});
test('restricted settings and cooldown block timers and gate early callbacks',async()=>{const h=loop();h.status.nextAllowedAt=time('10:05:00');h.q.sync();assert.equal(h.q.nextAt,time('10:05:00'));h.setTime(time('10:01:00'));await h.fire();assert.equal(h.count(),0);h.status.restriction={statusCode:429};h.q.sync();assert.equal(h.next(),null);});
test('an in flight refresh cannot overlap with timer/focus synchronization',async()=>{let done;const h=loop({refresh:()=>new Promise(r=>{done=r;})});h.q.sync();h.setTime(h.q.nextAt);const pending=h.fire();h.q.sync();assert.equal(h.next(),null);assert.equal(h.q.running,true);done();await pending;assert.ok(h.next());});
test('automatic fetch checks opt-in and session at the service boundary',async()=>{const h=service();h.setTime(time('12:00:00'));assert.ok((await h.s.fetch(['512480'],{automatic:true})).deferred);h.setTime(time('10:00:00'));h.s.configure(false);assert.ok((await h.s.fetch(['512480'],{automatic:true})).deferred);assert.equal(h.calls.length,0);});
test('normal successful rounds share a cooldown with manual requests',async()=>{const h=service();await h.s.fetch(['512480'],{automatic:true});assert.equal(h.s.status().nextAllowedAt,time('10:01:00'));assert.ok((await h.s.fetch(['512480'])).deferred);assert.equal(h.calls.length,1);h.setTime(time('10:01:00'));await h.s.fetch(['512480']);assert.equal(h.calls.length,2);});
test('normal failure backs off for 2, 5, 15 and 15 minutes then resets after success',async()=>{let good=false;const h=service({request:async(p,keys)=>{if(!good)throw new Error('network unavailable');return keys.map(row).join('');}});let clock=time('10:00:00');for(const delay of [120000,300000,900000,900000]){const r=await h.s.fetch(['512480']);assert.ok(r.results[0].error);assert.equal(r.market.nextAllowedAt-clock,delay);clock=r.market.nextAllowedAt;h.setTime(clock);}good=true;const r=await h.s.fetch(['512480']);assert.equal(r.market.failures,0);assert.equal(r.market.nextAllowedAt-clock,60000);});
test('partial failures also reduce frequency while retaining successful quotes',async()=>{const h=service({request:async p=>p.source==='tencent'?row('sh512480'):''});const r=await h.s.fetch(['512480','000001']);assert.equal(r.results[0].price,'0.793');assert.ok(r.results[1].error);assert.equal(r.market.failures,1);assert.equal(r.market.nextAllowedAt,time('10:02:00'));});
test('429 and 403 stop fallback and remaining batches, preserving completed batches',async()=>{for(const code of [429,403]){let requests=0;const h=service({request:async(p,keys)=>{requests++;if(requests===1)return keys.map(row).join('');throw httpError(code,{},time('10:00:00'));}});const symbols=Array.from({length:101},(_,i)=>String(600000+i));const r=await h.s.fetch(symbols);assert.equal(requests,2);assert.equal(r.results.filter(q=>q.price).length,50);assert.ok(r.restricted);assert.equal(r.market.restriction.statusCode,code);assert.equal(r.market.restriction.resumeAfter-time('10:00:00'),(code===429?15:30)*60000);assert.ok((await h.s.fetch(symbols)).restricted);assert.equal(requests,2);}});
test('a restriction on primary source does not call the fallback',async()=>{const calls=[];const h=service({request:async p=>{calls.push(p.source);throw httpError(429);}});await h.s.fetch(['512480']);assert.deepEqual(calls,['tencent']);});
test('Retry-After supports seconds and dates and honors longer provider waits',async()=>{const start=time('10:00:00');assert.equal(retryAfter('3600',start),start+3600000);assert.equal(retryAfter(new Date(start+3600000).toUTCString(),start),start+3600000);assert.equal(retryAfter('garbage',start),0);assert.equal(retryAfter('-1',start),0);const h=service({request:async()=>{throw httpError(429,{'retry-after':'3600'},start);}});const r=await h.s.fetch(['512480']);assert.equal(r.market.restriction.resumeAfter,start+3600000);});
test('429 cooldown survives toggles and requires manual resume after expiry',async()=>{const h=service({request:async()=>{throw httpError(429,{},time('10:00:00'));}});await h.s.fetch(['512480']);h.s.configure(false);h.s.configure(true);assert.throws(()=>h.s.resume(),/冷却/);h.setTime(time('10:16:00'));assert.ok((await h.s.fetch(['512480'])).restricted);const r=h.s.resume();assert.equal(r.restriction,null);assert.equal(r.nextAllowedAt,time('10:17:00'));assert.ok((await h.s.fetch(['512480'])).deferred);});
test('automatic fallback stops at session close',async()=>{let clock=time('11:29:59'),calls=0;const s=new MarketQuoteService({now:()=>new Date(clock),preferences:{...defaults(),autoEnabled:true},request:async()=>{calls++;clock=time('11:30:01');throw new Error('timeout');}});const r=await s.fetch(['512480'],{automatic:true});assert.equal(calls,1);assert.ok(r.results[0].error);});
test('separate preferences persist opt-in and restriction without ledger contents',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grid-market-settings-'));try{const prefs=new MarketPreferences(dir);assert.deepEqual(prefs.load(),defaults());const h=service({preferences:prefs.load(),persist:next=>prefs.save(next),request:async()=>{throw httpError(403,{},time('10:00:00'));}});h.s.configure(true);h.setTime(time('10:02:00'));await h.s.fetch(['512480']);const saved=prefs.load();assert.equal(saved.autoEnabled,true);assert.equal(saved.restriction.statusCode,403);assert.deepEqual(fs.readdirSync(dir),['market-preferences.json']);const restarted=service({preferences:saved});assert.ok((await restarted.s.fetch(['512480'])).restricted);assert.equal(restarted.calls.length,0);fs.writeFileSync(prefs.file,'invalid');assert.throws(()=>prefs.load(),/已停止行情/);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('existing preference files default to standard, fast persists across restart',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grid-interval-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const prefs=new MarketPreferences(dir);
 fs.writeFileSync(prefs.file,JSON.stringify({autoEnabled:true,failures:0,nextAllowedAt:0,restriction:null}));
 assert.equal(prefs.load().interval,'standard');
 prefs.save({...prefs.load(),interval:'fast'});assert.equal(new MarketPreferences(dir).load().interval,'fast');
 assert.throws(()=>normalize({...defaults(),interval:'invalid'}),/interval/);
});
test('malformed restriction is never silently discarded',()=>{assert.throws(()=>normalize({autoEnabled:true,restriction:{statusCode:429}}),/受限记录无效/);});

test('default timers retain the browser host receiver when scheduling and clearing',()=>{
 const vm=require('node:vm');
 const browser=vm.createContext({assert});
 vm.runInContext(`
  let scheduled=0,canceled=0;
  globalThis.setTimeout=function(callback,delay){assert.equal(this,globalThis);assert.equal(typeof callback,'function');assert.equal(delay,60000);return ++scheduled;};
  globalThis.clearTimeout=function(timer){assert.equal(this,globalThis);assert.equal(timer,scheduled);canceled++;};
 `,browser);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/auto-quotes.js'),'utf8'),browser);
 vm.runInContext(`
  const now=Date.parse('2026-11-20T10:00:00+08:00');
  const status={autoEnabled:true};
  const loop=new AutoQuotes.Loop({getStatus:()=>status,isEligible:()=>true,refresh:async()=>{},now:()=>now,random:()=>0});
  loop.sync();assert.equal(scheduled,1);assert.equal(canceled,0);
  loop.sync();assert.equal(scheduled,2);assert.equal(canceled,1);
  status.autoEnabled=false;loop.sync();assert.equal(scheduled,2);assert.equal(canceled,2);assert.equal(loop.timer,null);
  status.autoEnabled=true;loop.sync();assert.equal(scheduled,3);
  loop.stop();loop.stop();assert.equal(canceled,3);assert.equal(loop.timer,null);
 `,browser);
});
