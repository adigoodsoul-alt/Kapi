import test from 'node:test';
import assert from 'node:assert/strict';
import {PollTimers,pollIntervals} from '../src/sense/poll-timers.js';
import {ComLifetime} from '../src/sense/com-lifetime.js';
import {UiaHeartbeat} from '../src/sense/uia-heartbeat.js';
import {Sensors} from '../src/sense/sensors.js';
import {CaretWatchdog} from '../src/sense/caret-watchdog.js';
import {EventEmitter} from 'node:events';

test('cursor cadence changes never postpone window, icon or caret polls',()=>{
  const running=new Map(),cleared=[];
  let serial=0;
  const timers=new PollTimers({start:(fn,ms)=>{running.set(++serial,{fn,ms});return serial;},
    stop:id=>{cleared.push(id);running.delete(id);}});
  const s=new Sensors({onUpdate:()=>{},log:()=>{}});
  s.timers=timers;
  let closed=0,windows=0,icons=0;
  s.icons={close:()=>closed++};
  s.pollWindows=()=>windows++;
  s.pollIcons=()=>icons++;
  s.start();s.start();
  assert.equal(windows,1);assert.equal(icons,1);
  const initial=new Map(timers.entries);
  for(let i=0;i<200;i++){s.busy=!s.busy;s.schedule();}
  for(const name of ['windows','icons','typing'])
    assert.equal(timers.entries.get(name),initial.get(name));
  assert.equal(running.size,4);
  assert.equal(cleared.length,200);
  s.setRate('sleep');
  assert.deepEqual([...timers.entries.values()].map(e=>e.ms),[100,1000,10000,2000]);
  s.setRate('invalid');assert.equal(s.rate,'sleep');
  s.stop();s.setRate('active');
  assert.equal(running.size,0);assert.equal(closed,1);
  assert.deepEqual(pollIntervals('active',false),{cursor:60,windows:200,icons:3000,typing:150});
});
test('COM initialization is balanced for success and S_FALSE, never for a borrowed apartment',()=>{
  for(const hr of [0,1,0x80010106]){
    let opens=0,closes=0;
    const c=new ComLifetime(()=>{opens++;return hr;},()=>closes++);
    c.open();c.open();
    assert.equal(opens,1);
    c.close();c.close();
    assert.equal(closes,hr===0x80010106?0:1);
    c.open();c.close();
    assert.equal(opens,2);assert.equal(closes,hr===0x80010106?0:2);
  }
  const c=new ComLifetime(()=>0x80004005,()=>assert.fail('unowned apartment'));
  assert.throws(()=>c.open(),/CoInitializeEx/);c.close();
  assert.equal(c.opened,false);
});
test('idle UIA emits an immediate clear, then 1Hz heartbeat; active sampling is unchanged',()=>{
  const h=new UiaHeartbeat();
  for(let t=0;t<1000;t+=250)assert.equal(h.shouldSend(true,t),true);
  const beats=[];
  for(let t=1000;t<61000;t+=250)if(h.shouldSend(false,t))beats.push(t);
  assert.equal(beats.length,60);
  assert.equal(beats[0],1000);
  assert.ok(beats.slice(1).every((t,i)=>t-beats[i]===1000));
  assert.equal(h.shouldSend(true,61000),true);
  assert.equal(h.shouldSend(false,61250),true);
});

test('one-second idle heartbeat keeps the watchdog alive and worker metrics cannot survive a restart',()=>{
  let time=0;
  const children=[];
  const w=new CaretWatchdog({now:()=>time,log:()=>{},onSpot:()=>{},retry:100,
    spawn:()=>{
      const child=new EventEmitter();
      child.pid=children.length+1;child.kill=()=>{};
      children.push(child);return child;
    }});
  w.setEnabled(true);
  const first=children[0];
  for(time=1000;time<=60000;time+=1000){
    first.emit('message',{spot:null,perf:{ms:time,cpuUs:time,rssMiB:30}});
    w.tick();
  }
  assert.equal(w.heartbeats,60);
  assert.equal(children.length,1);assert.equal(w.stopping,false);
  assert.equal(w.perf.pid,1);
  first.emit('message',{spot:null,perf:{ms:time,cpuUs:NaN,rssMiB:30}});
  assert.equal(w.perf.ms,60000);
  first.emit('exit');
  assert.equal(w.perf,null);
  time+=100;w.tick();
  first.emit('message',{spot:null,perf:{ms:time,cpuUs:time,rssMiB:99}});
  assert.equal(w.perf,null);
  children[1].emit('message',{spot:null,perf:{ms:10,cpuUs:10,rssMiB:20}});
  assert.equal(w.perf.pid,2);
  w.setEnabled(false);
});
