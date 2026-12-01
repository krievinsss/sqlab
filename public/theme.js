/* SQL Lab color theme — shared by the classroom, teacher panel, and read-only viewer. */
(function(){
  'use strict';
  const KEY = 'sql-lab-theme';
  const allowed = new Set(['light','dark']);
  let selected = 'light';
  try {
    const stored = window.localStorage.getItem(KEY);
    if(allowed.has(stored)) selected = stored;
  } catch { /* Private browsing can block storage; keep the light default. */ }

  function updateButtons(){
    const dark = document.documentElement.dataset.theme === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach(button=>{
      button.setAttribute('aria-label',dark?'Pārslēgt uz gaišo režīmu':'Pārslēgt uz tumšo režīmu');
      button.setAttribute('title',dark?'Ieslēgt gaišo režīmu':'Ieslēgt tumšo režīmu');
      const icon = button.querySelector('[data-theme-icon]');
      const label = button.querySelector('[data-theme-label]');
      if(icon) icon.textContent = dark ? '☀' : '☾';
      if(label) label.textContent = dark ? 'Gaišais' : 'Tumšais';
    });
  }

  function setTheme(mode,save=true){
    if(!allowed.has(mode)) return;
    selected = mode;
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if(meta) meta.content = mode === 'dark' ? '#0d1423' : '#f5f7fb';
    if(save) try { window.localStorage.setItem(KEY,mode); } catch { /* Not fatal. */ }
    if(document.readyState !== 'loading') updateButtons();
  }

  setTheme(selected,false);
  document.addEventListener('DOMContentLoaded',updateButtons);
  document.addEventListener('click',event=>{
    const button = event.target.closest('[data-theme-toggle]');
    if(!button) return;
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  window.SQLLabTheme = {setTheme,getTheme:()=>document.documentElement.dataset.theme};
})();