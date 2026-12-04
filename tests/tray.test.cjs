'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createDesktopTray}=require('../desktop-tray.cjs');

test('tray uses app icon, opens from clicks, and only menu exit quits',()=>{
  let opened=0,quit=0,market={autoEnabled:false};
  class FakeTray extends EventEmitter{
    constructor(icon){super();this.icon=icon;}
    setToolTip(text){this.tooltip=text;}
    setContextMenu(menu){this.menu=menu;}
  }
  const {tray,refresh}=createDesktopTray({Tray:FakeTray,Menu:{buildFromTemplate:items=>items},app:{quit:()=>quit++},iconPath:'stock.ico',getStatus:()=>market,show:()=>opened++});
  assert.equal(tray.icon,'stock.ico');
  assert.match(tray.tooltip,/未开启/);
  tray.emit('click');tray.emit('double-click');tray.menu[0].click();
  assert.equal(opened,3);assert.equal(quit,0);
  market={autoEnabled:true};refresh();assert.match(tray.tooltip,/已开启.*交易时段/);
  market={autoEnabled:true,restriction:{statusCode:429}};refresh();assert.match(tray.tooltip,/访问受限.*暂停/);
  tray.menu.at(-1).click();assert.equal(quit,1);
});

test('tray initialization failure does not leave a hidden app without an exit',()=>{
  let destroyed=false;
  class FakeTray{on(){} setToolTip(){} setContextMenu(){throw Error('shell unavailable');} destroy(){destroyed=true;}}
  assert.throws(()=>createDesktopTray({Tray:FakeTray,Menu:{buildFromTemplate:items=>items},app:{},iconPath:'stock.ico',getStatus:()=>({}),show:()=>{}}),/shell unavailable/);
  assert.equal(destroyed,true);
});
