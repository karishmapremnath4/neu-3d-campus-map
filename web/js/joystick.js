// The on-screen joystick, always in the bottom-left corner. Works with a
// mouse, a finger or a pen. Its push is read each frame: in the overview it
// slides the map, in walk mode it walks you.

import { stickVector } from "./walk.js";

const RANGE = 42;  // pixels from the centre for a full push

export function createJoystick(stick) {
  const knob = stick.querySelector(".knob");
  const state = { forward: 0, right: 0, active: false };
  let pointerId = null;

  function move(e) {
    const r = stick.getBoundingClientRect();
    const v = stickVector(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), RANGE);
    knob.style.transform = `translate(${v.knobX}px, ${v.knobY}px)`;
    state.forward = v.forward;
    state.right = v.right;
  }

  function release(e) {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    state.forward = state.right = 0;
    state.active = false;
    stick.classList.remove("held");
    knob.style.transform = "";  // springs back to the centre (CSS transition)
  }

  stick.addEventListener("pointerdown", (e) => {
    pointerId = e.pointerId;
    try { stick.setPointerCapture(e.pointerId); } catch { /* still works without capture */ }
    state.active = true;
    stick.classList.add("held");
    move(e);
    e.preventDefault();
    e.stopPropagation();
  });
  stick.addEventListener("pointermove", (e) => { if (e.pointerId === pointerId) move(e); });
  stick.addEventListener("pointerup", release);
  stick.addEventListener("pointercancel", release);
  return state;
}
