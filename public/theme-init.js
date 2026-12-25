// Wendet die gespeicherte Theme-Wahl vor dem ersten Anstrich an (kein heller Blitz).
// Muss zu src/composables/useTheme.ts passen (Schlüssel `dark-mode`, Klasse `dark`).
(function () {
  try {
    var mode = localStorage.getItem('dark-mode') || 'system';
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {
    /* localStorage/matchMedia nicht verfügbar => heller Standard. */
  }
})();
