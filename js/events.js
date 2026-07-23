const bus = new EventTarget();

export function on(event, handler) {
  bus.addEventListener(event, handler);
}

export function off(event, handler) {
  bus.removeEventListener(event, handler);
}

export function emit(event, detail) {
  bus.dispatchEvent(new CustomEvent(event, { detail }));
}
