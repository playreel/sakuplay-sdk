import { afterEach, expect, it, vi } from 'vitest';
import { warnAboutMenuOverlap } from '../src/preview.js';

const menu = { left: 294, top: 8, width: 88, height: 32 };
const layout = async () => ({ menu });

function label(id: string, right: number, visible = true) {
  const text = { nodeType: 3, TEXT_NODE: 3, textContent: id };
  return {
    id,
    childNodes: [text],
    checkVisibility: () => visible,
    matches: () => false,
    text,
    rect: { left: right - 20, right, top: 16, bottom: 36, width: 20, height: 20 },
  };
}

afterEach(() => vi.restoreAllMocks());

it('names visible labels inside the clearance and warns only once after layout', async () => {
  const labels = [label('clock', 287), label('score', 286), label('hidden', 330, false)];
  let selected: unknown;
  const document = {
    body: { querySelectorAll: () => labels },
    createRange: () => ({
      selectNodeContents: (node: unknown) => {
        selected = node;
      },
      getClientRects: () => labels.filter(({ text }) => text === selected).map(({ rect }) => rect),
    }),
  } as unknown as Document;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const sdk = { layout: vi.fn<typeof layout>(layout) };
  await warnAboutMenuOverlap(sdk, document);
  await warnAboutMenuOverlap(sdk, document);
  expect(sdk.layout).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Overlap: #clock.'));
});
