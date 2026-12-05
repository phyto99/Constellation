// Dev only (?emu=1): a scripted human that plays through the real DOM handlers,
// so headless runs exercise the same click paths a person would.
const $ = (s) => document.querySelector(s);
const click = (el) => el && el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const A = () => window.__a4a;
const POPDEMO = new URLSearchParams(location.search).get('popdemo') === '1';   // open one dropdown and stop

setInterval(() => {
  const a = A();
  if (!a || a.V.stopped) return;
  const { G, V, R } = a;
  const m = G.teams.find((t) => t.human);
  switch (G.stage) {
    case 'nominate': {
      if (POPDEMO) { if (!$('select.pop') && !V.sel.length) click($('.card.pick:not(.sel)')); break; }
      const pop = $('select.pop');
      if (pop) { pop.value = 'english'; pop.dispatchEvent(new Event('change', { bubbles: true })); }
      else click($('.card.pick:not(.sel)'));
      break;
    }
    case 'auction':
      G.auctions.forEach((x, i) => {
        const au = x.a;
        if (au.done) return;
        if (au.type === 'english' && au.price < 1.0) click($(`[data-act=bid][data-i="${i}"]:not([disabled])`));
        else if ((au.type === 'dutch' || au.type === 'fixed') && au.price <= 0.8) click($(`[data-act=accept][data-i="${i}"]`));
        else if (au.type === 'maxbid' && $(`#abid${i}`) && au.maxes[m.i] === undefined) { $(`#abid${i}`).value = '0.9'; click($(`[data-act=maxbid][data-i="${i}"]`)); }
      });
      break;
    case 'travel':
      if (!V.node) click($('[data-act=node]'));
      else click($('[data-act=travel]'));
      break;
    case 'travelResult':
      click($('[data-act=continue]'));
      break;
    case 'curate': {
      const hs = V.order.map((id) => G.byId[id].harmony);
      const i = hs.findIndex((h, k) => k < hs.length - 1 && h > hs[k + 1]);
      if (i >= 0) click($(`[data-act=mv][data-i="${i}"][data-d="1"]`));
      else click($('[data-act=done]'));
      break;
    }
    default:
  }
}, 150);
