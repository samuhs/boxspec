// Runs before anything is drawn, so that the page never shows the other theme first. settings.ts does the rest.
try {
  const theme = /(?:^|; )boxspec-settings=(?:[^;]*&)?theme=(light|dark)(?:&|;|$)/.exec(document.cookie);
  if (theme) document.documentElement.dataset.theme = theme[1];
} catch {
  // The browser keeps nothing, so the theme is the one of the computer.
}
