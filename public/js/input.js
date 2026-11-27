// Keyboard, touch-swipe and mouse-drag controls.
export function bindInput(target, onAction) {
  const keys = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide',
    Escape: 'pause', KeyP: 'pause',
  };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    const a = keys[e.code];
    if (!a) return;
    e.preventDefault();
    if (!e.repeat) onAction(a);
  });

  let sx = 0, sy = 0, st = 0, active = false, fired = false;
  const THRESH = 28;
  const down = (x, y) => { sx = x; sy = y; st = performance.now(); active = true; fired = false; };
  const move = (x, y) => {
    if (!active || fired) return;
    const dx = x - sx, dy = y - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < THRESH) return;
    fired = true;
    onAction(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'slide' : 'jump'));
  };
  const up = () => {
    // A quick tap with no swipe = jump.
    if (active && !fired && performance.now() - st < 220) onAction('tap');
    active = false;
  };

  target.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; down(t.clientX, t.clientY); }, { passive: true });
  target.addEventListener('touchmove', (e) => { const t = e.changedTouches[0]; move(t.clientX, t.clientY); e.preventDefault(); }, { passive: false });
  target.addEventListener('touchend', up);
  target.addEventListener('mousedown', (e) => down(e.clientX, e.clientY));
  window.addEventListener('mousemove', (e) => move(e.clientX, e.clientY));
  window.addEventListener('mouseup', up);
}
