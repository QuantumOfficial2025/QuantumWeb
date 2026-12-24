for (const type of ['copy', 'cut', 'contextmenu', 'selectstart', 'dragstart']) {
  window.addEventListener(type, (e) => e.stopImmediatePropagation(), true);
}
