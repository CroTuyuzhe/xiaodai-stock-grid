'use strict';
function createDesktopTray({Tray,Menu,app,iconPath,getStatus,show}){
  const tray=new Tray(iconPath);
  const open=()=>show();
  tray.on('click',open);
  tray.on('double-click',open);
  const refresh=()=>{
    const market=getStatus();
    const label=market.error?'自动行情：设置不可用':market.restriction?'自动行情：访问受限，已暂停':market.autoEnabled?'自动行情：已开启（仅交易时段）':'自动行情：未开启';
    tray.setToolTip(`小呆网格 · ${label}`);
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'打开小呆网格',click:open},
      {label,enabled:false},
      {type:'separator'},
      {label:'退出程序',click:()=>app.quit()}
    ]));
  };
  try{refresh();}catch(error){tray.destroy();throw error;}
  return {tray,refresh};
}
module.exports={createDesktopTray};
