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
    <div id="v5-nav" style="position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;align-items:center;background:#111;border-bottom:1px solid #222;height:44px;padding:0 16px;gap:12px;width:100%;box-sizing:border-box;">
      <span style="font-size:13px;font-weight:700;color:#fff;white-space:nowrap;flex-shrink:0;">V5</span>
      <div style="width:1px;height:20px;background:#333;flex-shrink:0;"></div>
      <div style="display:flex;align-items:center;gap:4px;overflow-x:auto;flex:1;scrollbar-width:none;">
        ${products.map(p => {
          const isActive = currentPath === p.path;
          return `<a href="${p.path}" style="padding:0 8px;font-size:12px;font-weight:${isActive ? '700' : '500'};color:${isActive ? '#0070ba' : '#888'};white-space:nowrap;text-decoration:none;height:44px;display:flex;align-items:center;border-bottom:2px solid ${isActive ? '#0070ba' : 'transparent'};flex-shrink:0;"
            onmouseover="this.style.color='${isActive ? '#0070ba' : '#ccc'}'"
            onmouseout="this.style.color='${isActive ? '#0070ba' : '#888'}'"
          >${p.label}</a>`;
        }).join('')}
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
        <select id="v5-region-select" style="background:#1e1e1e;color:#fff;border:1px solid #444;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer;outline:none;">
          <option value="">Loading...</option>
        </select>
        <span id="v5-region-status" style="font-size:11px;color:#555;"></span>
      </div>
    </div>
  `;

  document.body.insertBefore(nav, document.body.firstChild);

  if (!document.querySelector('#v5-nav-styles')) {
    const style = document.createElement('style');
    style.id = 'v5-nav-styles';
    style.textContent = '* { margin: 0; padding: 0; box-sizing: border-box; } body { padding-top: 44px !important; } #v5-nav div::-webkit-scrollbar { display: none; }';
    document.head.insertBefore(style, document.head.firstChild);
  }

  // Load regions
  const select = document.getElementById('v5-region-select');
  const statusEl = document.getElementById('v5-region-status');

  fetch('/api/regions')
    .then(r => r.json())
    .then(({ active, regions }) => {
      select.innerHTML = regions.map(r =>
        `<option value="${r.key}" ${r.key === active ? 'selected' : ''}>${r.label} (${r.key})</option>`
      ).join('');
    })
    .catch(() => {
      select.innerHTML = '<option>Error</option>';
    });

  select.addEventListener('change', async () => {
    const region = select.value;
    statusEl.textContent = '...';
    try {
      const res = await fetch('/api/switch-region', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region }),
      });
      if (res.ok) {
        statusEl.textContent = '✓';
        setTimeout(() => { statusEl.textContent = ''; }, 1500);
        window.location.reload();
      } else {
        statusEl.textContent = '✗';
      }
    } catch {
      statusEl.textContent = '✗';
    }
  });
})();
