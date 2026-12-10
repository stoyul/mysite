let synchronise = () => {};

export function initMiniApp({canGoBack,goBack,onReady}) {
  function connect() {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.initData) return false;
    document.documentElement.classList.add('telegram-mini-app');
    webApp.setHeaderColor?.('#021d1d');
    webApp.setBackgroundColor?.('#021e1e');
    webApp.BackButton?.onClick(goBack);
    synchronise = () => {
      if (canGoBack()) webApp.BackButton?.show();
      else webApp.BackButton?.hide();
    };
    synchronise();
    webApp.ready?.();
    webApp.expand?.();
    onReady?.();
    return true;
  }
  if (!connect() && typeof window.addEventListener === 'function') {
    window.addEventListener('load',connect,{once:true});
  }
}

export function syncMiniAppBack() { synchronise(); }
