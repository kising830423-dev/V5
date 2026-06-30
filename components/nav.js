// Shared navigation bar for V5 product demos
(function() {
  const products = [
    { label: 'Standard', path: '/components/standard/index.html' },
    { label: 'Card Fields', path: '/components/advanced/index.html' },
    { label: 'Vault', path: '/components/save-payment/index.html' },
    { label: 'Fastlane', path: '/components/fastlane/index.html' },
    { label: 'Google Pay', path: '/components/googlepay/index.html' },
    { label: 'Apple Pay', path: '/components/applepay/index.html' },
    { label: 'BNPL/PLM', path: '/components/bnpl-plm/index.html' },
    { label: 'BOPIS', path: '/components/bopis/index.html' },
  ];

  const currentPath = window.location.pathname;

  const nav = document.createElement('div');
  nav.innerHTML = `
    <div style="position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#111;border-bottom:1px solid #222;height:44px;padding:0 16px;gap:12px;width:100%;">
      <span style="font-size:13px;font-weight:700;color:#fff;white-space:nowrap;flex-shrink:0;">V5</span>
      <div style="width:1px;height:20px;background:#333;flex-shrink:0;"></div>
      ${products.map(p => {
        const isActive = currentPath === p.path;
        return `<a href="${p.path}" style="padding:0 8px;font-size:12px;font-weight:${isActive ? '700' : '500'};color:${isActive ? '#0070ba' : '#888'};white-space:nowrap;text-decoration:none;height:100%;display:flex;align-items:center;border-bottom:2px solid ${isActive ? '#0070ba' : 'transparent'};flex-shrink:0;"
          onmouseover="this.style.color='${isActive ? '#0070ba' : '#ccc'}'"
          onmouseout="this.style.color='${isActive ? '#0070ba' : '#888'}'"
        >${p.label}</a>`;
      }).join('')}
    </div>
  `;

  document.body.insertBefore(nav, document.body.firstChild);

  if (!document.querySelector('#v5-nav-styles')) {
    const style = document.createElement('style');
    style.id = 'v5-nav-styles';
    style.textContent = '* { margin: 0; padding: 0; box-sizing: border-box; } body { padding-top: 44px !important; }';
    document.head.insertBefore(style, document.head.firstChild);
  }
})();
