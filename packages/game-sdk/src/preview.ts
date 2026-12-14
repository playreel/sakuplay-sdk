import { menuCapsule, type MenuRect } from '@sakuplay/game-protocol';
import type { SakuPlay } from './client.js';

const controls = 'button, a[href], input, select, textarea, [role="button"], [tabindex]';
const warned = new WeakSet<Document>();

function intersects(box: DOMRect, menu: MenuRect): boolean {
  const { clearance } = menuCapsule;
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.right > menu.left - clearance &&
    box.left < menu.left + menu.width + clearance &&
    box.bottom > menu.top - clearance &&
    box.top < menu.top + menu.height + clearance
  );
}

function textOverlaps(element: Element, range: Range, menu: MenuRect): boolean {
  return Array.from(element.childNodes).some((node) => {
    if (node.nodeType !== node.TEXT_NODE || !node.textContent?.trim()) return false;
    range.selectNodeContents(node);
    return Array.from(range.getClientRects()).some((box) => intersects(box, menu));
  });
}

export async function warnAboutMenuOverlap(
  sdk: Pick<SakuPlay, 'layout'>,
  gameDocument: Document = document,
): Promise<void> {
  if (warned.has(gameDocument)) return;
  const { menu } = await sdk.layout();
  if (warned.has(gameDocument)) return;
  const range = gameDocument.createRange();
  const overlapping = Array.from(
    gameDocument.body.querySelectorAll(':not(script, style, template, noscript)'),
  ).filter(
    (element) =>
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      ((element.matches(controls) && intersects(element.getBoundingClientRect(), menu)) ||
        textOverlaps(element, range, menu)),
  );
  if (overlapping.length === 0) return;
  warned.add(gameDocument);
  const names = overlapping.map((element) => (element.id ? `#${element.id}` : element.localName));
  console.warn(
    `[SakuPlay] Keep essential and interactive Game UI outside the Host menu capsule and its 8 px clearance (ADR-0016). Overlap: ${names.join(', ')}. Use --sakuplay-safe-top or --sakuplay-safe-right.`,
  );
}
