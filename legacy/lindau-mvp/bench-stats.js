/* Benchmark stats overlay — engine independent.
   Measures requestAnimationFrame cadence (real presented frame rate) and
   reports whatever the engine build exposes via window.__benchInfo(). */
(() => {
  const el = document.createElement('div');
  el.id = 'benchStats';
  el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:60;background:rgba(15,18,20,.74);color:#dfe7ea;font:600 11px/1.55 ui-monospace,SFMono-Regular,monospace;padding:6px 9px;border-radius:8px;pointer-events:none;white-space:pre';
  document.body.appendChild(el);

  const deltas = [];
  let last = performance.now();
  function loop(now) {
    const dt = now - last; last = now;
    if (dt < 3000) { deltas.push(dt); if (deltas.length > 300) deltas.shift(); }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  const webgpu = navigator.gpu ? 'WebGPU: available' : 'WebGPU: not available';
  setInterval(() => {
    if (deltas.length < 40) return;
    const s = [...deltas].sort((a, b) => a - b);
    const n = s.length, avg = s.reduce((a, b) => a + b, 0) / n;
    const fps = (1000 / avg).toFixed(0);
    const p50 = s[n >> 1].toFixed(1), p95 = s[Math.max(0, Math.floor(n * .95) - 1)].toFixed(1), max = s[n - 1].toFixed(0);
    let info = '';
    try { info = window.__benchInfo ? String(window.__benchInfo()) : ''; } catch (_) {}
    el.textContent = `${fps} fps · p50 ${p50} ms · p95 ${p95} ms · max ${max} ms\n${webgpu}${info ? ' · ' + info : ''}`;
  }, 500);
})();
