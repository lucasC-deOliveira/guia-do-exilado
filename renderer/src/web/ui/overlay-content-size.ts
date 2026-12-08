export function overlayContentHeight(card: HTMLElement): number {
  const visible = card.getBoundingClientRect().height;
  const border = card.offsetHeight - card.clientHeight;
  return Math.ceil(Math.max(visible, card.scrollHeight + border)) + 8;
}
