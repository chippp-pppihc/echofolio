if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // 本地服务关闭时不打扰学习界面；下次启动会再次尝试注册。
    });
  });
}
