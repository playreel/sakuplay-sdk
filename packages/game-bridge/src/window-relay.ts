import type { HostEvent } from '@sakuplay/game-protocol';
import type { GameBridge } from './index.js';

export interface FrameWindow {
  postMessage(message: string, targetOrigin: string): void;
}

export interface FrameMessage {
  data: unknown;
  origin: string;
  source: unknown;
}

export interface WindowRelay {
  attach(frame: FrameWindow | null): void;
  message(event: FrameMessage): Promise<void>;
  push(event: HostEvent): void;
}

export function windowRelay(
  bridge: GameBridge,
  gameOrigin: string,
  onLoadMessage?: (raw: unknown) => boolean,
): WindowRelay {
  let frame: FrameWindow | null = null;
  return {
    attach(next) {
      frame = next;
    },
    async message(event) {
      const from = frame;
      if (!from || event.source !== from || event.origin !== gameOrigin) return;
      if (onLoadMessage?.(event.data)) return;
      const response = await bridge.receive(event.data);
      if (response && frame === from) from.postMessage(JSON.stringify(response), gameOrigin);
    },
    push(event) {
      frame?.postMessage(JSON.stringify(event), gameOrigin);
    },
  };
}
