const { contextBridge, ipcRenderer } = require("electron");
/* 存档桥：渲染层把 localStorage 关键键打包交给主进程落盘到 userData，
   更新/改名/localStorage 被清时靠它恢复。只暴露读/写存档两个动作。 */
contextBridge.exposeInMainWorld("FSAE_ARCHIVE", {
  read: () => { try { return ipcRenderer.sendSync("fsae-archive-read"); } catch (e) { return null; } },
  write: (json) => { try { ipcRenderer.send("fsae-archive-write", String(json || "")); } catch (e) {} },
});
